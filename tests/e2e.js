require('dotenv').config();
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const mongoose = require('mongoose');
const app = require('../app');
const PO = require('../models/PO');

function request(port, method, urlPath, { cookie, body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function login(port, username, password) {
  const form = `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
  const res = await request(port, 'POST', '/login', {
    body: form,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(form),
    },
  });
  assert.ok([302, 303].includes(res.status), `Expected 302/303 on login for ${username}, got ${res.status}`);
  const setCookie = res.headers['set-cookie'][0];
  return setCookie.split(';')[0];
}

function buildMultipart(fieldName, filename, fileBuffer) {
  const boundary = '----E2EBoundary' + Date.now();
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    boundary,
    buffer: Buffer.concat([header, fileBuffer, footer]),
  };
}

async function run() {
  const server = app.listen(0);
  const port = server.address().port;
  const createdIds = [];

  try {
    // 1. Health check
    const health = await request(port, 'GET', '/health');
    assert.strictEqual(health.status, 200);
    const hJson = JSON.parse(health.body);
    assert.strictEqual(hJson.status, 'OK');
    assert.strictEqual(hJson.db, 'connected');
    console.log('1. /health OK');

    // 2. Unauthenticated -> 401
    const unauth = await request(port, 'GET', '/pos', { headers: { Accept: 'application/json' } });
    assert.strictEqual(unauth.status, 401);
    console.log('2. Unauthenticated request -> 401 OK');

    // 3. Login all 4 users
    const c1Cookie = await login(port, 'creator1', 'Test@1234');
    const c2Cookie = await login(port, 'creator2', 'Test@1234');
    const a1Cookie = await login(port, 'approver1', 'Test@1234');
    const l1Cookie = await login(port, 'lead1', 'Test@1234');
    console.log('3. All 4 users logged in OK');

    // 4. creator1 uploads sample_1_digital.pdf
    const s1Buf = fs.readFileSync('C:/Users/apoor/Downloads/FDE_Assignment/sample_1_digital.pdf');
    const mp1 = buildMultipart('pdf', 'sample_1_digital.pdf', s1Buf);
    const up1 = await request(port, 'POST', '/pos/upload', {
      cookie: c1Cookie,
      body: mp1.buffer,
      headers: {
        'Content-Type': `multipart/form-data; boundary=${mp1.boundary}`,
        'Content-Length': mp1.buffer.length,
      },
    });
    assert.ok([302, 303].includes(up1.status));
    const po1Id = up1.headers.location.match(/\/pos\/([a-f0-9]+)/)[1];
    createdIds.push(po1Id);
    console.log('4. Upload sample_1 -> Cloudinary + MongoDB DRAFT OK:', po1Id);

    // 5. creator2 cannot view creator1's PO (403)
    const c2View = await request(port, 'GET', `/pos/${po1Id}`, {
      cookie: c2Cookie,
      headers: { Accept: 'application/json' },
    });
    assert.strictEqual(c2View.status, 403);
    console.log('5. creator2 blocked from creator1 PO -> 403 OK');

    // 6. creator1 cannot approve own PO (403)
    const c1Approve = await request(port, 'POST', `/pos/${po1Id}/approve`, {
      cookie: c1Cookie,
      headers: { Accept: 'application/json' },
    });
    assert.strictEqual(c1Approve.status, 403);
    console.log('6. creator1 blocked from approve -> 403 OK');

    // 7. creator1 submits PO-2026-001
    const po1Doc = await PO.findById(po1Id).lean();
    assert.strictEqual(po1Doc.po_number, 'PO-2026-001');
    assert.ok(po1Doc.pdf_url && po1Doc.pdf_url.startsWith('https://'));

    const formPairs = [
      `intent=submit`,
      `po_number=${encodeURIComponent(po1Doc.po_number)}`,
      `po_date=${encodeURIComponent(po1Doc.po_date)}`,
      `vendor_name=${encodeURIComponent(po1Doc.vendor_name)}`,
      `document_total=${encodeURIComponent((po1Doc.document_total / 100).toFixed(2))}`,
    ];
    po1Doc.line_items.forEach((it, i) => {
      formPairs.push(`line_items[${i}][sku]=${encodeURIComponent(it.sku)}`);
      formPairs.push(`line_items[${i}][description]=${encodeURIComponent(it.description)}`);
      formPairs.push(`line_items[${i}][quantity]=${it.quantity}`);
      formPairs.push(`line_items[${i}][unit_price]=${(it.unit_price / 100).toFixed(2)}`);
      formPairs.push(`line_items[${i}][line_total]=${(it.line_total / 100).toFixed(2)}`);
    });
    const submitBody = formPairs.join('&');
    const sub1 = await request(port, 'POST', `/pos/${po1Id}`, {
      cookie: c1Cookie,
      body: submitBody,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(submitBody),
      },
    });
    assert.ok([302, 303].includes(sub1.status));
    console.log('7. creator1 submitted PO -> SUBMITTED OK');

    // 8. approver1 rejects without reason -> 400
    const rejEmpty = await request(port, 'POST', `/pos/${po1Id}/reject`, {
      cookie: a1Cookie,
      body: 'reason=',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': 7,
        Accept: 'application/json',
      },
    });
    assert.strictEqual(rejEmpty.status, 400);
    console.log('8. Reject without reason -> 400 OK');

    // 9. approver1 rejects with reason -> REJECTED
    const rejBody = 'reason=Check+unit+rate';
    const rejOk = await request(port, 'POST', `/pos/${po1Id}/reject`, {
      cookie: a1Cookie,
      body: rejBody,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(rejBody),
        Accept: 'application/json',
      },
    });
    assert.strictEqual(rejOk.status, 200);
    console.log('9. Reject with reason -> REJECTED OK');

    // 10. creator1 resubmits -> SUBMITTED
    const resub1 = await request(port, 'POST', `/pos/${po1Id}`, {
      cookie: c1Cookie,
      body: submitBody,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(submitBody),
      },
    });
    assert.ok([302, 303].includes(resub1.status));
    console.log('10. creator1 resubmitted -> SUBMITTED OK');

    // 11. approver1 approves -> APPROVED
    const appOk = await request(port, 'POST', `/pos/${po1Id}/approve`, {
      cookie: a1Cookie,
      headers: { Accept: 'application/json' },
    });
    assert.strictEqual(appOk.status, 200);
    console.log('11. approver1 approved -> APPROVED OK');

    // 12. Second approve -> 409
    const appAgain = await request(port, 'POST', `/pos/${po1Id}/approve`, {
      cookie: a1Cookie,
      headers: { Accept: 'application/json' },
    });
    assert.strictEqual(appAgain.status, 409);
    console.log('12. Second approve blocked -> 409 OK');

    // 13. lead1 creates & submits a PO, then tries to self-approve -> 403
    const leadPO = await PO.create({
      po_number: `PO-LEAD-TEST-${Date.now()}`,
      po_date: '2026-11-28',
      vendor_name: 'Self Test Vendor',
      document_total: 10000,
      status: 'SUBMITTED',
      creator: (await mongoose.model('User').findOne({ username: 'lead1' }))._id,
      action_history: [{ username: 'lead1', action: 'submitted' }],
    });
    createdIds.push(leadPO._id.toString());
    const selfApp = await request(port, 'POST', `/pos/${leadPO._id}/approve`, {
      cookie: l1Cookie,
      headers: { Accept: 'application/json' },
    });
    assert.strictEqual(selfApp.status, 403);
    console.log('13. lead1 self-approval blocked -> 403 OK');

    console.log('\nALL E2E TESTS PASSED!');
  } finally {
    if (createdIds.length > 0) {
      await PO.deleteMany({ _id: { $in: createdIds } });
    }
    server.close();
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('E2E FAILED:', err);
  process.exit(1);
});
