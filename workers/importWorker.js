const { Worker, QueueEvents } = require('bullmq');
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse');
const logger = require('../lib/logger');
const createPool = require('../config/db');
const { connection } = require('../lib/queue');

const redisConnection = connection;

async function processFile(job) {
  const { filePath } = job.data;
  if (!filePath) throw new Error('No filePath in job data');

  const pool = createPool();
  const stream = fs.createReadStream(filePath);
  const parser = stream.pipe(parse({ columns: true, skip_empty_lines: true }));

  let processed = 0;
  for await (const record of parser) {
    // Expect columns: name,address,latitude,longitude
    const name = (record.name || record.name || '').trim();
    const address = (record.address || '').trim();
    const latitude = parseFloat(record.latitude);
    const longitude = parseFloat(record.longitude);
    if (!name || !address || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      logger.warn({ record }, 'Skipping invalid record');
      continue;
    }

    // Idempotent insert: check if exists by name+address
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [rows] = await conn.query('SELECT id FROM schools WHERE name = ? AND address = ? LIMIT 1', [name, address]);
      if (rows.length === 0) {
        await conn.query('INSERT INTO schools (name, address, latitude, longitude, location) VALUES (?, ?, ?, ?, POINT(?, ?))', [name, address, latitude, longitude, longitude, latitude]);
      } else {
        // Optionally update coordinates if changed
        const id = rows[0].id;
        await conn.query('UPDATE schools SET latitude = ?, longitude = ?, location = POINT(?, ?) WHERE id = ?', [latitude, longitude, longitude, latitude, id]);
      }
      await conn.commit();
      processed += 1;
      await job.updateProgress(processed);
    } catch (err) {
      await conn.rollback();
      throw err; // let BullMQ handle retry/backoff
    } finally {
      conn.release();
    }
  }

  // cleanup file
  try {
    await fs.promises.unlink(filePath);
  } catch (e) {
    logger.warn({ err: e, filePath }, 'Failed to delete uploaded file');
  }

  return { processed };
}

const worker = new Worker('import:schools', async (job) => {
  logger.info({ jobId: job.id }, 'Worker processing job');
  const result = await processFile(job);
  logger.info({ jobId: job.id, result }, 'Job completed');
  return result;
}, { connection: redisConnection, concurrency: 2 });

const queueEvents = new QueueEvents('import:schools', { connection: redisConnection });
queueEvents.on('failed', ({ jobId, failedReason }) => logger.error({ jobId, failedReason }, 'Job failed'));
queueEvents.on('completed', ({ jobId }) => logger.info({ jobId }, 'Job completed event'));

worker.on('failed', (job, err) => logger.error({ jobId: job.id, err }, 'Job failed in worker'));
worker.on('completed', (job, res) => logger.info({ jobId: job.id, res }, 'Job completed in worker'));

process.on('SIGINT', async () => {
  await worker.close();
  await queueEvents.close();
  process.exit(0);
});

logger.info('Import worker started');

module.exports = { worker, queueEvents };
