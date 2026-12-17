const express = require('express');
const router = express.Router();
const controller = require('../../controllers/jobsController');

router.get('/:id', controller.getJobStatus);

module.exports = router;
