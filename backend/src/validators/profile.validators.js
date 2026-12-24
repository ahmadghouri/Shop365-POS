const { z } = require('zod');
const { objectId } = require('./common.validators');
const { name, email, newPassword } = require('./auth.validators');
const { CUSTOM_SHORTCUT_IDS, SHORTCUT_KEY_PATTERN } = require('../models/User');

const currentPassword = z
  .string({ error: 'Current password is required' })
  .min(1, 'Current password is required')
  .max(256);

const updateProfileBody = z.object({ name }).strict();

const changeEmailBody = z.object({ email, currentPassword }).strict();

const changePasswordBody = z
  .object({ currentPassword, newPassword })
  .strict()
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ['newPassword'],
    message: 'New password must be different from the current password',
  });

/** The user's own shortcut keys. Two shortcuts may not share a key. */
const updateShortcutsBody = z
  .object({
    shortcuts: z.partialRecord(
      z.enum(CUSTOM_SHORTCUT_IDS, { error: 'Unknown shortcut' }),
      z
        .string({ error: 'Keys must be text' })
        .regex(SHORTCUT_KEY_PATTERN, 'These keys cannot be used for a shortcut'),
      {
        // Zod reports an unknown id on the record itself.
        error: (issue) =>
          issue.code === 'invalid_type' ? 'Shortcuts must be an object' : 'Unknown shortcut',
      },
    ),
  })
  .strict()
  .superRefine(({ shortcuts }, ctx) => {
    const seen = new Set();
    for (const [id, keys] of Object.entries(shortcuts)) {
      if (seen.has(keys)) {
        ctx.addIssue({
          code: 'custom',
          message: `${keys} is already used by another shortcut`,
          path: ['shortcuts', id],
        });
      }
      seen.add(keys);
    }
  });

const avatarParams = z.object({ userId: objectId('user id') });

module.exports = {
  updateProfileBody,
  updateShortcutsBody,
  changeEmailBody,
  changePasswordBody,
  avatarParams,
};
