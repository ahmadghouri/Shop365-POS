const adminService = require('../services/admin.service');

async function getStats(req, res) {
  const stats = await adminService.getStats();
  res.json({ data: { stats } });
}

async function listUsers(req, res) {
  const result = await adminService.listUsers(req.validated.query);
  res.json({ data: result });
}

async function createUser(req, res) {
  const user = await adminService.createUser({
    actorId: req.auth.userId,
    ...req.validated.body,
  });
  res.status(201).json({ data: { user } });
}

async function updateUser(req, res) {
  const user = await adminService.updateUser({
    actorId: req.auth.userId,
    userId: req.validated.params.userId,
    ...req.validated.body,
  });
  res.json({ data: { user } });
}

async function setUserPassword(req, res) {
  await adminService.setUserPassword({
    actorId: req.auth.userId,
    userId: req.validated.params.userId,
    password: req.validated.body.password,
  });
  res.status(204).end();
}

async function updateUserRole(req, res) {
  const user = await adminService.updateUserRole({
    actorId: req.auth.userId,
    userId: req.validated.params.userId,
    role: req.validated.body.role,
  });
  res.json({ data: { user } });
}

async function updateUserPermissions(req, res) {
  const user = await adminService.updateUserPermissions({
    actorId: req.auth.userId,
    userId: req.validated.params.userId,
    permissions: req.validated.body.permissions,
  });
  res.json({ data: { user } });
}

async function revokeUserSessions(req, res) {
  await adminService.revokeUserSessions({
    actorId: req.auth.userId,
    userId: req.validated.params.userId,
  });
  res.status(204).end();
}

module.exports = {
  getStats,
  listUsers,
  createUser,
  updateUser,
  setUserPassword,
  updateUserRole,
  updateUserPermissions,
  revokeUserSessions,
};
