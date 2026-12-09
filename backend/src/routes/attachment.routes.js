const express = require('express');
const controller = require('../controllers/attachment.controller');
const { authenticate, requireAccess } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { ATTACHMENT_CONTENT_TYPES } = require('../models/Attachment');
const { attachmentIdParams } = require('../validators/attachment.validators');

// The client resizes photos before upload, so real ones are far smaller.
const ATTACHMENT_MAX_BYTES = '2mb';

/** Photos of receipts and bank slips: /api/attachments. Same access as the records that use them. */
function createAttachmentRouter() {
  const router = express.Router();

  router.use(authenticate, requireAccess('accounts', 'supplierPayments', 'receivePurchaseOrders'));

  router.post(
    '/',
    express.raw({ type: ATTACHMENT_CONTENT_TYPES, limit: ATTACHMENT_MAX_BYTES }),
    controller.uploadAttachment,
  );
  router.get('/:attachmentId', validate({ params: attachmentIdParams }), controller.getAttachment);

  return router;
}

module.exports = { createAttachmentRouter };
