const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { parsePDF } = require('../utils/pdfParser');
const { validatePO, parseCurrencyToPaise, normalizeDateToISO } = require('../utils/poChecks');

async function runTests() {
  console.log('--- Testing currency & date helpers ---');
  assert.strictEqual(parseCurrencyToPaise('₹1,24,500.00'), 12450000);
  assert.strictEqual(parseCurrencyToPaise('Rs. 124500'), 12450000);
  assert.strictEqual(parseCurrencyToPaise('INR 1,24,500'), 12450000);
  assert.strictEqual(parseCurrencyToPaise('124,500'), 12450000);

  assert.strictEqual(normalizeDateToISO('15-11-2026'), '2026-11-15');
  assert.strictEqual(normalizeDateToISO('15/11/2026'), '2026-11-15');
  assert.strictEqual(normalizeDateToISO('15.11.2026'), '2026-11-15');
  assert.strictEqual(normalizeDateToISO('15 Nov 2026'), '2026-11-15');
  console.log('Helpers OK');

  const sampleDir = path.join('C:', 'Users', 'apoor', 'Downloads', 'FDE_Assignment');
  if (!fs.existsSync(sampleDir)) {
    console.log('Sample dir not found, skipping PDF tests.');
    return;
  }

  console.log('\n--- Testing sample_1_digital.pdf ---');
  const s1 = await parsePDF(fs.readFileSync(path.join(sampleDir, 'sample_1_digital.pdf')));
  console.log('s1:', JSON.stringify(s1, null, 2));
  assert.strictEqual(s1.readable, true);
  assert.strictEqual(s1.po_number, 'PO-2026-001');
  assert.strictEqual(s1.po_date, '2026-11-15');
  assert.strictEqual(s1.vendor_name, 'ABC Industries');
  assert.strictEqual(s1.line_items.length, 5);
  const c1 = validatePO(s1);
  console.log('s1 checks valid:', c1.valid, c1.errors);
  assert.strictEqual(c1.valid, true);

  console.log('\n--- Testing sample_2_mismatch.pdf ---');
  const s2 = await parsePDF(fs.readFileSync(path.join(sampleDir, 'sample_2_mismatch.pdf')));
  console.log('s2:', JSON.stringify(s2, null, 2));
  assert.strictEqual(s2.readable, true);
  assert.strictEqual(s2.po_number, 'PO-2026-003');
  const c2 = validatePO(s2);
  console.log('s2 checks valid:', c2.valid, c2.errors);
  assert.strictEqual(c2.valid, false);
  assert.ok(c2.errors.document_total, 'Expected document_total mismatch error');

  console.log('\n--- Testing sample_3_resent.pdf ---');
  const s3 = await parsePDF(fs.readFileSync(path.join(sampleDir, 'sample_3_resent.pdf')));
  assert.strictEqual(s3.readable, true);
  assert.strictEqual(s3.po_number, 'PO-2026-001');
  console.log('s3 PO number:', s3.po_number, '(matches s1 for duplicate check)');

  console.log('\n--- Testing sample_4_garbled.pdf ---');
  const s4 = await parsePDF(fs.readFileSync(path.join(sampleDir, 'sample_4_garbled.pdf')));
  console.log('s4 readable:', s4.readable, 'method:', s4.extraction_method);
  assert.strictEqual(s4.readable, false);
  assert.strictEqual(s4.extraction_method, 'failed');

  console.log('\nALL PDF & CHECK TESTS PASSED!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
