const mongoose = require('mongoose');

// Append-only action log entry
const actionSchema = new mongoose.Schema({
  user_id:   { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  username:  { type: String },
  action: {
    type: String,
    enum: ['created', 'edited', 'submitted', 'resubmitted', 'approved', 'rejected'],
  },
  remark:    { type: String, default: '' },
  timestamp: { type: Date, default: Date.now },
});

// All monetary values stored as INTEGER PAISE (₹1 = 100 paise).
// Never floats — avoids floating-point precision bugs.
// Display: paise / 100  |  Store: Math.round(rupees * 100)
const lineItemSchema = new mongoose.Schema(
  {
    sku:         { type: String, default: '' },
    description: { type: String, default: '' },
    quantity:    { type: Number, default: null }, // positive integer
    unit_price:  { type: Number, default: null }, // paise
    line_total:  { type: Number, default: null }, // paise
  },
  { _id: false }
);

const poSchema = new mongoose.Schema(
  {
    // DB-level unique constraint — enforces Check #5 (duplicate PO number).
    // Cannot be bypassed by application code.
    po_number:   { type: String, required: true, unique: true, trim: true },

    po_date:     { type: String, default: null }, // ISO: YYYY-MM-DD
    vendor_name: { type: String, default: null },

    line_items: [lineItemSchema],

    document_total:   { type: Number, default: null }, // paise — from PDF / form
    calculated_total: { type: Number, default: null }, // paise — computed server-side
    totals_match:     { type: Boolean, default: null },

    extraction_method: {
      type: String,
      enum: ['text_layer', 'manual', 'ocr', 'failed'],
      default: 'manual',
    },

    status: {
      type: String,
      enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED'],
      default: 'DRAFT',
    },

    creator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },

    // Original PDF stored in Cloudinary (resource_type: 'raw')
    pdf_url:        { type: String, default: null },
    pdf_public_id:  { type: String, default: null },

    rejection_reason: { type: String, default: null },

    // Append-only — no edit/delete via API or UI
    action_history: [actionSchema],
  },
  { timestamps: true }
);

module.exports = mongoose.models.PO || mongoose.model('PO', poSchema);
