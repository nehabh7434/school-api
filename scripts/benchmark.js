const schoolService = require('../services/schoolService');

async function time(fn, iterations = 5) {
  const times = [];
  for (let i = 0; i < iterations; i++) {
    const t0 = Date.now();
    await fn();
    const t1 = Date.now();
    times.push(t1 - t0);
  }
  const sum = times.reduce((a, b) => a + b, 0);
  return { times, avg: sum / times.length };
}

async function run() {
  const coords = { latitude: 12.34, longitude: 56.78 };
  console.log('Benchmarking legacy in-memory approach...');
  const legacy = await time(() => schoolService.listSchoolsLegacy({ ...coords, page: 1, per_page: 10 }), 5);
  console.log('Legacy times (ms):', legacy.times, 'avg:', legacy.avg);

  console.log('Benchmarking DB-backed spatial approach...');
  const db = await time(() => schoolService.listSchools({ ...coords, page: 1, per_page: 10, radius: 50000 }), 5);
  console.log('DB times (ms):', db.times, 'avg:', db.avg);

  console.log('Summary:');
  console.log(`Legacy avg ${legacy.avg} ms vs DB avg ${db.avg} ms`);
}

run().catch((err) => {
  console.error('Benchmark error:', err);
  process.exit(1);
});
