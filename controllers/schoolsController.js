const schoolService = require('../services/schoolService');
const logger = require('../lib/logger');

async function createSchool(req, res, next) {
  try {
    const { name, address, latitude, longitude } = req.body;
    const result = await schoolService.addSchool({ name, address, latitude, longitude });
    logger.info({ id: result.id }, 'School created');
    res.status(201).json({ message: 'School added', id: result.id });
  } catch (err) {
    next(err);
  }
}

async function listSchools(req, res, next) {
  try {
    const { latitude, longitude, page, per_page, radius } = req.query;
    const result = await schoolService.listSchools({ latitude, longitude, page, per_page, radius });
    res.json(result);
  } catch (err) {
    next(err);
  }
}

async function getSchool(req, res, next) {
  try {
    const { id } = req.params;
    const row = await schoolService.getSchoolById(id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    next(err);
  }
}

async function patchSchool(req, res, next) {
  try {
    const { id } = req.params;
    const { version, name, address, latitude, longitude } = req.body;
    const updated = await schoolService.updateSchool(id, {
      expectedVersion: version,
      updates: { name, address, latitude, longitude },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createSchool,
  listSchools,
  getSchool,
  patchSchool,
};