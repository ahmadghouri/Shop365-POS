const { canSeeCost } = require('../models/User');
const writeOffService = require('../services/write-off.service');

async function createWriteOff(req, res) {
  const { writeOff, replayed } = await writeOffService.createWriteOff({
    actor: req.auth,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { writeOff } });
}

async function listWriteOffs(req, res) {
  const result = await writeOffService.listWriteOffs({
    actor: req.auth,
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function getWriteOff(req, res) {
  const result = await writeOffService.getWriteOff({
    actor: req.auth,
    ...req.validated.params,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function approveWriteOff(req, res) {
  const result = await writeOffService.approveWriteOff({
    actor: req.auth,
    ...req.validated.params,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function rejectWriteOff(req, res) {
  const result = await writeOffService.rejectWriteOff({
    actor: req.auth,
    ...req.validated.params,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function cancelWriteOff(req, res) {
  const result = await writeOffService.cancelWriteOff({
    actor: req.auth,
    ...req.validated.params,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function reverseWriteOff(req, res) {
  const result = await writeOffService.reverseWriteOff({
    actor: req.auth,
    ...req.validated.params,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

module.exports = {
  reverseWriteOff,
  createWriteOff,
  listWriteOffs,
  getWriteOff,
  approveWriteOff,
  rejectWriteOff,
  cancelWriteOff,
};
