const http = require('http');
const https = require('https');
const express = require('express');
const dotenv = require('dotenv');
const helmet = require('helmet');
const mongoSanitize = require('express-mongo-sanitize');

// Load env vars before requiring local modules that might depend on them
dotenv.config();

const cors = require('cors');
const compression = require('compression');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { initRedis, getRedisStatus, closeRedis } = require('./config/redis');
const cacheService = require('./services/cacheService');
const { initSocket } = require('./socket');
const employeeAuthRoutes = require('./employee/routes/authRoutes');
const employeeProfileRoutes = require('./employee/routes/profileRoutes');
const employerAuthRoutes = require('./employer/routes/authRoutes');
// Connect to database
connectDB();

const app = express();
const server = http.createServer(app);
app.use(helmet());
app.use(compression());

// Initialize Socket.io
initSocket(server);

// Transparent proxy for Firebase Auth Handler on custom domain (sahijob.com/__/auth/*)
app.use('/__/auth', (req, res) => {
  const targetUrl = `https://hr-website-6c387.firebaseapp.com/__/auth${req.url}`;
  https.get(targetUrl, (firebaseRes) => {
    res.writeHead(firebaseRes.statusCode, firebaseRes.headers);
    firebaseRes.pipe(res);
  }).on('error', (err) => {
    console.error('Firebase Auth proxy error:', err);
    res.status(500).send('Auth proxy error');
  });
});

// Keep existing large CMS, backup, profile and verification payloads working.
const legacyLargeJsonPaths = [
  '/api/admin/backup',
  '/api/homepage',
  '/api/footer',
  '/api/pages',
  '/api/employee/profile',
  '/api/verification',
  '/api/admin/site-settings'
];
const standardJsonParser = express.json({ limit: '100kb' });
const legacyLargeJsonParser = express.json({ limit: '10mb' });
app.use((req, res, next) => {
  const acceptsLargePayload = legacyLargeJsonPaths.some(
    (routePath) => req.path === routePath || req.path.startsWith(`${routePath}/`)
  );
  return (acceptsLargePayload ? legacyLargeJsonParser : standardJsonParser)(req, res, next);
});
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Enable CORS with 24h preflight cache so browsers skip repeated OPTIONS round-trips
app.use(cors({ maxAge: 86400 }));

app.use((req, res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = mongoSanitize.sanitize(req.body, { replaceWith: '_' });
  }
  const sanitizedQuery = mongoSanitize.sanitize(req.query, { replaceWith: '_' });
  Object.defineProperty(req, 'query', {
    configurable: true,
    enumerable: true,
    value: sanitizedQuery
  });
  next();
});

app.use((req, res, next) => {
  const query = { ...req.query };
  if (query.limit !== undefined) {
    const requestedLimit = Number.parseInt(query.limit, 10);
    if (Number.isFinite(requestedLimit)) query.limit = String(Math.min(Math.max(requestedLimit, 1), 50));
  }
  Object.defineProperty(req, 'query', {
    configurable: true,
    enumerable: true,
    value: query
  });
  next();
});

// Mount routers
app.use('/api/employee/auth', employeeAuthRoutes);
app.use('/api/employee/profile', employeeProfileRoutes);
app.use('/api/employee/jobs', require('./employee/routes/jobRoutes'));
app.use('/api/employee/messages', require('./employee/routes/messageRoutes'));
app.use('/api/employer/auth', employerAuthRoutes);
app.use('/api/employer/jobs', require('./employer/routes/jobRoutes'));
app.use('/api/employer/employees', require('./employer/routes/employeeRoutes'));
app.use('/api/employer/messages', require('./employer/routes/messageRoutes'));
app.use('/api/employer/sheets', require('./employer/routes/googleSheetRoutes'));
app.use('/api/pages', require('./routes/pageRoutes'));
app.use('/api/homepage', require('./routes/homepageRoutes'));
app.use('/api/footer', require('./routes/footerRoutes'));
app.use('/api/mux', require('./routes/muxRoutes'));
app.use('/api/admin', require('./routes/adminRoutes'));
app.use('/api/admin', require('./routes/adminAccountRoutes'));
app.use('/api/admin/auth', require('./routes/adminAuthRoutes'));
app.use('/api/admin/backup', require('./routes/backupRoutes'));
app.use('/api/education', require('./routes/educationRoutes'));
app.use('/api/institutions', require('./routes/institutionRoutes'));
app.use('/api/occupations', require('./routes/occupationRoutes'));
app.use('/api/companies', require('./routes/companyRoutes'));
app.use('/api/support', require('./routes/supportRoutes'));
app.use('/api/admin/support', require('./routes/adminSupportRoutes'));
app.use('/api/admin/otp-locks', require('./routes/adminOtpLockRoutes'));
app.use('/api/verification', require('./routes/verificationRoutes'));
app.use('/api/admin/verifications', require('./routes/adminVerificationRoutes'));
app.use('/api/download', require('./routes/downloadRoutes'));

// SEO, Sitemap & Robots
const seoRoutes = require('./routes/seoRoutes');
app.get('/sitemap.xml', async (req, res, next) => {
  const { generateSitemapXml } = require('./services/seoService');
  try {
    const { xml } = await generateSitemapXml();
    res.header('Content-Type', 'application/xml');
    res.header('Cache-Control', 'public, max-age=3600');
    return res.send(xml);
  } catch (err) {
    next(err);
  }
});
app.get('/robots.txt', async (req, res, next) => {
  const { generateRobotsTxt } = require('./services/seoService');
  try {
    const txt = await generateRobotsTxt();
    res.header('Content-Type', 'text/plain');
    res.header('Cache-Control', 'public, max-age=3600');
    return res.send(txt);
  } catch (err) {
    next(err);
  }
});
app.use('/api/seo', seoRoutes);

// Root health check endpoint
app.get('/', (req, res) => {
  res.status(200).send('API Server is running');
});

app.get('/health', (req, res) => {
  const dbState = mongoose.connection.readyState;
  const dbStatus = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  }[dbState] || 'unknown';
  res.status(dbState === 1 ? 200 : 503).json({
    status: dbState === 1 ? 'healthy' : 'degraded',
    database: dbStatus,
    redis: getRedisStatus(),
    cache: cacheService.getStats(),
    mongoConfigured: Boolean(process.env.MONGO_URI),
    lastError: global.__lastMongoError || null,
    timestamp: new Date()
  });
});

const PORT = process.env.PORT || 5000;
const { initBackupScheduler } = require('./services/backupSchedulerService');

server.listen(PORT, async () => {
  console.log(`Server running on port ${PORT}`);
  // Initialize Redis L2 cache (non-blocking fallback to L1/DB if unconfigured or unavailable)
  await initRedis();
  // Initialize automated 15-day database backup scheduler
  initBackupScheduler();
  // Idempotently seed default support problems
  const { seedSupportProblems } = require('./controllers/supportController');
  seedSupportProblems();
  const { seedSupportQuickReplies } = require('./controllers/supportController');
  seedSupportQuickReplies();

  // Warm critical public L1+Redis caches asynchronously in background
  setImmediate(async () => {
    try {
      const { getSeoSettings } = require('./services/seoService');
      const { warmPublicJobDetails } = require('./services/cacheWarmer');
      const localPort = server.address()?.port || PORT;
      const base = `http://127.0.0.1:${localPort}`;
      await Promise.allSettled([
        getSeoSettings(),
        fetch(`${base}/api/homepage`),
        fetch(`${base}/api/footer`),
        fetch(`${base}/api/pages?status=Published`),
        fetch(`${base}/api/employee/jobs`),
        fetch(`${base}/api/support/problems`),
        fetch(`${base}/api/support/quick-replies`),
        fetch(`${base}/api/education/boards`),
        fetch(`${base}/api/education/courses`),
        fetch(`${base}/api/education/meta`),
        warmPublicJobDetails(25),
      ]);
      console.log('[CacheWarm] Public L1 + Redis caches pre-warmed');
    } catch (_) {}
  });
});

const gracefulShutdown = async () => {
  await closeRedis();
  server.close(() => process.exit(0));
};

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
