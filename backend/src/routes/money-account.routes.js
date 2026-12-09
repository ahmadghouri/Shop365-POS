const { Router } = require('express');
const controller = require('../controllers/money-account.controller');
const {
  authenticate,
  requireAccess,
  requirePermission,
  requireRole,
} = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listAccountsQuery,
  accountIdParams,
  entryIdParams,
  createAccountBody,
  updateAccountBody,
  ledgerQuery,
  moneyInBody,
  transferBody,
  voidEntryBody,
} = require('../validators/money-account.validators');

/**
 * The shop's money accounts and their ledgers. Anyone who pays suppliers can list the accounts
 * to pay from; the `accounts` permission changes them and moves money.
 */
function createMoneyAccountRouter() {
  const router = Router();

  router.use(authenticate, requireAccess('accounts', 'supplierPayments', 'receivePurchaseOrders'));

  router.get('/', validate({ query: listAccountsQuery }), controller.listAccounts);
  router.post(
    '/',
    requirePermission('accounts'),
    validate({ body: createAccountBody }),
    controller.createAccount,
  );
  router.post(
    '/transfers',
    requirePermission('accounts'),
    validate({ body: transferBody }),
    controller.createTransfer,
  );
  router.post(
    '/entries/:entryId/void',
    requireRole('super_admin'),
    validate({ params: entryIdParams, body: voidEntryBody }),
    controller.voidEntry,
  );
  router.patch(
    '/:accountId',
    requirePermission('accounts'),
    validate({ params: accountIdParams, body: updateAccountBody }),
    controller.updateAccount,
  );
  router.get(
    '/:accountId/entries',
    requireAccess('accounts'),
    validate({ params: accountIdParams, query: ledgerQuery }),
    controller.getLedger,
  );
  router.post(
    '/:accountId/money-in',
    requirePermission('accounts'),
    validate({ params: accountIdParams, body: moneyInBody }),
    controller.addMoneyIn,
  );

  return router;
}

module.exports = { createMoneyAccountRouter };
