const { z } = require('zod');
const { objectId } = require('./common.validators');

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(60, 'Name must be at most 60 characters');

const listCategoriesQuery = z
  .object({ status: z.enum(['active', 'inactive', 'all']).default('active') })
  .strict();

const categoryIdParams = z.object({ categoryId: objectId('category id') });

const createCategoryBody = z.object({ name }).strict();

const updateCategoryBody = z
  .object({
    name: name.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.isActive !== undefined, {
    message: 'Provide a name or isActive',
  });

module.exports = { listCategoriesQuery, categoryIdParams, createCategoryBody, updateCategoryBody };
