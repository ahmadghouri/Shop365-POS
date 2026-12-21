const { z } = require('zod');
const { objectId } = require('./common.validators');

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(1, 'Name is required')
  .max(60, 'Name must be at most 60 characters');

// Empty means the default department.
const department = z.string().trim().max(40, 'Department must be at most 40 characters');

const listCategoriesQuery = z
  .object({ status: z.enum(['active', 'inactive', 'all']).default('active') })
  .strict();

const categoryIdParams = z.object({ categoryId: objectId('category id') });

const createCategoryBody = z.object({ name, department: department.optional() }).strict();

const updateCategoryBody = z
  .object({
    name: name.optional(),
    department: department.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide a name, department or isActive',
  });

module.exports = { listCategoriesQuery, categoryIdParams, createCategoryBody, updateCategoryBody };
