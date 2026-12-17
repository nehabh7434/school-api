const express = require('express');
const router = express.Router();
const controller = require('../../controllers/schoolsController');
const validate = require('../../middlewares/validate');
const Joi = require('joi');

const auth = require('../../middlewares/auth');
const multer = require('multer');
const upload = multer({ dest: 'tmp/uploads/' });

const createSchema = Joi.object({
  name: Joi.string().max(255).required(),
  address: Joi.string().max(255).required(),
  latitude: Joi.number().required(),
  longitude: Joi.number().required(),
});

const listSchema = Joi.object({
  latitude: Joi.number().required(),
  longitude: Joi.number().required(),
  radius: Joi.number().min(1).optional(),
  page: Joi.number().integer().min(1).optional(),
  per_page: Joi.number().integer().min(1).max(100).optional(),
});

const patchSchema = Joi.object({
  version: Joi.number().integer().min(0).required(),
  name: Joi.string().max(255).optional(),
  address: Joi.string().max(255).optional(),
  latitude: Joi.number().optional(),
  longitude: Joi.number().optional(),
}).or('name', 'address', 'latitude', 'longitude');

router.post('/', auth.authenticate, auth.authorize(['admin', 'editor']), validate(createSchema), controller.createSchool);
router.get('/', validate(listSchema, 'query'), controller.listSchools);
router.get('/:id', controller.getSchool);
router.patch('/:id', auth.authenticate, auth.authorize(['admin', 'editor']), validate(patchSchema), controller.patchSchool);
// bulk import CSV (multipart/form-data, file field 'file')
router.post('/bulk-import', auth.authenticate, auth.authorize(['admin', 'editor']), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file is required' });
    const filePath = req.file.path;
    const jobId = await require('../../services/schoolService').enqueueImportJob(filePath);
    res.status(202).json({ jobId });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
