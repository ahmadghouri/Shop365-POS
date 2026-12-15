const conversionService = require('../services/stock-conversion.service');
const { canSeeCost } = require('../models/User');

async function listConversions(req, res) {
  const result = await conversionService.listConversions({
    ...req.validated.query,
    includeCost: await canSeeCost(req.auth),
  });
  res.json({ data: result });
}

async function createConversion(req, res) {
  const { conversion, replayed } = await conversionService.createConversion({
    userId: req.auth.userId,
    ...req.validated.body,
    includeCost: await canSeeCost(req.auth),
  });
  res.status(replayed ? 200 : 201).json({ data: { conversion } });
}

module.exports = { listConversions, createConversion };
