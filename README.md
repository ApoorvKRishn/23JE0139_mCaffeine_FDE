# 23JE0139 — Apoorv Krishna | PEP Brands FDE Technical Assignment

Internal Purchase Order (PO) workflow tool replacing the email-and-spreadsheet process with role-based access control, server-enforced approvals, cloud PDF storage, and automated digital PDF extraction.

---

## Live URL & Test Logins

- **Live URL:** https://23je0139-mcaffeine-fde-apoorv-krish.vercel.app
- **Health Check:** https://23je0139-mcaffeine-fde-apoorv-krish.vercel.app/health

| Username | Password | Role(s) | Purpose |
|---|---|---|---|
| `creator1` | `Test@1234` | `creator` | Raises & submits POs |
| `creator2` | `Test@1234` | `creator` | Verifies creators cannot view/edit each other's POs |
| `approver1` | `Test@1234` | `approver` | Approves or rejects submitted POs |
| `lead1` | `Test@1234` | `creator`, `approver` | Verifies nobody can approve/reject their own PO |

---

## Part 1 — PDF Reading Coverage

- **Level 1 (Header, Total, Checks, Review Form):** Implemented. Extracts PO Number (`PO Number`, `Order No.`, `P.O. #`), PO Date (`DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`, `DD Mon YYYY`), Vendor Name, and PO Total. Runs all 5 server-side checks and highlights failed fields in an editable form.
- **Level 2 (Line Items):** Implemented. Extracts SKU, description (including wrapped second-line descriptions), quantity, unit price, and line total into an editable table with add/remove rows.
- **Sample PDFs Verified:**
  - `sample_1_digital.pdf` → Auto-extracted header + 5 line items, all checks pass.
  - `sample_2_mismatch.pdf` → Auto-extracted; Check #4 flags total mismatch (lines ₹1,24,500 vs printed ₹1,42,500).
  - `sample_3_resent.pdf` → Auto-extracted `PO-2026-001`; Check #5 flags duplicate PO number without exposing the original PO's owner or contents.
  - `sample_4_garbled.pdf` → Detected as unreadable garbled text layer; prompts user to enter details manually.

---

## How to Run Locally

```bash
git clone https://github.com/ApoorvKRishn/23JE0139_mCaffeine_FDE.git
cd 23JE0139_mCaffeine_FDE
npm install
cp .env.example .env
# Fill in MONGODB_URI, JWT_SECRET, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
npm run seed
npm run dev
```

Run automated parser & validation tests:
```bash
node tests/testParser.js
```

---

## Architecture & Request Journey

```mermaid
flowchart LR
    B["Browser (EJS + Bootstrap)"] -->|"HTTPS / Multipart PDF"| V["Vercel Serverless (api/index.js -> app.js)"]
    V -->|"Extract text layer"| P["pdf-parse + poChecks"]
    V -->|"Upload raw PDF buffer"| C["Cloudinary (Raw Storage)"]
    V -->|"Save PO + Action History"| M["MongoDB Atlas (Unique po_number)"]
    V -->|"Render review form / status"| B
```

### Request Journey: Uploading a PO PDF
1. **Browser:** Creator selects a PDF (max 5 MB) on `/pos/upload` and submits `multipart/form-data` to `POST /pos/upload`.
2. **Backend (Auth & Upload):** `requireAuth` verifies the httpOnly JWT cookie; `requireRole('creator')` ensures only creators can upload; `multer` (`memoryStorage`) buffers the PDF in RAM (since Vercel has no persistent disk).
3. **PDF Parsing & Validation:** `utils/pdfParser.js` extracts the text layer via `pdf-parse`, checks readability (`isReadableText`), parses header + line items, and `utils/poChecks.js` computes line/PO totals in integer paise.
4. **Object Storage:** `cloudinary.uploader.upload_stream` saves the original PDF buffer as a `raw` asset in Cloudinary and returns `secure_url`.
5. **Database:** `PO.create(...)` persists the `DRAFT` document, Cloudinary URL, extraction method, and initial `created` action history entry in MongoDB Atlas.
6. **Response:** Server redirects to `/pos/:id` where the creator reviews/fixes any highlighted check failures and submits.

---

## Readable vs. Unreadable PDF Detection (& OCR Plan)

In `utils/pdfParser.js` (`isReadableText`):
1. Strip whitespace; if fewer than 30 characters remain, mark as unreadable (scanned image PDF).
2. Measure the ratio of printable ASCII (`0x20–0x7E`) plus `₹` (`\u20B9`) to total non-whitespace characters. If `< 75%` (e.g., `sample_4_garbled.pdf` has high Latin-Extended/symbol noise), mark as `failed`.
3. Require at least 5 alphabetic words of 3+ letters so random punctuation does not pass.

**How I would add OCR:** Render each PDF page to a PNG image (e.g. via `pdf-to-img` / `pdfium`), pass the image to Tesseract (`tesseract.js`) or a cloud OCR API (Google Cloud Vision / Mistral OCR), and feed the resulting text into the exact same `extractHeader`, `extractLineItems`, and `validatePO` pipeline with `extraction_method: 'ocr'`.

---

## 401 / 403 / 404 Choices & Permission Checks

- **401 (Unauthorized):** Missing or invalid/expired JWT cookie (`middleware/auth.js` -> `requireAuth`). Browser requests redirect to `/login`; JSON requests receive `401`.
- **403 (Forbidden):**
  - Non-approver calling `/pos/:id/approve` or `/pos/:id/reject` (`middleware/auth.js` -> `requireRole('approver')`).
  - Creator attempting to view or edit another creator's PO (`routes/po.js` -> `GET /pos/:id`, `POST /pos/:id`). Chosen **403** over 404 for authenticated users so permission denials are explicit and auditable.
  - Any user attempting to approve or reject their own PO (`routes/po.js` -> `POST /pos/:id/approve`, `POST /pos/:id/reject`).
- **404 (Not Found):** Non-existent PO ID or invalid MongoDB ObjectId (`CastError` in `routes/po.js`), or unknown route (`app.js`).
- **409 (Conflict):** Approving/rejecting a PO not in `SUBMITTED` status (enforced atomically via `PO.findOneAndUpdate({ _id, status: 'SUBMITTED' }, ...)`), or editing a locked PO.
- **400 / 422:** Missing rejection reason (`400`), failed PO validation checks on submit (`422`).

---

## Key Decisions & Libraries

- **Express.js + EJS + Bootstrap 5:** Fast server-rendered UI with zero client-build complexity; works cleanly in a single Vercel deployment.
- **Integer Paise for Money:** All amounts are converted to integer paise (`₹120.00` → `12000`) via `parseCurrencyToPaise` to eliminate floating-point rounding bugs.
- **MongoDB Atlas Unique Index on `po_number`:** Guarantees duplicate PO numbers are rejected at the database level even under concurrent requests.
- **Atomic Approval:** `findOneAndUpdate` with `status: 'SUBMITTED'` ensures two simultaneous Approve clicks cannot both succeed.
- **Cloudinary (`resource_type: 'raw'`):** Stores original PDFs off-disk so they survive Vercel serverless restarts.

---

## Known Limitations & Next Steps

1. **Scanned/Garbled PDFs:** Currently flagged for manual entry; OCR (`tesseract.js` or Vision API) is the next step.
2. **Template Variations:** Regex/state-machine line-item extraction targets standard tabular POs; unusual multi-column layouts may require manual adjustment in the review form.
3. **Private PDF Links:** Cloudinary URLs are currently standard HTTPS links; switching to signed/authenticated delivery URLs would tighten document access further.
4. **CSRF Protection:** Adding `csurf` or double-submit CSRF tokens for state-changing POST forms.
