const attachmentService = require('../services/attachment.service');

async function uploadAttachment(req, res) {
  // express.raw() leaves req.body unset for other content types.
  const data = Buffer.isBuffer(req.body) ? req.body : null;
  const attachment = await attachmentService.createAttachment({ userId: req.auth.userId, data });
  res.status(201).json({ data: { attachment } });
}

async function getAttachment(req, res, next) {
  const file = await attachmentService.getAttachmentFile(req.validated.params.attachmentId);

  res.set({
    'Content-Type': file.contentType,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  // `root` limits the dotfile and path checks to the file name.
  res.sendFile(file.fileName, { root: file.directory }, (error) => {
    // After the headers went out (the client left mid-download) there is nothing to answer.
    if (error && !res.headersSent) {
      next(error);
    }
  });
}

module.exports = { uploadAttachment, getAttachment };
