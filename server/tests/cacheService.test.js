const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');

const redisConfigPath = path.resolve(__dirname, '../config/redis.js');
const cacheServicePath = path.resolve(__dirname, '../services/cacheService.js');

const loadFreshCacheWithMockRedis = (mockClient) => {
  delete require.cache[cacheServicePath];
  require.cache[redisConfigPath] = {
    id: redisConfigPath,
    filename: redisConfigPath,
    loaded: true,
    exports: {
      initRedis: async () => mockClient,
      getRedisClient: () => mockClient,
      getRedisStatus: () => (mockClient ? 'connected' : 'disabled'),
      closeRedis: async () => {}
    }
  };
  return require(cacheServicePath);
};

test('redis config disables cleanly when REDIS_URL is not set', async () => {
  delete require.cache[redisConfigPath];
  const prevUrl = process.env.REDIS_URL;
  delete process.env.REDIS_URL;

  try {
    const redisConfig = require(redisConfigPath);
    assert.equal(redisConfig.getRedisStatus(), 'disabled');
    const client = await redisConfig.initRedis();
    assert.equal(client, null);
    assert.equal(redisConfig.getRedisClient(), null);
  } finally {
    if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
    delete require.cache[redisConfigPath];
  }
});

test('cacheService serves L1 hits and prevents stampedes when Redis is disabled', async () => {
  const cacheService = loadFreshCacheWithMockRedis(null);
  let fetchCount = 0;

  const fetcher = async () => {
    fetchCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 15));
    return { items: [1, 2, 3] };
  };

  // Concurrent calls coalesce into 1 fetcher invocation
  const [r1, r2, r3] = await Promise.all([
    cacheService.getOrSet('jobs:public:list', fetcher, { ttlSeconds: 60, l1TtlSeconds: 30 }),
    cacheService.getOrSet('jobs:public:list', fetcher, { ttlSeconds: 60, l1TtlSeconds: 30 }),
    cacheService.getOrSet('jobs:public:list', fetcher, { ttlSeconds: 60, l1TtlSeconds: 30 }),
  ]);

  assert.equal(fetchCount, 1);
  assert.deepEqual(r1, { items: [1, 2, 3] });
  assert.deepEqual(r2, { items: [1, 2, 3] });
  assert.deepEqual(r3, { items: [1, 2, 3] });

  // Subsequent call hits L1
  const r4 = await cacheService.getOrSet('jobs:public:list', fetcher, { ttlSeconds: 60, l1TtlSeconds: 30 });
  assert.equal(fetchCount, 1);
  assert.deepEqual(r4, { items: [1, 2, 3] });

  // delByPrefix invalidates L1
  await cacheService.delByPrefix('jobs:public:');
  await cacheService.getOrSet('jobs:public:list', fetcher, { ttlSeconds: 60, l1TtlSeconds: 30 });
  assert.equal(fetchCount, 2);
});

test('cacheService reads/writes/invalidates L2 Redis with key prefix and handles Redis errors gracefully', async () => {
  const prevPrefix = process.env.REDIS_KEY_PREFIX;
  process.env.REDIS_KEY_PREFIX = 'sahijob_test:';

  const store = new Map();
  const mockRedis = {
    async get(k) {
      return store.has(k) ? store.get(k) : null;
    },
    async set(k, v, opts) {
      assert.ok(opts && typeof opts.EX === 'number' && opts.EX > 0);
      store.set(k, v);
      return 'OK';
    },
    async del(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      list.forEach((k) => store.delete(k));
      return list.length;
    },
    async *scanIterator({ MATCH }) {
      const prefix = MATCH.replace(/\*$/, '');
      const matched = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) matched.push(k);
      }
      if (matched.length > 0) yield matched;
    }
  };

  try {
    const cacheService = loadFreshCacheWithMockRedis(mockRedis);

    await cacheService.set('homepage:config', { title: 'SahiJob' }, 300, 60);
    assert.equal(store.has('sahijob_test:homepage:config'), true);

    // Clear L1 to force L2 Redis read
    cacheService._l1Cache.clear();
    const fromL2 = await cacheService.get('homepage:config');
    assert.deepEqual(fromL2, { title: 'SahiJob' });
    assert.equal(cacheService.getStats().l2Hits, 1);

    // Prefix invalidation removes both L1 and Redis keys
    await cacheService.set('jobs:public:list', [1], 60, 30);
    await cacheService.set('jobs:public:detail:abc', { id: 'abc' }, 60, 30);
    await cacheService.delByPrefix('jobs:public:');
    assert.equal(store.has('sahijob_test:jobs:public:list'), false);
    assert.equal(store.has('sahijob_test:jobs:public:detail:abc'), false);
    assert.equal(store.has('sahijob_test:homepage:config'), true);

    // Errors in Redis never break getOrSet
    mockRedis.get = async () => { throw new Error('ECONNRESET'); };
    mockRedis.set = async () => { throw new Error('ECONNRESET'); };
    cacheService._l1Cache.clear();
    const fallback = await cacheService.getOrSet('footer:config', async () => ({ ok: true }), { ttlSeconds: 60 });
    assert.deepEqual(fallback, { ok: true });
  } finally {
    if (prevPrefix !== undefined) {
      process.env.REDIS_KEY_PREFIX = prevPrefix;
    } else {
      delete process.env.REDIS_KEY_PREFIX;
    }
    delete require.cache[redisConfigPath];
    delete require.cache[cacheServicePath];
  }
});
