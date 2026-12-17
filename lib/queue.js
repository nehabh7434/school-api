const { Queue, Job } = require('bullmq');
const IORedis = require('ioredis');
const logger = require('./logger');

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

const importQueue = new Queue('import:schools', { connection });

async function addImportJob(payload, opts = {}) {
  const job = await importQueue.add('import-csv', payload, Object.assign({
    attempts: 5,
    backoff: { type: 'exponential', delay: 1000 },
    removeOnComplete: true,
    removeOnFail: false,
  }, opts));
  logger.info({ jobId: job.id }, 'Enqueued import job');
  return job.id;
}

async function getJob(jobId) {
  const job = await importQueue.getJob(jobId);
  return job;
}

module.exports = { importQueue, addImportJob, getJob, connection };
