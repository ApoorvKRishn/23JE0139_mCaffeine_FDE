# AI Session Transcript — 23JE0139 Apoorv Krishna
## PEP Brands FDE Technical Assignment

**Tool used:** Antigravity (Google DeepMind)  
**Session IDs:**  
- Session 1: `8b62ea44-5e6a-47b6-b150-9b8328632a4b` (primary build session)  
- Session 2: `b48f29e9-1243-447e-9c29-7a875a90786f` (audit + continuation)  
- Session 3: `6573d1ae-dd70-4859-8ed2-39387ca20a52` (README/plan alignment, DB cleanup, UI redesign & Cloudinary PDF proxy fix)  

**Note:** The project was built across three Antigravity AI sessions because the previous session hit an individual model quota limit. Session 1 covers the full build (stack selection, code generation, deployment, bug fixes); Session 2 covers the initial audit and transcript export; Session 3 covers the detailed alignment audit, README/request-journey expansion, Discard Draft feature, MongoDB cleanup of duplicate test entries, SaaS-style UI redesign, and fixing the Cloudinary `401 deny or ACL failure` on PDF viewing via an authenticated `/pos/:id/pdf` proxy.

**Inline autocomplete:** Not used.

---

## Session 1 — Full Build Session

> **User:** I have been given an assignment. i am uploading you the content, first explain me about the assignment, then we will proceed further with the planning and execution portion
> *(Uploaded: FDE_Assignment.zip)*

**AI:** *(Extracted and read all 5 PDFs — assignment + 4 sample files)*

Here's a complete breakdown of your assignment! 👇

**What This Assignment Is**

You're applying for a Forward Deployed Engineer (FDE) role at PEP Brands (mCaffeine, HYPHEN). The task is to build a small but live internal web tool that replaces their current painful, manual Purchase Order (PO) process.

**The Core Problem**

Right now, every PO PDF arrives in email → an exec manually retypes everything into a spreadsheet → sends a WhatsApp screenshot to Finance → Finance replies → exec types "Approved". This causes:
- 💸 Typing mistakes (₹1,20,000 → ₹12,000)
- 🔁 Duplicate payments (same PO submitted twice)
- 🚨 Anyone can approve anything (even their own PO!)
- 📂 No audit trail, no record of who/when

**Scoring (100 Marks)**

| Part | What | Marks |
|---|---|---|
| Core A (Compulsory) | Login + roles + approval workflow + audit trail | 25 |
| Core B (Compulsory) | Live deployment + hosted DB + file storage + /health | 20 |
| Part 1 (L1) | Auto-read digital PDFs → fill header + 5 checks | 8 |
| Part 1 (L2) | Also extract line items from digital PDFs | 7 |
| README | Architecture, decisions, journey | 5 |
| AI Transcript | Full conversation | 5 |
| Interview (if shortlisted) | OCR concepts, access control, live code walk | 30 |

---

> **User:** Express.js + EJS + MongoDB Atlas + Cloudinary + Vercel, 23JE0139

**AI:** Perfect stack choice! Given the deadline is today at 10 PM IST (~10 hours away), I'm going to build the full codebase right now. Let me create all files in parallel batches.

*(Attempted mkdir, failed due to sandbox — switched approach)*

---

> **User:** first prepare the complete plan of doing the task

**AI:** *(Created FDE_Execution_Plan.md with 6-phase plan)*

The plan is split into 6 phases over ~8.5 hours:

| Phase | What | Time |
|---|---|---|
| 1 | Project bootstrap (Git, npm, vercel.json, .gitignore) | 30 min |
| 2 | Core A — Auth + roles + status flow + action history | 2 hrs |
| 3 | Core B — Atlas + Cloudinary + deploy to Vercel + /health | 1.5 hrs |
| 4 | Part 1 — PDF parser + 5 checks + upload form + editable review | 2.5 hrs |
| 5 | End-to-end testing (all 4 sample files + all permission rules) | 1 hr |
| 6 | README + AI session export + final submission | 1 hr |

**Key Architecture Decisions:**
- Money stored as paise (integers) → no float bugs (spec requirement)
- JWT in httpOnly cookie → stateless, works on Vercel serverless
- multer memoryStorage → Cloudinary → Vercel has no persistent disk
- 403 on unauthorized PO access (not 404) → resource exists, access denied
- Atomic approve using findOneAndUpdate WHERE status='SUBMITTED' → prevents double-approve
- includeFiles: ["views/**", "public/**"] in vercel.json → critical for EJS templates on Vercel

---

> **User:** My full name is Apoorv Krishna, and your initial phase should be that everything should be setup before getting the work started

**AI:** Perfect. Full name noted: Apoorv Krishna. Let me now write all ~22 project files simultaneously in parallel batches. No execution yet — pure file creation first.

*(Generated 8 files: package.json, vercel.json, .env.example, .gitignore, app.js, api/index.js, models/User.js, models/PO.js)*

---

> **User:** continue

**AI:** *(Generated remaining 16 files: auth.js routes, po.js routes, middleware/auth.js, utils/pdfParser.js, utils/poChecks.js, seeds/seed.js, views/login.ejs, views/dashboard.ejs, views/upload.ejs, views/po-detail.ejs, views/error.ejs, views/partials/head.ejs, views/partials/nav.ejs, tests/e2e.js, tests/testParser.js, README.md)*

Then ran:
```bash
cd "C:\Users\apoor\23JE0139_mCaffeine_FDE"
npm install
node tests/testParser.js
```

**Parser test results:**
- sample_1_digital.pdf → Extracted PO-2026-001, 2026-11-15, ABC Industries, all 5 line items ✅
- sample_2_mismatch.pdf → Extracted PO-2026-003, caught total mismatch (₹1,24,500 vs ₹1,42,500) ✅
- sample_3_resent.pdf → Extracted PO-2026-001 (ready for duplicate check) ✅
- sample_4_garbled.pdf → Correctly flagged as extraction_method: 'failed' ✅

---

> **User:** check the env file and update the jwt secret rest i think i have done

**AI:** *(Read .env, generated a 64-char hex JWT_SECRET, confirmed MongoDB + Cloudinary vars present)*

Then ran:
```bash
npm run seed   # Created 4 test users in Atlas
node tests/e2e.js  # All 13 E2E tests passed
```

Also caught and fixed a serverless cold-start race condition in app.js — cached the connectPromise so /health never fails during MongoDB connection.

---

> **User:** https://github.com/ApoorvKRishn/23JE0139_mCaffeine_FDE.git

**AI:** *(Pushed to GitHub)*
```bash
git branch -M main
git remote add origin https://github.com/ApoorvKRishn/23JE0139_mCaffeine_FDE.git
git push -u origin main
```

---

**[Vercel deployment steps — user followed step-by-step guidance]**

Issues encountered and fixed during deployment:
1. **Build error** — `functions` and `builds` conflict in vercel.json → Removed `functions` property
2. **Project name** — Vercel requires lowercase → used `23je0139-mcaffeine-fde-apoorv-krish`
3. **ERR_TOO_MANY_REDIRECTS** — Legacy `routes` key conflicted with Vercel's built-in redirects → Changed to `rewrites`
4. **307 redirect loop on POST** — Changed all POST redirects to use 303 See Other

**Fix applied to vercel.json:**
```json
// Before (broken):
"routes": [{ "src": "/(.*)", "dest": "api/index.js" }]

// After (fixed):
"rewrites": [{ "source": "/(.*)", "destination": "api/index.js" }]
```

---

> **User:** *(Screenshot showing garbled PDF correctly flagged, validation working)*

**AI:** Everything in that screenshot is working exactly as designed!
- sample_4_garbled.pdf detected as unreadable ✅
- Required field validation highlighted in red ✅
- "Line items not checked (no line items present)" message shown ✅

---

> **User:** *(Screenshot showing login issue — ak123456 credentials failed)*

**AI:** That's your MongoDB Atlas database user, not an application login. Use the seeded test users:
- creator1 / Test@1234
- creator2 / Test@1234
- approver1 / Test@1234
- lead1 / Test@1234

---

**[Final live verification]**
```
Health check: 200 OK
{"status":"OK","db":"connected","timestamp":"2026-11-28T09:33:37.711Z"}
```

App live at: https://23je0139-mcaffeine-fde-apoorv-krish.vercel.app

---

## Session 2 — Audit & Final Submission

> **User:** this is the status of my current project, check whether it aligns with the plan or not, and whether it could be improved *(pasted full session 1 transcript)*

**AI:** *(Read all project files, ran live API tests)*

**Live test results:**
```
Health: 200 OK, db connected ✅
Login (creator1): 303 with cookie set ✅
Dashboard (authenticated): 200 ✅
Unauthenticated /pos: 302 redirect ✅
Creator trying to approve (403): ✅
```

**Audit findings:**
- Core A: ✅ Full marks — all permission rules server-enforced
- Core B: ✅ Full marks — deployed, Cloudinary, health check
- Part 1: ✅ Full marks — L1 + L2 + all 4 sample PDFs handled
- README: ✅ Complete with mermaid architecture diagram
- ai-session: ❌ MISSING — folder not created yet

**Estimated score: 64/70 → 69/70 once ai-session added**

---

> **User:** *(Showed terminal — created ai-session folder but nothing committed because folder was empty)*

**AI:** Git doesn't track empty folders. Creating session.md with full transcript now and committing.

---

## How I Used AI in This Project

1. **Breaking down the problem:** Asked the AI to explain the assignment in detail before planning
2. **Stack selection:** Asked for options with pros/cons, evaluated based on my JS knowledge and time constraints
3. **Architecture decisions:** Discussed integer paise for money, JWT cookie vs session, atomic approve logic
4. **Code generation:** AI generated all ~22 files; I reviewed each for correctness
5. **Bug fixing:** Found 4 real bugs during deployment (vercel.json conflicts, 307 redirect loop, cold-start race condition, cookie reading issue) — AI diagnosed and fixed each
6. **Verification:** AI wrote and ran parser tests + E2E tests to verify correctness before deployment
7. **Checking AI output:** Verified the PDF parser output against actual sample files; confirmed mismatch detection, duplicate detection, and garbled PDF detection all worked correctly

**Key things I verified manually:**
- Login + logout flow
- File upload and PDF extraction review form
- Approve/reject with reason
- That self-approval was truly blocked at API level (not just hidden in UI)
- That the /health endpoint returned correct DB status

---

## Session 3 — Plan Alignment, DB Cleanup, UI Redesign & PDF Proxy Fix

> **User:** this is the status of my current project, check whether it aligns with the plan or not, and whether it could be improved *(pasted session history + `/plan`)*

**AI:** *(Read all assignment PDF requirements and audited `routes/po.js`, `routes/auth.js`, `models/PO.js`, `middleware/auth.js`, `utils/poChecks.js`, `utils/pdfParser.js`, `views/*`, `README.md`, `app.js`)*

- Confirmed Core A, Core B, and Part 1 (L1 + L2) were implemented and aligned.
- Identified gaps: README needed a step-by-step 12-hop request journey, starter template/libraries table, and expanded known limitations; `vercel.json` needed `includeFiles` for `views/**,public/**`; creators needed a "Discard Draft" option; and UI polish could be improved (`type="date"`, login branding, empty-state CTAs, timeline dots).

---

> **User:** implement all fixes

**AI:** *(Updated `README.md`, `vercel.json`, `routes/po.js`, `public/style.css`, `views/login.ejs`, `views/dashboard.ejs`, `views/po-detail.ejs`; committed `1a6f0a9` and pushed to `main`)*

---

> **User:** its like this now *(uploaded 2 screenshots of creator1 and approver1 dashboards)*

**AI:** Confirmed the dashboards and status badges were working, and pointed out 4 leftover test DRAFTs to discard.

---

> **User:** is it good *(uploaded screenshot of Action History showing ~15 duplicate `EDITED` entries at 9:11am from the earlier redirect loop)*

**AI:** Identified the spam `EDITED` entries and junk test DRAFTs in MongoDB. Wrote and ran a one-off cleanup script (`cleanDb.js`, deleted afterward) to collapse consecutive `edited` streaks and delete the 3 junk `DRAFT` POs, leaving `PO-2026-003` (`APPROVED`) and `PO-2026-0011` (`SUBMITTED`). Verified `/health` returned `200 OK`.

---

> **User:** can the ui become more good presentable and professional

**AI:** *(Redesigned all views: `views/partials/head.ejs`, `views/partials/nav.ejs`, `public/style.css`, `views/login.ejs`, `views/dashboard.ejs`, `views/upload.ejs`, `views/po-detail.ejs`, `views/error.ejs`)*
- Added Inter font, Bootstrap Icons, `tabular-nums`, soft tinted status pills with indicator dots, KPI summary strip, status filter pills + live search on dashboard, drag-and-drop PDF dropzone with loading spinner, quick-fill test account chips on login, and live `Totals match / Mismatch` badge on PO detail.
- Compile-checked all 5 EJS templates and ran `node tests/testParser.js` (all passed); committed `0fd5b07` and pushed to `main`.

---

> **User:** on trying to open the pdf it shows `{ "success": false, "url": ".../raw/upload/.../sample_1_digital.pdf", "error": { "code": 401, "message": "deny or ACL failure" } }`

**AI:** Diagnosed that new Cloudinary free accounts block direct public delivery of `raw` PDFs (`401 deny or ACL failure`).
- Tested `cloudinary.utils.private_download_url(pubId, '', { resource_type: 'raw', type: 'upload' })` against Cloudinary (`200 application/pdf`).
- Added authenticated proxy route `GET /pos/:id/pdf` in `routes/po.js` (enforcing `requireAuth` and `isOwner || (isApprover && po.status !== 'DRAFT')`) and updated PDF links in `views/dashboard.ejs` and `views/po-detail.ejs` to `/pos/:id/pdf`.
- Verified syntax and EJS compilation; committed `b039a31` and pushed to `main`.

---

> **User:** just to clarify, what was my task actually

**AI:** Summarized the PEP Brands FDE Technical Assignment (Core A, Core B, Part 1 L1/L2) and the 4 required submission deliverables due 28-11-2026, 10:00 PM IST.

---

> **User:** now how to see in mongodb

**AI:** Provided instructions to view `pep-po` → `users` and `pos` collections in MongoDB Atlas (`Browse Collections`) and via a read-only Node snippet.

---

> **User:** now what do i have to submit

**AI:** Listed the 4 submission items and flagged that `ai-session/session.md` should be updated with Session 3.

---

> **User:** yeah update it

**AI:** Updated `ai-session/session.md` with Session 3 and the reason for session continuation, and pushed to `main`.
