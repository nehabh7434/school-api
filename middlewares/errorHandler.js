const logger = require('../lib/logger');

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  logger.error({ err, url: req.originalUrl, method: req.method }, 'Unhandled error');
  if (res.headersSent) return next(err);
  const status = err.statusCode || 500;
  const message = err.message || 'Internal Server Error';
  res.status(status).json({ error: message });
}

module.exports = errorHandler;
