const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Types } = require('mongoose');
const { config } = require('../config/env');
const { badRequest, notFound } = require('../lib/errors');
const { detectImageType } = require('../lib/image');
const {
  Attachment,
  MAX_ATTACHMENTS_PER_RECORD,
  toPublicAttachment,
} = require('../models/Attachment');

const UNLINKED_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const EXPIRED_BATCH_SIZE = 100;
const FILE_EXTENSIONS = Object.freeze({
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/png': 'png',
  'image/jpeg': 'jpg',
});

const filePath = (fileName) => path.join(config.uploadsDir, fileName);

const attachmentNotFound = () => notFound('ATTACHMENT_NOT_FOUND', 'Photo not found');
const attachmentInvalid = () =>
  badRequest('ATTACHMENT_INVALID', 'A photo is missing or already used. Please add it again.');

/** Deletes uploads that no record took within a day, document first so a link cannot race it. */
async function removeExpiredUploads() {
  const cutoff = new Date(Date.now() - UNLINKED_MAX_AGE_MS);
  const expired = await Attachment.find({ owner: null, createdAt: { $lt: cutoff } }, '_id')
    .limit(EXPIRED_BATCH_SIZE)
    .lean();
  for (const { _id } of expired) {
    const removed = await Attachment.findOneAndDelete({ _id, owner: null });
    if (removed) {
      await fs.rm(filePath(removed.fileName), { force: true });
    }
  }
}

/** Saves an uploaded photo to disk. The type comes from the bytes, never from the header. */
async function createAttachment({ userId, data }) {
  const contentType = detectImageType(data);
  if (!contentType) {
    throw badRequest('UNSUPPORTED_IMAGE', 'Upload a WebP, AVIF, PNG, or JPEG image');
  }

  await removeExpiredUploads();

  const fileName = `${crypto.randomUUID()}.${FILE_EXTENSIONS[contentType]}`;
  await fs.mkdir(config.uploadsDir, { recursive: true });
  await fs.writeFile(filePath(fileName), data, { flag: 'wx' });
  try {
    const attachment = await Attachment.create({
      fileName,
      contentType,
      size: data.length,
      uploadedBy: userId,
    });
    return toPublicAttachment(attachment);
  } catch (error) {
    await fs.rm(filePath(fileName), { force: true });
    throw error;
  }
}

/** `{ directory, fileName, contentType }` of a stored photo. 404 when it or its file is missing. */
async function getAttachmentFile(attachmentId) {
  const attachment = await Attachment.findById(attachmentId, 'fileName contentType').lean();
  if (!attachment) {
    throw attachmentNotFound();
  }
  try {
    await fs.access(filePath(attachment.fileName));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw attachmentNotFound();
    }
    throw error;
  }
  return {
    directory: config.uploadsDir,
    fileName: attachment.fileName,
    contentType: attachment.contentType,
  };
}

/**
 * Gives photos to a record inside the record's transaction (`session` is required, so a failed
 * check rolls everything back). Each id must be an unlinked upload of `userId`.
 * Returns the ObjectIds to store as the record's `attachments`.
 */
async function linkAttachments({ attachmentIds = [], userId, owner }, session) {
  const ids = [...new Set(attachmentIds.map(String))];
  if (ids.length === 0) {
    return [];
  }

  if (ids.length > MAX_ATTACHMENTS_PER_RECORD || !ids.every((id) => Types.ObjectId.isValid(id))) {
    throw attachmentInvalid();
  }

  const { modifiedCount } = await Attachment.updateMany(
    { _id: { $in: ids }, uploadedBy: userId, owner: null },
    { $set: { owner } },
    { session, runValidators: true },
  );
  if (modifiedCount !== ids.length) {
    throw attachmentInvalid();
  }
  return ids.map((id) => new Types.ObjectId(id));
}

module.exports = {
  createAttachment,
  getAttachmentFile,
  linkAttachments,
};
