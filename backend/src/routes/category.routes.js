const { Router } = require('express');
const controller = require('../controllers/category.controller');
const { authenticate, requirePermission } = require('../middleware/authenticate');
const { validate } = require('../middleware/validate');
const {
  listCategoriesQuery,
  categoryIdParams,
  createCategoryBody,
  updateCategoryBody,
} = require('../validators/category.validators');

/** Product categories. Every signed-in role can list them; the catalog permission changes them. */
function createCategoryRouter() {
  const router = Router();

  router.use(authenticate);

  router.get('/', validate({ query: listCategoriesQuery }), controller.listCategories);
  router.post(
    '/',
    requirePermission('catalog'),
    validate({ body: createCategoryBody }),
    controller.createCategory,
  );
  router.patch(
    '/:categoryId',
    requirePermission('catalog'),
    validate({ params: categoryIdParams, body: updateCategoryBody }),
    controller.updateCategory,
  );

  return router;
}

module.exports = { createCategoryRouter };
