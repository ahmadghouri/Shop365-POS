const { Router } = require('express');
const controller = require('../controllers/category.controller');
const { authenticate, requireRole, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const { MANAGEMENT_ROLES } = require('../models/User');
const {
  listCategoriesQuery,
  categoryIdParams,
  createCategoryBody,
  updateCategoryBody,
} = require('../validators/category.validators');

/** Product categories. Every signed-in role can list them; management changes them. */
function createCategoryRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/', validate({ query: listCategoriesQuery }), controller.listCategories);
  router.post(
    '/',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('catalog'),
    validate({ body: createCategoryBody }),
    controller.createCategory,
  );
  router.patch(
    '/:categoryId',
    requireRole(...MANAGEMENT_ROLES),
    requirePermission('catalog'),
    validate({ params: categoryIdParams, body: updateCategoryBody }),
    controller.updateCategory,
  );

  return router;
}

module.exports = { createCategoryRouter };
