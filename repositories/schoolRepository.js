const createPool = require('../config/db');

async function insertSchool({ name, address, latitude, longitude }) {
  const pool = createPool();
  const sql = 'INSERT INTO schools (name, address, latitude, longitude, location) VALUES (?, ?, ?, ?, POINT(?, ?))';
  const [result] = await pool.query(sql, [name, address, latitude, longitude, longitude, latitude]);
  return result.insertId;
}

async function getAllSchools() {
  const pool = createPool();
  const [rows] = await pool.query('SELECT * FROM schools');
  return rows;
}

async function findNearby({ latitude, longitude, radiusMeters = 5000, limit = 10, offset = 0 }) {
  const pool = createPool();
  const lat = parseFloat(latitude);
  const lon = parseFloat(longitude);
  const radius = parseFloat(radiusMeters);

  // approximate degree deltas
  const latDelta = radius / 111320; // meters per degree latitude
  const lonDelta = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const minLat = lat - latDelta;
  const maxLat = lat + latDelta;
  const minLon = lon - lonDelta;
  const maxLon = lon + lonDelta;

  const sql = `
    SELECT id, name, address, latitude, longitude,
      ST_Distance_Sphere(location, POINT(?, ?)) AS distance
    FROM schools
    WHERE latitude BETWEEN ? AND ?
      AND longitude BETWEEN ? AND ?
    HAVING distance <= ?
    ORDER BY distance ASC
    LIMIT ? OFFSET ?
  `;

  const params = [lon, lat, minLat, maxLat, minLon, maxLon, radius, parseInt(limit, 10), parseInt(offset, 10)];
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function getSchoolById(id) {
  const pool = createPool();
  const [rows] = await pool.query('SELECT * FROM schools WHERE id = ? LIMIT 1', [id]);
  return rows[0];
}

async function updateSchoolWithVersion({ id, expectedVersion, name = null, address = null, latitude = null, longitude = null }) {
  const pool = createPool();
  const sql = `
    UPDATE schools
    SET
      name = COALESCE(?, name),
      address = COALESCE(?, address),
      latitude = COALESCE(?, latitude),
      longitude = COALESCE(?, longitude),
      location = POINT(COALESCE(?, longitude), COALESCE(?, latitude)),
      version = version + 1
    WHERE id = ? AND version = ?
  `;

  const [result] = await pool.query(sql, [
    name,
    address,
    latitude,
    longitude,
    longitude,
    latitude,
    id,
    expectedVersion,
  ]);

  return result.affectedRows === 1;
}

module.exports = {
  insertSchool,
  getAllSchools,
  findNearby,
  getSchoolById,
  updateSchoolWithVersion,
};
