const Redis = require('ioredis');
const logger = require('./logger');

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const client = new Redis(redisUrl);

client.on('error', (err) => logger.error({ err }, 'Redis error'));

async function get(key) {
  const v = await client.get(key);
  return v ? JSON.parse(v) : null;
}

async function set(key, value, ttlSeconds = 60) {
  const s = JSON.stringify(value);
  if (ttlSeconds > 0) {
    await client.set(key, s, 'EX', ttlSeconds);
  } else {
    await client.set(key, s);
  }
}

async function del(key) {
  await client.del(key);
}

// delete keys matching pattern (use SCAN to avoid blocking)
async function delByPattern(pattern) {
  const stream = client.scanStream({ match: pattern, count: 100 });
  const keys = [];
  return new Promise((resolve, reject) => {
    stream.on('data', (resultKeys) => {
      if (resultKeys.length) {
        keys.push(...resultKeys);
      }
    });
    stream.on('end', async () => {
      if (keys.length) {
        try {
          await client.del(...keys);
        } catch (e) {
          logger.error({ err: e }, 'Error deleting keys by pattern');
        }
      }
      resolve(keys.length);
    });
    stream.on('error', reject);
  });
}

module.exports = { client, get, set, del, delByPattern };
