const Joi = require('joi');

function validate(schema, property = 'body') {
  return (req, res, next) => {
    const obj = req[property];
    const { error, value } = schema.validate(obj, { abortEarly: false, stripUnknown: true });
    if (error) {
      const details = error.details.map((d) => d.message);
      return res.status(400).json({ error: 'Validation error', details });
    }
    // replace the validated value
    req[property] = value;
    return next();
  };
}

module.exports = validate;
