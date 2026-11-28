const pdfParse = require('pdf-parse');
const { parseCurrencyToPaise, normalizeDateToISO } = require('./poChecks');

/**
 * Determine whether extracted PDF text is readable English/currency text
 * or a garbled/empty text layer (like sample_4_garbled.pdf or a scanned PDF).
 *
 * Strategy:
 * - Strip whitespace. If fewer than 30 non-whitespace chars -> unreadable (likely scan).
 * - Count printable ASCII characters (0x20-0x7E) plus ₹ (\u20B9).
 * - Also check that at least some common PO/English words appear (e.g. PO, Total, Date, Vendor, Qty)
 *   so random ASCII punctuation doesn't fool the detector.
 */
function isReadableText(text) {
  if (!text) return false;
  const nonWs = text.replace(/\s+/g, '');
  if (nonWs.length < 30) return false;

  let asciiOrRupee = 0;
  for (let i = 0; i < nonWs.length; i++) {
    const code = nonWs.charCodeAt(i);
    if ((code >= 33 && code <= 126) || code === 0x20b9) {
      asciiOrRupee++;
    }
  }

  const ratio = asciiOrRupee / nonWs.length;
  if (ratio < 0.75) return false;

  // Must contain recognizable alphabetic words (at least 3 letters in a row multiple times)
  const words = text.match(/[A-Za-z]{3,}/g) || [];
  if (words.length < 5) return false;

  return true;
}

/**
 * Extract header fields from digital PDF text:
 * - po_number ("PO Number :", "Order No.", "P.O. # :")
 * - po_date ("PO Date :", "Order Date :")
 * - vendor_name ("Vendor :")
 * - document_total ("PO TOTAL :", "Grand Total :")
 */
function extractHeader(text) {
  const poMatch = text.match(
    /(?:P\.?\s*O\.?\s*(?:Number|No\.?|#)|Order\s*No\.?)\s*:?\s*([A-Z0-9][A-Z0-9\-/]*?)(?=\s*(?:P\.?\s*O\.?\s*Date|Order\s*Date|Date\s*:|\r|\n|$))/i
  );
  const po_number = poMatch ? poMatch[1].trim() : '';

  const dateMatch = text.match(/(?:P\.?\s*O\.?\s*Date|Order\s*Date|Date)\s*:?\s*([0-9]{1,2}[-/.][0-9]{1,2}[-/.][0-9]{4}|[0-9]{1,2}\s+[A-Za-z]{3,9}\s+[0-9]{4})/i);
  const po_date = dateMatch ? normalizeDateToISO(dateMatch[1]) : '';

  const vendorMatch = text.match(/Vendor\s*:?\s*([^\r\n]+)/i);
  const vendor_name = vendorMatch ? vendorMatch[1].trim() : '';

  const totalMatch = text.match(/(?:PO\s*TOTAL|GRAND\s*TOTAL|Total\s*Amount)\s*:?\s*((?:₹|INR|Rs\.?)?\s*[0-9,]+(?:\.[0-9]{1,2})?)/i);
  const document_total = totalMatch ? parseCurrencyToPaise(totalMatch[1]) : null;

  return { po_number, po_date, vendor_name, document_total };
}

/**
 * Extract line items from pdf-parse text output.
 * Handles concatenated table rows (pdf-parse default when columns share y-coordinate),
 * spaced rows, wrapped description lines, and multi-line cell output.
 */
function extractLineItems(text) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Find the table region between header (SKU...) and footer (PO TOTAL / Terms)
  let startIdx = 0;
  let endIdx = lines.length;

  for (let i = 0; i < lines.length; i++) {
    if (/^SKU/i.test(lines[i]) && /Description|Qty|Amount|Unit\s*Price/i.test(lines[i])) {
      startIdx = i + 1;
      break;
    }
    if (/^(SKU|Amount|Unit\s*Price)$/i.test(lines[i])) {
      startIdx = i + 1;
    }
  }

  for (let i = startIdx; i < lines.length; i++) {
    if (/^(PO\s*TOTAL|GRAND\s*TOTAL|Terms:|Authorised\s*Signatory)/i.test(lines[i])) {
      endIdx = i;
      break;
    }
  }

  const tableLines = lines.slice(startIdx, endIdx);
  const items = [];

  const isCurrency = (s) => /^(?:₹|INR|Rs\.?)?\s*[0-9,]+\.[0-9]{2}$/i.test(s);
  const isQty = (s) => /^[0-9]+$/.test(s) && parseInt(s, 10) > 0;
  const isSku = (s) => /^[A-Z]{2,6}-[0-9]{2,6}$/i.test(s);

  const rowRegex =
    /^([A-Z]{2,6}-[0-9]{2,6})\s*(.+?\D)\s*([0-9]+)\s*((?:₹|INR|Rs\.?)\s*[0-9,]+\.[0-9]{2})\s*((?:₹|INR|Rs\.?)\s*[0-9,]+\.[0-9]{2})$/i;

  let i = 0;
  while (i < tableLines.length) {
    const line = tableLines[i];

    // Case A: Single-line row (concatenated or space-separated)
    const singleRow = line.match(rowRegex);
    if (singleRow) {
      items.push({
        sku: singleRow[1].trim(),
        description: singleRow[2].trim(),
        quantity: parseInt(singleRow[3], 10),
        unit_price: parseCurrencyToPaise(singleRow[4]),
        line_total: parseCurrencyToPaise(singleRow[5]),
      });
      i++;
      continue;
    }

    // Case B: Multi-line cells (each cell on its own line)
    if (isSku(line)) {
      const sku = line;
      const descParts = [];
      let qty = null;
      let unitPrice = null;
      let lineTotal = null;
      i++;

      while (i < tableLines.length && !isSku(tableLines[i]) && !rowRegex.test(tableLines[i])) {
        const cur = tableLines[i];
        if (qty === null && isQty(cur)) {
          qty = parseInt(cur, 10);
        } else if (unitPrice === null && isCurrency(cur)) {
          unitPrice = parseCurrencyToPaise(cur);
        } else if (lineTotal === null && isCurrency(cur)) {
          lineTotal = parseCurrencyToPaise(cur);
        } else {
          descParts.push(cur);
        }
        i++;
      }

      if (qty !== null || unitPrice !== null || lineTotal !== null) {
        items.push({
          sku,
          description: descParts.join(' ').trim(),
          quantity: qty,
          unit_price: unitPrice,
          line_total: lineTotal,
        });
      }
      continue;
    }

    // Wrapped description continuation line (e.g. "and Walnut Shell 250g")
    if (items.length > 0 && !isCurrency(line) && !isQty(line)) {
      items[items.length - 1].description = `${items[items.length - 1].description} ${line}`.trim();
    }

    i++;
  }

  return items;
}

/**
 * Main entry: parse a PDF buffer and return structured PO fields + extraction_method.
 */
async function parsePDF(buffer) {
  try {
    const data = await pdfParse(buffer);
    const text = data.text || '';

    if (!isReadableText(text)) {
      return {
        readable: false,
        extraction_method: 'failed',
        po_number: '',
        po_date: '',
        vendor_name: '',
        line_items: [],
        document_total: null,
      };
    }

    const header = extractHeader(text);
    const line_items = extractLineItems(text);

    return {
      readable: true,
      extraction_method: 'text_layer',
      ...header,
      line_items,
    };
  } catch (err) {
    console.error(`[${new Date().toISOString()}] PDF parse error: ${err.message}`);
    return {
      readable: false,
      extraction_method: 'failed',
      po_number: '',
      po_date: '',
      vendor_name: '',
      line_items: [],
      document_total: null,
    };
  }
}

module.exports = {
  isReadableText,
  extractHeader,
  extractLineItems,
  parsePDF,
};
