const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const winston = require('winston');
const { ipoRouter } = require('./routes/ipoRoutes');

// ─── Winston Logger ─────────────────────────────────────────
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'HH:mm:ss' }),
    winston.format.printf(({ timestamp, level, message }) => {
      const lvl = level.toUpperCase().padEnd(5);
      return `[${timestamp}] ${lvl} ${message}`;
    })
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'error.log', level: 'error' }),
    new winston.transports.File({ filename: 'combined.log' }),
  ],
});

// Replace global console with winston so all existing console.log calls are captured
const origConsole = { log: console.log, error: console.error, warn: console.warn };
console.log = (...args) => logger.info(args.map(String).join(' '));
console.error = (...args) => logger.error(args.map(String).join(' '));
console.warn = (...args) => logger.warn(args.map(String).join(' '));

// ─── Express App ─────────────────────────────────────────────
const app = express();
const PORT = process.env.PORT || 3001;

// Security headers (helmet ⭐10k+)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false, // disabled for base64 image data URLs
}));

app.use(
  cors({
    origin: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  })
);
app.use(express.json({ limit: '5mb' }));

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const ms = Date.now() - start;
    const status = res.statusCode;
    const color = status >= 400 ? 'error' : 'info';
    logger[color](`${req.method} ${req.originalUrl} → ${status} (${ms}ms)`);
  });
  next();
});

app.use('/api', ipoRouter);

app.listen(PORT, () => {
  logger.info(`═══════════════════════════════════════════`);
  logger.info(`  Backend server running on port ${PORT}`);
  logger.info(`  Security: helmet enabled`);
  logger.info(`  Logging:  winston → console + file`);
  logger.info(`═══════════════════════════════════════════`);
});
