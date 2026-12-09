const { z } = require('zod');
const { objectId } = require('./common.validators');
const { MAX_ATTACHMENTS_PER_RECORD } = require('../models/Attachment');

const attachmentIdParams = z.object({ attachmentId: objectId('photo id') });

/** `attachmentIds` field for records that take photos (supplier payments, expenses, money in). */
const attachmentIds = z
  .array(objectId('photo id'))
  .max(MAX_ATTACHMENTS_PER_RECORD, `Add up to ${MAX_ATTACHMENTS_PER_RECORD} photos`)
  .default([]);

module.exports = { attachmentIdParams, attachmentIds };
