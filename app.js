require('dotenv').config();
const getAccessTokenSecret = require('./config/accessTokenSecret');
if (require.main === module) {
  getAccessTokenSecret();
}

require('express-async-errors');
const express = require('express');
const logger = require('./lib/logger');
const createPool = require('./config/db');
const errorHandler = require('./middlewares/errorHandler');

const schoolsRouter = require('./routes/v1/schools');
const authRouter = require('./routes/v1/auth');
const jobsRouter = require('./routes/v1/jobs');

const app = express();

app.use(express.json());
const fs = require('fs');
fs.mkdirSync('tmp/uploads', { recursive: true });

// Mount versioned API
app.use('/api/v1/schools', schoolsRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/jobs', jobsRouter);

// Health endpoint
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Error handler
app.use(errorHandler);

const PORT = process.env.PORT || 3000;
async function start() {
  try {
    const pool = createPool();
    const conn = await pool.getConnection();
    conn.release();
    logger.info('Connected to MySQL database (pool)');
  } catch (err) {
    logger.error({ err }, 'MySQL pool initialization failed');
  }

  app.listen(PORT, () => logger.info(`Server is running on port ${PORT}`));
}

if (require.main === module) {
  start();
}

module.exports = app;