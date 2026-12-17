const path = require('path');
const request = require('supertest');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

jest.setTimeout(120000);

describe('Integration: school optimistic concurrency', () => {
  let app;
  let mysqlPool;
  let redisClient;
  let cache;
  let queue;

  async function ensureSchoolsSchema(pool) {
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
      await pool.query('CREATE SPATIAL INDEX idx_schools_location ON schools (location)');
    }
  }

  beforeAll(async () => {
    const Redis = require('ioredis');
    redisClient = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', { maxRetriesPerRequest: null });
    await redisClient.ping();

    const createPool = require('../../config/db');
    mysqlPool = createPool();
    const conn = await mysqlPool.getConnection();
    conn.release();
    await ensureSchoolsSchema(mysqlPool);

    jest.doMock('../../middlewares/auth', () => ({
      authenticate: (req, res, next) => next(),
      authorize: () => (req, res, next) => next(),
    }));

    app = require('../../app');
    cache = require('../../lib/cache');
    queue = require('../../lib/queue');
  });

  afterAll(async () => {
    if (queue && queue.importQueue && typeof queue.importQueue.close === 'function') {
      try { await queue.importQueue.close(); } catch (e) {}
    }
    if (queue && queue.connection && typeof queue.connection.quit === 'function') {
      try { await queue.connection.quit(); } catch (e) {}
      try { queue.connection.disconnect(); } catch (e) {}
    }
    if (cache && cache.client && typeof cache.client.quit === 'function') {
      try { await cache.client.quit(); } catch (e) {}
      try { cache.client.disconnect(); } catch (e) {}
    }
    if (redisClient && typeof redisClient.quit === 'function') {
      try { await redisClient.quit(); } catch (e) {}
      try { redisClient.disconnect(); } catch (e) {}
    }
    if (mysqlPool && typeof mysqlPool.end === 'function') {
      try { await mysqlPool.end(); } catch (e) {}
    }
  });

  test('successful update with correct version', async () => {
    const unique = Date.now();
    const createRes = await request(app)
      .post('/api/v1/schools')
      .send({
        name: `OCC School ${unique}`,
        address: 'Addr 1',
        latitude: 12.3,
        longitude: 77.6,
      })
      .expect(201);

    const schoolId = createRes.body.id;

    const getRes = await request(app)
      .get(`/api/v1/schools/${schoolId}`)
      .expect(200);

    expect(getRes.body.version).toBe(0);

    const patchRes = await request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .send({ version: 0, name: `OCC School ${unique} Updated` })
      .expect(200);

    expect(patchRes.body.name).toBe(`OCC School ${unique} Updated`);
    expect(patchRes.body.version).toBe(1);
  });

  test('rejected update with stale version', async () => {
    const unique = Date.now();
    const createRes = await request(app)
      .post('/api/v1/schools')
      .send({
        name: `OCC Stale ${unique}`,
        address: 'Addr 2',
        latitude: 13.3,
        longitude: 78.6,
      })
      .expect(201);

    const schoolId = createRes.body.id;

    await request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .send({ version: 0, address: 'Addr 2 Updated' })
      .expect(200);

    const staleRes = await request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .send({ version: 0, name: `Should Conflict ${unique}` })
      .expect(409);

    expect(staleRes.body.error).toBe('Version conflict');
  });

  test('concurrent update scenario', async () => {
    const unique = Date.now();
    const initialName = `OCC Concurrent ${unique}`;
    const initialAddress = 'Addr 3';

    const createRes = await request(app)
      .post('/api/v1/schools')
      .send({
        name: initialName,
        address: initialAddress,
        latitude: 14.3,
        longitude: 79.6,
      })
      .expect(201);

    const schoolId = createRes.body.id;

    const req1 = request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .send({ version: 0, name: `${initialName} Winner?` });

    const req2 = request(app)
      .patch(`/api/v1/schools/${schoolId}`)
      .send({ version: 0, address: 'Addr 3 Winner?' });

    const [res1, res2] = await Promise.all([req1, req2]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const finalRes = await request(app)
      .get(`/api/v1/schools/${schoolId}`)
      .expect(200);

    expect(finalRes.body.version).toBe(1);

    const nameChanged = finalRes.body.name === `${initialName} Winner?`;
    const addressChanged = finalRes.body.address === 'Addr 3 Winner?';

    expect(nameChanged || addressChanged).toBe(true);
  });
});
