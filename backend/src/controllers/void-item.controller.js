const voidItemService = require('../services/void-item.service');

async function recordVoidItems(req, res) {
  const result = await voidItemService.recordVoidItems({
    actor: req.auth,
    ...req.validated.body,
  });
  res.status(201).json({ data: result });
}

async function listVoidItems(req, res) {
  res.json({ data: await voidItemService.listVoidItems(req.validated.query) });
}

module.exports = { recordVoidItems, listVoidItems };
