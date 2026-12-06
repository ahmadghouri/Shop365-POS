const countService = require('../services/stock-count.service');
const { canSeeCost } = require('../models/User');

async function listCounts(req, res) {
  const result = await countService.listCounts({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function getCount(req, res) {
  const count = await countService.getCount(req.validated.params.countId, {
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { count } });
}

async function createCount(req, res) {
  const { count, replayed } = await countService.createCount({
    userId: req.auth.userId,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { count } });
}

async function updateCountLines(req, res) {
  const count = await countService.updateCountLines({
    countId: req.validated.params.countId,
    items: req.validated.body.items,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { count } });
}

async function completeCount(req, res) {
  const count = await countService.completeCount({
    userId: req.auth.userId,
    countId: req.validated.params.countId,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { count } });
}

async function cancelCount(req, res) {
  const count = await countService.cancelCount({
    countId: req.validated.params.countId,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: { count } });
}

module.exports = { listCounts, getCount, createCount, updateCountLines, completeCount, cancelCount };
