/**
 * Server-side validation & math checks for Purchase Orders.
 * Every check runs on the server before submit, regardless of what the browser sent.
 */

/**
 * Parse currency strings like:
 *   "₹1,24,500.00", "Rs. 124500", "INR 1,24,500", "124,500", "120.50"
 * into integer paise (₹1 = 100 paise). Returns null if unparseable.
 */
function parseCurrencyToPaise(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return null;
    return Math.round(val * 100);
  }
  const cleaned = String(val)
    .replace(/₹/g, '')
    .replace(/\bINR\b/gi, '')
    .replace(/\bRs\.?/gi, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .trim();

  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = parseFloat(cleaned);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

/**
 * Normalize dates from DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY, DD Mon YYYY, or YYYY-MM-DD
 * into ISO YYYY-MM-DD. Assumes day-month-year for ambiguous formats.
 */
function normalizeDateToISO(raw) {
  if (!raw) return null;
  const s = String(raw).trim();

  // Already ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  // DD Mon YYYY (e.g., 15 Nov 2026)
  const months = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', sept: '09', oct: '10', nov: '11', dec: '12',
  };
  const dMonY = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (dMonY) {
    const dd = dMonY[1].padStart(2, '0');
    const mKey = dMonY[2].toLowerCase().slice(0, 4);
    const mm = months[mKey] || months[dMonY[2].toLowerCase().slice(0, 3)];
    if (mm) return `${dMonY[3]}-${mm}-${dd}`;
  }

  return null;
}

/**
 * Run all 5 PO checks (Checks 1-4 here; Check 5 is DB unique constraint + pre-check).
 * Returns { valid, errors: { fieldKey: message }, notes: [], calculatedTotal, totalsMatch }
 */
function validatePO(poData) {
  const errors = {};
  const notes = [];

  // Check 1: Required fields
  if (!poData.po_number || !String(poData.po_number).trim()) {
    errors.po_number = 'PO Number is required.';
  }
  if (!poData.po_date || !String(poData.po_date).trim()) {
    errors.po_date = 'PO Date is required.';
  }
  if (!poData.vendor_name || !String(poData.vendor_name).trim()) {
    errors.vendor_name = 'Vendor Name is required.';
  }
  if (poData.document_total === null || poData.document_total === undefined || Number.isNaN(poData.document_total)) {
    errors.document_total = 'PO Total is required and must be a valid amount.';
  } else if (poData.document_total <= 0) {
    errors.document_total = 'PO Total must be positive.';
  }

  const items = Array.isArray(poData.line_items) ? poData.line_items : [];
  let calculatedTotal = 0;
  let allLinesValid = true;

  if (items.length === 0) {
    // Check 4 rule: If a PO has no line items, show "Line items not checked" instead of passing silently.
    notes.push('Line items not checked (no line items present).');
    return {
      valid: Object.keys(errors).length === 0,
      errors,
      notes,
      calculatedTotal: null,
      totalsMatch: null,
    };
  }

  items.forEach((item, idx) => {
    const qty = item.quantity;
    const unitPrice = item.unit_price;
    const lineTotal = item.line_total;

    // Check 2: Valid positive numbers
    if (qty === null || qty === undefined || !Number.isFinite(qty) || qty <= 0) {
      errors[`line_items[${idx}][quantity]`] = `Row ${idx + 1}: Quantity must be a positive number.`;
      allLinesValid = false;
    }
    if (unitPrice === null || unitPrice === undefined || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      errors[`line_items[${idx}][unit_price]`] = `Row ${idx + 1}: Unit price must be positive.`;
      allLinesValid = false;
    }
    if (lineTotal === null || lineTotal === undefined || !Number.isFinite(lineTotal) || lineTotal <= 0) {
      errors[`line_items[${idx}][line_total]`] = `Row ${idx + 1}: Line total must be positive.`;
      allLinesValid = false;
    }

    // Check 3: Line maths: quantity * unit_price = line_total, within ₹1 (100 paise)
    if (
      Number.isFinite(qty) && qty > 0 &&
      Number.isFinite(unitPrice) && unitPrice > 0 &&
      Number.isFinite(lineTotal) && lineTotal > 0
    ) {
      const expectedLine = Math.round(qty * unitPrice);
      if (Math.abs(expectedLine - lineTotal) > 100) {
        errors[`line_items[${idx}][line_total]`] =
          `Row ${idx + 1}: Qty (${qty}) × Unit Price (₹${(unitPrice / 100).toFixed(2)}) = ₹${(expectedLine / 100).toFixed(2)}, but Line Total is ₹${(lineTotal / 100).toFixed(2)}.`;
      }
      calculatedTotal += lineTotal;
    }
  });

  // Check 4: PO maths: sum of line totals = PO total, within ₹1 (100 paise)
  let totalsMatch = null;
  if (allLinesValid && poData.document_total !== null && poData.document_total !== undefined) {
    totalsMatch = Math.abs(calculatedTotal - poData.document_total) <= 100;
    if (!totalsMatch) {
      errors.document_total =
        `PO Total mismatch: sum of line items is ₹${(calculatedTotal / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}, but PO Total is ₹${(poData.document_total / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}.`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    notes,
    calculatedTotal,
    totalsMatch,
  };
}

module.exports = {
  parseCurrencyToPaise,
  normalizeDateToISO,
  validatePO,
};
