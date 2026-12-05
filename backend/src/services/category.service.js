const { conflict, notFound, isDuplicateKeyError } = require('../lib/errors');
const { Category, toPublicCategory } = require('../models/Category');
const { MANAGEMENT_ROLES } = require('../models/User');

const MAX_CATEGORIES = 500;

/** Categories sorted by name. Only management can see inactive ones. */
async function listCategories({ status, role }) {
  const visibleStatus = MANAGEMENT_ROLES.includes(role) ? status : 'active';
  const filter = visibleStatus === 'all' ? {} : { isActive: visibleStatus === 'active' };

  const categories = await Category.find(filter).sort({ name: 1 }).limit(MAX_CATEGORIES).lean();
  return categories.map(toPublicCategory);
}

/** Saves a new or changed category. The same name in any letter case is a conflict. */
async function saveCategory(category) {
  try {
    await category.save();
  } catch (error) {
    if (isDuplicateKeyError(error, 'name')) {
      throw conflict('CATEGORY_NAME_TAKEN', 'A category with this name already exists');
    }
    throw error;
  }
  return toPublicCategory(category);
}

function createCategory({ name }) {
  return saveCategory(new Category({ name }));
}

/** Renames or (de)activates a category. Products of an inactive category leave the till catalog. */
async function updateCategory(categoryId, { name, isActive }) {
  const category = await Category.findById(categoryId);
  if (!category) {
    throw notFound('CATEGORY_NOT_FOUND', 'Category not found');
  }
  if (name !== undefined) {
    category.name = name;
  }
  if (isActive !== undefined) {
    category.isActive = isActive;
  }
  return saveCategory(category);
}

module.exports = { listCategories, createCategory, updateCategory };
