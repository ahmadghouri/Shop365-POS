const crypto = require('node:crypto');
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const pinoHttp = require('pino-http');
const { config } = require('./config/env');
const { logger } = require('./lib/logger');
const { isTrustedOrigin } = require('./lib/origins');
const { createRateLimiters } = require('./middleware/rateLimiters');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { createAdminRouter } = require('./routes/admin.routes');
const { createAuditLogRouter } = require('./routes/audit-log.routes');
const { createAuthRouter } = require('./routes/auth.routes');
const { createProfileRouter, createAvatarRouter } = require('./routes/profile.routes');
const { createSettingsRouter } = require('./routes/settings.routes');
const { createSaleRouter } = require('./routes/sale.routes');
const { createCustomerRouter } = require('./routes/customer.routes');
const { createCashCountRouter } = require('./routes/cash-count.routes');
const { createVoidItemRouter } = require('./routes/void-item.routes');
const { createWriteOffRouter } = require('./routes/write-off.routes');
const { createReportRouter } = require('./routes/report.routes');
const { createSupplierRouter } = require('./routes/supplier.routes');
const { createSupplierPaymentRouter } = require('./routes/supplier-payment.routes');
const { createPurchaseOrderRouter } = require('./routes/purchase-order.routes');
const { createInventoryRouter } = require('./routes/inventory.routes');
const { createCategoryRouter } = require('./routes/category.routes');
const { createProductRouter } = require('./routes/product.routes');
const { createAttachmentRouter } = require('./routes/attachment.routes');
const { createMoneyAccountRouter } = require('./routes/money-account.routes');
const { createExpenseRouter } = require('./routes/expense.routes');
const { createFinanceRouter } = require('./routes/finance.routes');
const { createOnlineStoreRouter } = require('./routes/online-store.routes');
const { createOnlineLinkRouter } = require('./routes/online-link.routes');
const { createOnlineOrderRouter } = require('./routes/online-order.routes');
const { healthRouter } = require('./routes/health.routes');

const REQUEST_ID_PATTERN = /^[\w-]{1,64}$/;

function requestId(req, res) {
  const incoming = req.headers['x-request-id'];
  const id = typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
    ? incoming
    : crypto.randomUUID();
  res.setHeader('X-Request-Id', id);
  return id;
}

/** "POST /api/auth/login 200", or "... aborted" when the client left before a response. */
function requestLogMessage(req, res) {
  const status = res.headersSent ? res.statusCode : 'aborted';
  return `${req.method} ${req.originalUrl} ${status}`;
}

/**
 * Builds the Express app without connecting to the database or listening,
 * so tests can use it with Supertest.
 */
function createApp({
  rateLimit = config.rateLimit,
  onlineStoreEnabled = config.onlineStore.enabled,
} = {}) {
  const app = express();
  const limiters = createRateLimiters(rateLimit);

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      genReqId: requestId,
      autoLogging: !config.isTest,
      // One line per API call, e.g. "POST /api/auth/login 200".
      customSuccessMessage: requestLogMessage,
      customErrorMessage: requestLogMessage,
      customLogLevel: (req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400 || !res.headersSent) return 'warn';
        return 'info';
      },
      // Runs when the response finishes, so `req.auth` is set for signed-in calls.
      customProps: (req) => (req.auth ? { userId: req.auth.userId } : {}),
      // Keep log entries small: no headers, no bodies (they can hold passwords).
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url, ip: req.remoteAddress }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(helmet());
  // The till catalog is megabytes of JSON; gzip makes it about ten times smaller on the wire.
  app.use(compression());
  app.use(
    cors({
      origin: (origin, callback) => callback(null, !origin || isTrustedOrigin(origin)),
      credentials: true,
    }),
  );
  // A sale can carry up to 200 lines, more than the global 10kb allows.
  app.use('/api/sales', express.json({ limit: '100kb' }));
  // Purchase orders can carry up to 200 lines too.
  app.use('/api/purchase-orders', express.json({ limit: '100kb' }));
  // Transfers can carry up to 200 lines too.
  app.use('/api/inventory', express.json({ limit: '100kb' }));
  // Supplier returns can carry up to 100 lines.
  app.use('/api/suppliers', express.json({ limit: '100kb' }));
  // Voided items come in batches of up to 200.
  app.use('/api/void-items', express.json({ limit: '100kb' }));
  // A write-off can carry up to 100 items.
  app.use('/api/write-offs', express.json({ limit: '100kb' }));
  // A price change can carry up to 200 rows.
  app.use('/api/products/price-changes', express.json({ limit: '100kb' }));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.use('/api/health', healthRouter);
  app.use('/api', limiters.api);
  app.use('/api/auth', createAuthRouter({ limiters, isTrustedOrigin }));
  app.use('/api/admin', createAdminRouter());
  app.use('/api/audit-logs', createAuditLogRouter());
  app.use('/api/profile', createProfileRouter({ limiters }));
  app.use('/api/avatars', createAvatarRouter());
  app.use('/api/settings', createSettingsRouter());
  app.use('/api/sales', createSaleRouter());
  app.use('/api/customers', createCustomerRouter());
  app.use('/api/cash-counts', createCashCountRouter());
  app.use('/api/void-items', createVoidItemRouter());
  app.use('/api/write-offs', createWriteOffRouter());
  app.use('/api/reports', createReportRouter());
  app.use('/api/suppliers', createSupplierRouter());
  app.use('/api/supplier-payments', createSupplierPaymentRouter());
  app.use('/api/purchase-orders', createPurchaseOrderRouter());
  app.use('/api/inventory', createInventoryRouter());
  app.use('/api/categories', createCategoryRouter());
  app.use('/api/products', createProductRouter());
  app.use('/api/attachments', createAttachmentRouter());
  app.use('/api/money-accounts', createMoneyAccountRouter());
  app.use('/api/expenses', createExpenseRouter());
  app.use('/api/finance', createFinanceRouter());
  // Shop365 is switched on per install (ONLINE_STORE_ENABLED); off, these paths are 404.
  if (onlineStoreEnabled) {
    app.use('/api/online-store', createOnlineStoreRouter());
    app.use('/api/online-links', createOnlineLinkRouter());
    app.use('/api/online-orders', createOnlineOrderRouter());
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
