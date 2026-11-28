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

- **Level 1 (Header, Total, Checks, Review Form):** Implemented. Extracts PO Number (`PO Number`, `Order No.`, `P.O. #`), PO Date (all formats: `DD-MM-YYYY`, `DD/MM/YYYY`, `DD.MM.YYYY`, `DD Mon YYYY`), Vendor Name, and PO Total. Runs all 5 server-side checks and highlights failed fields in an editable form.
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

### High-Level Architecture

```mermaid
flowchart LR
    B["Browser\n(EJS + Bootstrap 5)"] -->|"HTTPS / Cookie"| V["Vercel Serverless\napi/index.js → app.js"]
    V -->|"requireAuth\n(JWT cookie)"| MW["middleware/auth.js"]
    V -->|"Extract text layer\n(pdf-parse)"| P["utils/pdfParser.js\n+ poChecks.js"]
    V -->|"Upload PDF buffer\n(resource_type: raw)"| C["Cloudinary\nObject Storage"]
    V -->|"Save PO + Action History\n(unique po_number index)"| M["MongoDB Atlas\n(M0 Free Cluster)"]
    V -->|"Render EJS view\nor JSON 4xx/5xx"| B
```

### Step-by-Step Request Journey: Uploading a PO PDF

```
Step 1  Browser
        Creator selects PDF (max 5 MB) on GET /pos/upload and submits
        multipart/form-data to POST /pos/upload.

Step 2  Vercel Serverless (api/index.js)
        Receives request; bodyParser: false allows multer to handle the
        raw multipart stream. Routes request into Express (app.js).

Step 3  Auth Middleware (middleware/auth.js → requireAuth)
        Reads JWT from httpOnly cookie. If missing/expired → 302 /login
        (browser) or 401 JSON (API client). Decoded payload attached to
        req.user.

Step 4  Role Middleware (middleware/auth.js → requireRole('creator'))
        Checks req.user.roles.includes('creator'). Non-creators → 403.

Step 5  Multer (memoryStorage)
        Buffers the PDF entirely in RAM (Vercel has no persistent disk).
        Rejects non-PDF MIME types (400) and files > 5 MB (400).

Step 6  PDF Parsing (utils/pdfParser.js)
        pdf-parse extracts text layer. isReadableText() checks:
        (a) ≥30 non-whitespace chars, (b) ≥75% printable ASCII/₹,
        (c) ≥5 alphabetic words. Unreadable → extraction_method: 'failed'.
        Readable → extractHeader() + extractLineItems() via regex.

Step 7  Validation (utils/poChecks.js → validatePO)
        Checks 1–4 run on extracted data (required fields, positive numbers,
        line maths qty×price=total within ₹1, PO total sum within ₹1).
        Check 5 (duplicate) queried against MongoDB.

Step 8  Cloudinary Upload
        Original PDF buffer streamed to Cloudinary (resource_type: raw,
        folder: pep-brands-pos). Returns secure_url stored in DB.

Step 9  MongoDB Atlas (models/PO.js)
        PO.create() persists DRAFT document with po_number (unique index),
        Cloudinary URL, extraction_method, and initial 'created' action_history
        entry. E11000 on duplicate po_number → 422 with error shown to user.

Step 10 Response
        303 redirect to GET /pos/:id — creator sees extracted fields pre-filled,
        any check failures highlighted in red, and can correct before submitting.

Step 11 Submit for Approval (POST /pos/:id intent=submit)
        Checks 1–5 re-run server-side (browser cannot bypass). If all pass,
        status set to SUBMITTED, action_history entry appended → redirect to
        dashboard with success flash.

Step 12 Approver Decision (POST /pos/:id/approve or /reject)
        requireRole('approver') + self-approval check (creator === req.user.userId → 403).
        findOneAndUpdate({ _id, status:'SUBMITTED' }) atomically prevents double-approve.
        Result: APPROVED (final) or REJECTED (creator can edit & resubmit).
```

---

## Readable vs. Unreadable PDF Detection (& OCR Plan)

In `utils/pdfParser.js` (`isReadableText`):
1. Strip whitespace; if fewer than 30 characters remain → unreadable (scanned image PDF).
2. Measure ratio of printable ASCII (`0x20–0x7E`) plus `₹` (`\u20B9`) to total non-whitespace characters. If `< 75%` (e.g., `sample_4_garbled.pdf` has high Latin-Extended/symbol noise) → `failed`.
3. Require at least 5 alphabetic words of 3+ letters so random punctuation does not pass.

**How I would add OCR:** Render each PDF page to a PNG image (e.g. via `pdf-to-img` / `pdfium`), pass the image to Tesseract (`tesseract.js`) or a cloud OCR API (Google Cloud Vision / Mistral OCR), and feed the resulting text into the exact same `extractHeader`, `extractLineItems`, and `validatePO` pipeline with `extraction_method: 'ocr'`. Where OCR fails (tilted/faint scans), the form still allows full manual entry.

---

## 401 / 403 / 404 Choices & Permission Checks

| Code | When | Where in code |
|---|---|---|
| **401 Unauthorized** | Missing, invalid, or expired JWT cookie | `middleware/auth.js → requireAuth` — browser requests redirect to `/login`; JSON requests return `401` |
| **403 Forbidden** | Non-approver calling `/approve` or `/reject` | `middleware/auth.js → requireRole('approver')` |
| **403 Forbidden** | Creator viewing/editing another creator's PO | `routes/po.js → GET /pos/:id, POST /pos/:id` — chosen **403 over 404** for authenticated users so access denials are explicit and auditable |
| **403 Forbidden** | Any user approving/rejecting their own PO | `routes/po.js → POST /pos/:id/approve, /reject` — blocked even when called via `curl`/Postman |
| **404 Not Found** | Non-existent PO ID or invalid MongoDB ObjectId (`CastError`) | `routes/po.js` |
| **404 Not Found** | Unknown route | `app.js` global 404 handler |
| **409 Conflict** | Approving/rejecting a PO not in `SUBMITTED` status | Atomic `findOneAndUpdate({ _id, status:'SUBMITTED' })` — if not updated → 409 |
| **409 Conflict** | Editing a PO in `APPROVED` status | `routes/po.js → POST /pos/:id` |
| **400 / 422** | Missing rejection reason (400); failed PO validation checks on submit (422) | `routes/po.js` |

---

## Key Decisions & Libraries

| Decision | Why |
|---|---|
| **Express.js + EJS + Bootstrap 5 CDN** | Server-rendered HTML; zero client-build complexity; works cleanly in a single Vercel serverless function. Bootstrap 5 via CDN — no npm build step needed. |
| **Integer Paise for Money** | All amounts converted to integer paise (`₹120.00` → `12000`) via `parseCurrencyToPaise()` to eliminate floating-point rounding bugs entirely. |
| **MongoDB Atlas Unique Index on `po_number`** | Guarantees duplicate PO numbers are rejected at the database level even under concurrent requests — application-level checks alone are not sufficient. |
| **Atomic Approval** | `findOneAndUpdate` with `{ status: 'SUBMITTED' }` as the query filter ensures two simultaneous "Approve" clicks cannot both succeed. |
| **Cloudinary `resource_type: 'raw'`** | Stores original PDFs off-disk so they survive Vercel serverless restarts. `memoryStorage` multer ensures PDF never touches Vercel's ephemeral filesystem. |
| **JWT in `httpOnly` cookie** | Stateless auth compatible with Vercel's serverless model. `httpOnly` prevents XSS access; `secure: true` in production ensures HTTPS-only. |
| **connectPromise caching** | Single cached Mongoose connection promise prevents Vercel cold-start race conditions where multiple concurrent requests each try to open a new DB connection. |
| **Starter templates used** | Express.js (web framework), EJS (server-side templating), Bootstrap 5 (UI component library via CDN), multer (multipart/file upload), pdf-parse (text layer extraction), cloudinary SDK, mongoose (MongoDB ODM), bcryptjs (password hashing), jsonwebtoken (JWT), nodemon (dev). |

---

## Known Limitations & What I Would Do Next

1. **Scanned/Garbled PDFs:** Currently flagged for manual entry; OCR (`tesseract.js` or Vision API) is the natural next step as described above.
2. **Template Variations:** Regex/state-machine line-item extraction targets standard tabular POs with `SKU | Description | Qty | Unit Price | Amount` headers; unusual multi-column or horizontal layouts may require manual adjustment in the review form.
3. **Private PDF Links:** Cloudinary URLs are currently standard HTTPS public delivery links. Switching to signed/authenticated delivery URLs (Cloudinary Access Control + signed URLs with expiry) would prevent direct link sharing.
4. **No CSRF Protection:** State-changing POST forms lack CSRF tokens. Adding `csurf` middleware or the `double-submit cookie` pattern would protect against cross-site request forgery.
5. **No Login Rate Limiting:** The `POST /login` endpoint has no brute-force protection. Adding `express-rate-limit` (e.g., 10 attempts per 15 minutes per IP) is a one-dependency fix.
6. **No PO Deletion:** Creators cannot delete accidental DRAFT POs (wrong file uploaded). A soft-delete or hard-delete with `DRAFT`-only guard would clean up clutter.
7. **Approver Cannot Filter/Search:** The pending approval list shows all SUBMITTED POs with no search, filter by vendor, or sort by amount — acceptable for a small team, but would need pagination for scale.
8. **No Email/Notification:** Approver is not notified when a new PO is submitted; creator is not notified of approval/rejection. A simple `nodemailer`/SendGrid webhook would close this loop.
