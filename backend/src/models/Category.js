const { Schema, model } = require('mongoose');

// Names sort and stay unique regardless of letter case ("Daal" equals "daal").
const CASE_INSENSITIVE = Object.freeze({ locale: 'en', strength: 2 });

/** Product category. Deactivated instead of deleted, because products reference it. */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collation: CASE_INSENSITIVE },
);

categorySchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });

function toPublicCategory(category) {
  return {
    id: String(category._id),
    name: category.name,
    isActive: category.isActive,
    createdAt: category.createdAt,
  };
}

const Category = model('Category', categorySchema);

module.exports = { Category, CASE_INSENSITIVE, toPublicCategory };
