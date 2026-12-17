const { getJob } = require('../lib/queue');

async function getJobStatus(req, res, next) {
  try {
    const { id } = req.params;
    const job = await getJob(id);
    if (!job) return res.status(404).json({ error: 'Job not found' });
    const state = await job.getState();
    const progress = job.progress || 0;
    const failedReason = job.failedReason || null;
    res.json({ id: job.id, state, progress, failedReason });
  } catch (err) {
    next(err);
  }
}

module.exports = { getJobStatus };
