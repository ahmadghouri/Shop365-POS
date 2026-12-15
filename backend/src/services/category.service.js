const { recordAudit, diffChanges } = require('../lib/audit');
const { conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { Category, toPublicCategory } = require('../models/Category');
const { hasAccess } = require('../models/User');

const MAX_CATEGORIES = 500;

/** Categories sorted by name. Only management and a cashier given catalog see inactive ones. */
async function listCategories({ status, actor }) {
  const visibleStatus = (await hasAccess(actor, ['catalog'])) ? status : 'active';
  const filter = visibleStatus === 'all' ? {} : { isActive: visibleStatus === 'active' };

  const categories = await Category.find(filter).sort({ name: 1 }).limit(MAX_CATEGORIES).lean();
  return categories.map(toPublicCategory);
}

/** Saves a new or changed category and audits it. The same name in any letter case is a conflict. */
async function saveCategory(category, audit) {
  try {
    await category.save();
  } catch (error) {
    if (isDuplicateKeyError(error, 'name')) {
      throw conflict('CATEGORY_NAME_TAKEN', 'A category with this name already exists');
    }
    throw error;
  }
  await recordAudit({
    ...audit,
    entityType: 'category',
    entityId: category._id,
    entityLabel: category.name,
  });
  return toPublicCategory(category);
}

function createCategory({ userId, name }) {
  return saveCategory(new Category({ name }), { actorId: userId, action: 'category.create' });
}

/** Renames or (de)activates a category. Products of an inactive category leave the till catalog. */
async function updateCategory(categoryId, { userId, name, isActive }) {
  const category = await Category.findById(categoryId);
  if (!category) {
    throw notFound('CATEGORY_NOT_FOUND', 'Category not found');
  }
  const before = { name: category.name, isActive: category.isActive };
  if (name !== undefined) {
    category.name = name;
  }
  if (isActive !== undefined) {
    category.isActive = isActive;
  }
  return saveCategory(category, {
    actorId: userId,
    action: 'category.update',
    changes: diffChanges(before, category, ['name', 'isActive']),
  });
}

module.exports = { listCategories, createCategory, updateCategory };
