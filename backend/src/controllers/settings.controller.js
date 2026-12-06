const settingsService = require('../services/settings.service');

async function getSettings(req, res) {
  const settings = await settingsService.getSettings();
  res.json({ data: { settings } });
}

async function updateSettings(req, res) {
  const settings = await settingsService.updateSettings(req.validated.body, req.auth.userId);
  res.json({ data: { settings } });
}

module.exports = { getSettings, updateSettings };
