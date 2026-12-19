const { getRedisClient, getRedisStatus } = require('../config/redis');
const logger = require('../utils/logger');

const MAX_L1_ENTRIES = 5000;
const L1_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

const l1Cache = new Map();
const inFlight = new Map();
const CACHE_MISS = Symbol('CACHE_MISS');

const stats = {
  l1Hits: 0,
  l2Hits: 0,
  misses: 0,
  sets: 0,
  invalidations: 0,
  errors: 0,
};

const getKeyPrefix = () => {
  const raw = (process.env.REDIS_KEY_PREFIX || 'sahijob:').trim();
  return raw.endsWith(':') ? raw : `${raw}:`;
};

const prefixKey = (key) => `${getKeyPrefix()}${key}`;

const evictExpiredL1 = () => {
  const now = Date.now();
  for (const [k, entry] of l1Cache.entries()) {
    if (now >= entry.expiresAt) {
      l1Cache.delete(k);
    }
  }
};

// Periodically purge expired L1 entries; unref() so tests/scripts exit cleanly
const cleanupTimer = setInterval(evictExpiredL1, L1_CLEANUP_INTERVAL_MS);
if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

const getL1 = (key) => {
  const entry = l1Cache.get(key);
  if (!entry) return CACHE_MISS;
  if (Date.now() >= entry.expiresAt) {
    l1Cache.delete(key);
    return CACHE_MISS;
  }
  return entry.value;
};

const setL1 = (key, value, ttlSeconds) => {
  if (!ttlSeconds || ttlSeconds <= 0) return;
  if (l1Cache.size >= MAX_L1_ENTRIES && !l1Cache.has(key)) {
    evictExpiredL1();
    if (l1Cache.size >= MAX_L1_ENTRIES) {
      const oldestKey = l1Cache.keys().next().value;
      if (oldestKey !== undefined) l1Cache.delete(oldestKey);
    }
  }
  l1Cache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
};

const getInternal = async (key, { l1TtlSeconds = 60 } = {}) => {
  if (!key) return CACHE_MISS;

  const l1Val = getL1(key);
  if (l1Val !== CACHE_MISS) {
    stats.l1Hits += 1;
    return l1Val;
  }

  const redis = getRedisClient();
  if (!redis) {
    stats.misses += 1;
    return CACHE_MISS;
  }

  try {
    const raw = await redis.get(prefixKey(key));
    if (raw === null || raw === undefined) {
      stats.misses += 1;
      return CACHE_MISS;
    }
    const parsed = JSON.parse(raw);
    setL1(key, parsed, l1TtlSeconds);
    stats.l2Hits += 1;
    return parsed;
  } catch (err) {
    stats.errors += 1;
    logger.warn(`Cache get error (${key}): ${err.message}`);
    return CACHE_MISS;
  }
};

/**
 * Read a value from L1 memory cache, falling back to L2 Redis.
 * Returns null on miss.
 */
const get = async (key, opts) => {
  const val = await getInternal(key, opts);
  return val === CACHE_MISS ? null : val;
};

/**
 * Write a value to both L1 memory cache and L2 Redis.
 */
const set = async (key, value, ttlSeconds = 300, l1TtlSeconds = undefined) => {
  if (!key) return;
  const effectiveL1Ttl = l1TtlSeconds !== undefined
    ? Math.min(l1TtlSeconds, ttlSeconds)
    : Math.min(ttlSeconds, 120);

  setL1(key, value, effectiveL1Ttl);
  stats.sets += 1;

  const redis = getRedisClient();
  if (!redis || !ttlSeconds || ttlSeconds <= 0) return;

  try {
    const serialized = JSON.stringify(value);
    await redis.set(prefixKey(key), serialized, { EX: Math.max(1, Math.floor(ttlSeconds)) });
  } catch (err) {
    stats.errors += 1;
    logger.warn(`Cache set error (${key}): ${err.message}`);
  }
};

/**
 * Cache-aside helper with singleflight protection against cache stampedes.
 */
const getOrSet = async (
  key,
  fetcher,
  { ttlSeconds = 300, l1TtlSeconds = undefined, cacheNull = false, shouldCache = null } = {}
) => {
  const effectiveL1Ttl = l1TtlSeconds !== undefined
    ? Math.min(l1TtlSeconds, ttlSeconds)
    : Math.min(ttlSeconds, 120);

  const cached = await getInternal(key, { l1TtlSeconds: effectiveL1Ttl });
  if (cached !== CACHE_MISS) {
    return cached;
  }

  if (inFlight.has(key)) {
    return inFlight.get(key);
  }

  const promise = (async () => {
    try {
      const fresh = await fetcher();
      const allowCache = typeof shouldCache === 'function'
        ? shouldCache(fresh)
        : (fresh !== undefined && (cacheNull || fresh !== null));

      if (allowCache) {
        await set(key, fresh, ttlSeconds, effectiveL1Ttl);
      }
      return fresh;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
};

/**
 * Delete one or more exact cache keys from L1 and L2 Redis.
 */
const del = async (...keys) => {
  const flatKeys = keys.flat().filter(Boolean);
  if (flatKeys.length === 0) return;

  stats.invalidations += 1;
  flatKeys.forEach((k) => l1Cache.delete(k));

  const redis = getRedisClient();
  if (!redis) return;

  try {
    await redis.del(flatKeys.map(prefixKey));
  } catch (err) {
    stats.errors += 1;
    logger.warn(`Cache del error: ${err.message}`);
  }
};

/**
 * Delete all keys matching a prefix (e.g. "jobs:public:") from L1 and L2 Redis via SCAN.
 */
const delByPrefix = async (prefix) => {
  if (!prefix) return;

  stats.invalidations += 1;
  for (const k of l1Cache.keys()) {
    if (k.startsWith(prefix)) {
      l1Cache.delete(k);
    }
  }

  const redis = getRedisClient();
  if (!redis) return;

  try {
    const matchPattern = `${prefixKey(prefix)}*`;
    const batch = [];
    for await (const item of redis.scanIterator({ MATCH: matchPattern, COUNT: 100 })) {
      if (Array.isArray(item)) {
        batch.push(...item);
      } else if (item) {
        batch.push(item);
      }
      if (batch.length >= 200) {
        await redis.del(batch.splice(0, batch.length));
      }
    }
    if (batch.length > 0) {
      await redis.del(batch);
    }
  } catch (err) {
    stats.errors += 1;
    logger.warn(`Cache delByPrefix error (${prefix}): ${err.message}`);
  }
};

/**
 * Clear L1 memory cache (and all prefixed Redis keys if connected).
 */
const clearAll = async () => {
  l1Cache.clear();
  await delByPrefix('');
};

const getStats = () => ({
  redis: getRedisStatus(),
  keyPrefix: getKeyPrefix(),
  l1Entries: l1Cache.size,
  inFlightRequests: inFlight.size,
  ...stats,
});

module.exports = {
  get,
  set,
  getOrSet,
  del,
  delByPrefix,
  clearAll,
  getStats,
  _l1Cache: l1Cache,
};
