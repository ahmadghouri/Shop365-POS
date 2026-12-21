const { Schema, model } = require('mongoose');

// Names sort and stay unique regardless of letter case ("Daal" equals "daal").
const CASE_INSENSITIVE = Object.freeze({ locale: 'en', strength: 2 });

// The X-Report line of a category without a department of its own.
const DEFAULT_DEPARTMENT = 'Grocery';

/** Product category. Deactivated instead of deleted, because products reference it. */
const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    // The X-Report adds up sales per department.
    department: { type: String, trim: true, maxlength: 40, default: DEFAULT_DEPARTMENT },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collation: CASE_INSENSITIVE },
);

categorySchema.index({ name: 1 }, { unique: true, collation: CASE_INSENSITIVE });

function toPublicCategory(category) {
  return {
    id: String(category._id),
    name: category.name,
    // Categories saved before departments existed have none.
    department: category.department || DEFAULT_DEPARTMENT,
    isActive: category.isActive,
    createdAt: category.createdAt,
  };
}

const Category = model('Category', categorySchema);

module.exports = { Category, CASE_INSENSITIVE, DEFAULT_DEPARTMENT, toPublicCategory };
