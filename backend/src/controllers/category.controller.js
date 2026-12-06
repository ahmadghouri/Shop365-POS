const categoryService = require('../services/category.service');

async function listCategories(req, res) {
  const categories = await categoryService.listCategories({
    status: req.validated.query.status,
    role: req.auth.role,
  });
  res.json({ data: { categories } });
}

async function createCategory(req, res) {
  const category = await categoryService.createCategory({
    ...req.validated.body,
    userId: req.auth.userId,
  });
  res.status(201).json({ data: { category } });
}

async function updateCategory(req, res) {
  const category = await categoryService.updateCategory(
    req.validated.params.categoryId,
    { ...req.validated.body, userId: req.auth.userId },
  );
  res.json({ data: { category } });
}

module.exports = { listCategories, createCategory, updateCategory };
