const fs = require('fs');
const path = require('path');
const request = require('supertest');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

jest.setTimeout(120000);

describe('Integration: bulk CSV import workflow', () => {
  let app;
  let workerModule;
  let queue;
  let schoolRepo;
  let mysqlPool;
  let redisClient;
  let cache;
  let workerSigintHandlers = [];
  const tmpDir = path.join(__dirname, '../../tmp/test-import');

  async function ensureSchoolsSpatialSchema(pool) {
    if (!pool) return;

    await pool.query(`
      CREATE TABLE IF NOT EXISTS schools (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        address VARCHAR(255) NOT NULL,
        latitude DOUBLE NOT NULL,
        longitude DOUBLE NOT NULL,
        location POINT NOT NULL,
        version INT NOT NULL DEFAULT 0
      ) ENGINE=InnoDB
    `);

    const [locationColumns] = await pool.query("SHOW COLUMNS FROM schools LIKE 'location'");
    if (locationColumns.length === 0) {
      await pool.query('ALTER TABLE schools ADD COLUMN location POINT NULL');
    }

    const [versionColumns] = await pool.query("SHOW COLUMNS FROM schools LIKE 'version'");
    if (versionColumns.length === 0) {
      await pool.query('ALTER TABLE schools ADD COLUMN version INT NOT NULL DEFAULT 0');
    }

    await pool.query(`
      UPDATE schools
      SET location = POINT(longitude, latitude)
      WHERE location IS NULL
        AND latitude IS NOT NULL
        AND longitude IS NOT NULL
    `);

    const [nullLocationRows] = await pool.query('SELECT COUNT(*) AS count FROM schools WHERE location IS NULL');
    if (nullLocationRows[0].count > 0) {
      throw new Error(`Cannot enforce NOT NULL on schools.location; ${nullLocationRows[0].count} rows still have NULL location`);
    }

    await pool.query('ALTER TABLE schools MODIFY COLUMN location POINT NOT NULL');

    const [locationIndexes] = await pool.query("SHOW INDEX FROM schools WHERE Key_name = 'idx_schools_location'");
    if (locationIndexes.length === 0) {
      try {
        await pool.query('CREATE SPATIAL INDEX idx_schools_location ON schools (location)');
      } catch (error) {
        if (!String(error.message).includes('already exists') && !String(error.message).includes('Duplicate key')) {
          throw error;
        }
      }
    }

    const [latIndexes] = await pool.query("SHOW INDEX FROM schools WHERE Key_name = 'idx_schools_lat'");
    if (latIndexes.length === 0) {
      try {
        await pool.query('CREATE INDEX idx_schools_lat ON schools (latitude)');
      } catch (error) {
        if (!String(error.message).includes('already exists') && !String(error.message).includes('Duplicate key')) {
          throw error;
        }
      }
    }

    const [lonIndexes] = await pool.query("SHOW INDEX FROM schools WHERE Key_name = 'idx_schools_lon'");
    if (lonIndexes.length === 0) {
      try {
        await pool.query('CREATE INDEX idx_schools_lon ON schools (longitude)');
      } catch (error) {
        if (!String(error.message).includes('already exists') && !String(error.message).includes('Duplicate key')) {
          throw error;
        }
      }
    }
  }

  beforeAll(async () => {
    // require cache/queue and ensure Redis is reachable
    const Redis = require('ioredis');
    const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
    redisClient = new Redis(redisUrl, { maxRetriesPerRequest: null });
    try {
      await redisClient.ping();
    } catch (err) {
      console.error('Redis setup failed in integration test', {
        message: err && err.message,
      });
      if (redisClient && typeof redisClient.quit === 'function') {
        await redisClient.quit();
      }
      redisClient = null;
      throw err;
    }

    // ensure DB reachable using the same env config loaded by the app
    const createPool = require('../../config/db');
    mysqlPool = createPool();
    let conn;
    try {
      conn = await mysqlPool.getConnection();
      await ensureSchoolsSpatialSchema(mysqlPool);
    } catch (err) {
      console.error('MySQL setup failed in integration test', {
        code: err && err.code,
        message: err && err.message,
        sqlMessage: err && err.sqlMessage,
      });
      if (mysqlPool && typeof mysqlPool.end === 'function') {
        await mysqlPool.end();
      }
      mysqlPool = null;
      throw err;
    } finally {
      if (conn) conn.release();
    }

    // mock auth middleware to bypass auth for uploads
    jest.doMock('../../middlewares/auth', () => ({
      authenticate: (req, res, next) => next(),
      authorize: () => (req, res, next) => next(),
    }));

    // require app after mocking auth
    app = require('../../app');
    cache = require('../../lib/cache');

    // Load queue and clear stale jobs from previous runs before starting worker.
    queue = require('../../lib/queue');
    if (queue && queue.importQueue) {
      try {
        await queue.importQueue.obliterate({ force: true });
      } catch (err) {
        // Ignore "Cannot obliterate non-paused queue" and fall back to explicit cleaning.
      }
      try {
        await queue.importQueue.drain(true);
      } catch (err) {}
      try {
        await queue.importQueue.clean(0, 1000, 'failed');
      } catch (err) {}
      try {
        await queue.importQueue.clean(0, 1000, 'completed');
      } catch (err) {}
      try {
        await queue.importQueue.clean(0, 1000, 'wait');
      } catch (err) {}
      try {
        await queue.importQueue.clean(0, 1000, 'delayed');
      } catch (err) {}
      try {
        await queue.importQueue.clean(0, 1000, 'active');
      } catch (err) {}
    }

    // start worker by requiring the worker module
    const existingSigintHandlers = new Set(process.listeners('SIGINT'));
    workerModule = require('../../workers/importWorker');
    workerSigintHandlers = process
      .listeners('SIGINT')
      .filter((handler) => !existingSigintHandlers.has(handler));

    // load repo
    schoolRepo = require('../../repositories/schoolRepository');

    // ensure tmp dir
    fs.mkdirSync(tmpDir, { recursive: true });
  });

  afterAll(async () => {
    if (workerModule && workerModule.worker && typeof workerModule.worker.close === 'function') {
      try { await workerModule.worker.close(); } catch (e) {}
    }
    if (workerModule && workerModule.queueEvents && typeof workerModule.queueEvents.close === 'function') {
      try { await workerModule.queueEvents.close(); } catch (e) {}
    }
    for (const handler of workerSigintHandlers) {
      try { process.removeListener('SIGINT', handler); } catch (e) {}
    }
    if (queue && queue.importQueue && typeof queue.importQueue.close === 'function') {
      try { await queue.importQueue.close(); } catch (e) {}
    }
    if (queue && queue.connection && typeof queue.connection.quit === 'function') {
      try { await queue.connection.quit(); } catch (e) {}
      try { queue.connection.disconnect(); } catch (e) {}
    }
    if (redisClient && typeof redisClient.quit === 'function') {
      try { await redisClient.quit(); } catch (e) {}
      try { redisClient.disconnect(); } catch (e) {}
    }
    if (cache && cache.client && typeof cache.client.quit === 'function') {
      try { await cache.client.quit(); } catch (e) {}
      try { cache.client.disconnect(); } catch (e) {}
    }
    if (mysqlPool && typeof mysqlPool.end === 'function') {
      try { await mysqlPool.end(); } catch (e) {}
    }
    // cleanup tmp
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
    // Let BullMQ/Redis internal teardown timers settle before Jest exit check.
    await new Promise((resolve) => setTimeout(resolve, 1200));
  });

  test('CSV upload enqueues job and worker processes valid rows idempotently', async () => {
    const csvPath = path.join(tmpDir, `schools-${Date.now()}.csv`);
    const uid = Date.now();
    const nameA = `School A ${uid}`;
    const nameB = `School B ${uid}`;
    const csv = [
      'name,address,latitude,longitude',
      `${nameA},Addr A,10.0,20.0`,
      `${nameA},Addr A,10.0,20.0`,
      'Bad Row,MissingLat,,30.0',
      `${nameB},Addr B,11.0,21.0`,
    ].join('\n');
    fs.writeFileSync(csvPath, csv);

    const res = await request(app)
      .post('/api/v1/schools/bulk-import')
      .attach('file', csvPath)
      .expect(202);

    expect(res.body).toHaveProperty('jobId');
    const jobId = res.body.jobId;

    const getCounts = async () => {
      const allRows = await schoolRepo.getAllSchools();
      const countA = allRows.filter((s) => s.name === nameA && s.address === 'Addr A').length;
      const countB = allRows.filter((s) => s.name === nameB && s.address === 'Addr B').length;
      return { countA, countB };
    };

    let state = null;
    let failedReason = null;
    let counts = { countA: 0, countB: 0 };
    let attempts = 0;
    for (;;) {
      const statusRes = await request(app).get(`/api/v1/jobs/${jobId}`);
      if (statusRes.status === 200) {
        state = statusRes.body.state;
        failedReason = statusRes.body.failedReason || null;
      }

      counts = await getCounts();
      const dbLooksComplete = counts.countA === 1 && counts.countB === 1;

      // Jobs may be removed quickly on completion; DB side-effects confirm success.
      if (state === 'completed' || dbLooksComplete) break;
      if (state === 'failed') break;

      await new Promise((r) => setTimeout(r, 500));
      attempts += 1;
      if (attempts > 120) throw new Error('Job did not complete in time');
    }

    if (state === 'failed') {
      throw new Error(`Import job failed: ${failedReason || 'unknown reason'}`);
    }

    expect(counts.countA).toBe(1);
    expect(counts.countB).toBe(1);
  });

  test('enqueue failing job retries and ends failed after attempts', async () => {
    // enqueue a malformed CSV to force worker parse errors and retries
    const badCsvPath = path.join(tmpDir, `bad-${Date.now()}.csv`);
    const badCsv = [
      'name,address,latitude,longitude',
      'Good,Addr,10.0,20.0',
      'broken-row-without-expected-columns',
    ].join('\n');
    fs.writeFileSync(badCsvPath, badCsv);

    const { addImportJob, getJob } = queue;
    const jobId = await addImportJob({ filePath: badCsvPath }, { attempts: 3, backoff: { type: 'exponential', delay: 100 } });
    expect(jobId).toBeDefined();

    // poll until failed
    let state = null;
    let info;
    for (let i = 0; i < 60; i++) {
      const job = await getJob(jobId);
      if (!job) { await new Promise((r) => setTimeout(r, 200)); continue; }
      state = await job.getState();
      if (state === 'failed' || state === 'completed') {
        info = job;
        break;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    expect(state).toBe('failed');
    const job = info;
    expect(job.attemptsMade).toBeGreaterThanOrEqual(1);
  });
});
