const schoolRepo = require('../repositories/schoolRepository');
const cache = require('../lib/cache');

const SEARCH_TTL = parseInt(process.env.SEARCH_CACHE_TTL || '60', 10); // seconds
const DETAIL_TTL = parseInt(process.env.DETAIL_CACHE_TTL || '300', 10);

function getDistance(lat1, lon1, lat2, lon2) {
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function addSchool(payload) {
  const id = await schoolRepo.insertSchool(payload);
  // invalidate nearby search caches and school detail cache
  // delete all nearby:* keys and the school detail key
  try {
    await cache.delByPattern('nearby:*');
    await cache.del(`school:${id}`);
  } catch (e) {
    // log and continue
  }
  return { id };
}


// Legacy in-memory listing kept for benchmarking
async function listSchoolsLegacy({ latitude, longitude, page = 1, per_page = 10 }) {
  const latNum = parseFloat(latitude);
  const lonNum = parseFloat(longitude);
  const all = await schoolRepo.getAllSchools();

  // compute distance and sort
  const withDist = all.map((s) => ({
    ...s,
    distance: getDistance(latNum, lonNum, parseFloat(s.latitude), parseFloat(s.longitude)),
  }));

  withDist.sort((a, b) => a.distance - b.distance);

  // pagination (page is 1-based)
  const limit = parseInt(per_page, 10) || 10;
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const pageItems = withDist.slice(offset, offset + limit);

  return {
    meta: {
      total: withDist.length,
      page: parseInt(page, 10) || 1,
      per_page: limit,
    },
    data: pageItems,
  };
}

// New DB-backed spatial search
async function listSchools({ latitude, longitude, page = 1, per_page = 10, radius = 5000 }) {
  const limit = parseInt(per_page, 10) || 10;
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  // cache key: nearby:<lat_rounded>:<lon_rounded>:<radius>:page:per_page
  const latKey = Number(parseFloat(latitude).toFixed(4));
  const lonKey = Number(parseFloat(longitude).toFixed(4));
  const key = `nearby:${latKey}:${lonKey}:${radius}:p${page}:s${per_page}`;
  const cached = await cache.get(key);
  if (cached) return cached;

  const rows = await schoolRepo.findNearby({ latitude, longitude, radiusMeters: radius, limit, offset });
  const result = { meta: { total: rows.length, page: parseInt(page, 10) || 1, per_page: limit }, data: rows };
  await cache.set(key, result, SEARCH_TTL);
  const total = rows.length; // note: this is page count; full total would need a COUNT query
  return result;
}

async function getSchoolById(id) {
  const key = `school:${id}`;
  const cached = await cache.get(key);
  if (cached) return cached;
  const row = await schoolRepo.getSchoolById(id);
  if (row) await cache.set(key, row, DETAIL_TTL);
  return row;
}

async function updateSchool(id, { expectedVersion, updates }) {
  const current = await schoolRepo.getSchoolById(id);
  if (!current) {
    const err = new Error('Not found');
    err.statusCode = 404;
    throw err;
  }

  const ok = await schoolRepo.updateSchoolWithVersion({
    id,
    expectedVersion,
    name: updates.name,
    address: updates.address,
    latitude: updates.latitude,
    longitude: updates.longitude,
  });

  if (!ok) {
    const err = new Error('Version conflict');
    err.statusCode = 409;
    throw err;
  }

  const updated = await schoolRepo.getSchoolById(id);
  try {
    await cache.delByPattern('nearby:*');
    await cache.del(`school:${id}`);
  } catch (e) {
    // log and continue
  }
  return updated;
}

module.exports = {
  addSchool,
  listSchools,
  listSchoolsLegacy,
  getSchoolById,
  updateSchool,
  enqueueImportJob: async (filePath) => {
    const { addImportJob } = require('../lib/queue');
    const jobId = await addImportJob({ filePath });
    return jobId;
  },
};
