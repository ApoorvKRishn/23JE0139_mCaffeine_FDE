const express = require('express');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const PO = require('../models/PO');
const { requireAuth, requireRole } = require('../middleware/auth');
const { parsePDF } = require('../utils/pdfParser');
const { parseCurrencyToPaise, normalizeDateToISO, validatePO } = require('../utils/poChecks');

const router = express.Router();

// Configure Cloudinary from env vars
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Multer memoryStorage (Vercel has no persistent disk), max 5 MB, PDF only
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')) {
      cb(null, true);
    } else {
      const err = new Error('Only PDF files are allowed.');
      err.status = 400;
      cb(err);
    }
  },
});

function uploadBufferToCloudinary(buffer, filename) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'raw',
        folder: 'pep-brands-pos',
        public_id: `${Date.now()}-${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
      },
      (error, result) => {
        if (error) return reject(error);
        return resolve(result);
      }
    );
    stream.end(buffer);
  });
}

function wantsJson(req) {
  return (
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'))
  );
}

// All /pos routes require authentication (Rule 1: 401 if not logged in)
router.use(requireAuth);

// ─── GET /pos — Dashboard ────────────────────────────────────────────────────
router.get('/', async (req, res, next) => {
  try {
    const isCreator = req.user.roles.includes('creator');
    const isApprover = req.user.roles.includes('approver');

    let myPOs = [];
    let pendingPOs = [];
    let decidedPOs = [];

    if (isCreator) {
      // Rule 4: Creator sees only their own POs
      myPOs = await PO.find({ creator: req.user.userId }).sort({ updatedAt: -1 }).lean();
    }

    if (isApprover) {
      // Rule 7: Approvers see SUBMITTED POs from all creators
      pendingPOs = await PO.find({ status: 'SUBMITTED' })
        .populate('creator', 'username')
        .sort({ updatedAt: -1 })
        .lean();

      decidedPOs = await PO.find({ status: { $in: ['APPROVED', 'REJECTED'] } })
        .populate('creator', 'username')
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean();
    }

    res.render('dashboard', {
      title: 'Dashboard — PEP Brands PO Portal',
      isCreator,
      isApprover,
      myPOs,
      pendingPOs,
      decidedPOs,
      flash: {
        success: req.query.success || null,
        error: req.query.error || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ─── GET /pos/upload — Upload PDF form (Creators only) ──────────────────────
router.get('/upload', requireRole('creator'), (req, res) => {
  res.render('upload', {
    title: 'Upload PO PDF — PEP Brands PO Portal',
    error: null,
  });
});

// ─── POST /pos/upload — Parse PDF, store in Cloudinary, create DRAFT ────────
router.post('/upload', requireRole('creator'), upload.single('pdf'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).render('upload', {
        title: 'Upload PO PDF — PEP Brands PO Portal',
        error: 'Please select a PDF file to upload (max 5 MB).',
      });
    }

    // 1. Parse PDF text layer
    const parsed = await parsePDF(req.file.buffer);

    // 2. Upload original PDF to Cloudinary (never stored on server disk)
    const cloudResult = await uploadBufferToCloudinary(req.file.buffer, req.file.originalname);

    // 3. Check duplicate PO number if extracted (Check #5)
    let duplicateWarning = null;
    let poNumberToSave = parsed.po_number;

    if (poNumberToSave) {
      const existing = await PO.findOne({ po_number: poNumberToSave }).lean();
      if (existing) {
        // Do NOT reveal whose PO it is or its contents; still create draft with temp suffix
        // so user sees the duplicate error clearly on the review form and can edit/fix or delete.
        duplicateWarning = `PO Number "${poNumberToSave}" already exists in the system. Please verify before submitting.`;
        poNumberToSave = `${poNumberToSave} (DUPLICATE-${Date.now().toString().slice(-4)})`;
      }
    } else {
      poNumberToSave = `DRAFT-${Date.now()}`;
    }

    // 4. Run validation checks on extracted data
    const checkResult = validatePO({
      po_number: parsed.po_number,
      po_date: parsed.po_date,
      vendor_name: parsed.vendor_name,
      line_items: parsed.line_items,
      document_total: parsed.document_total,
    });

    // 5. Save DRAFT PO in MongoDB
    const po = await PO.create({
      po_number: poNumberToSave,
      po_date: parsed.po_date || '',
      vendor_name: parsed.vendor_name || '',
      line_items: parsed.line_items || [],
      document_total: parsed.document_total,
      calculated_total: checkResult.calculatedTotal,
      totals_match: checkResult.totalsMatch,
      extraction_method: parsed.extraction_method,
      status: 'DRAFT',
      creator: req.user.userId,
      pdf_url: cloudResult.secure_url,
      pdf_public_id: cloudResult.public_id,
      action_history: [
        {
          user_id: req.user.userId,
          username: req.user.username,
          action: 'created',
          remark: parsed.readable
            ? 'Uploaded PDF and extracted fields from text layer'
            : 'Uploaded PDF (unreadable text layer — manual entry required)',
        },
      ],
    });

    const queryParams = new URLSearchParams();
    if (!parsed.readable) {
      queryParams.set(
        'warning',
        'This PDF could not be read automatically (scanned or garbled text layer). Please fill in the fields manually.'
      );
    } else if (duplicateWarning) {
      queryParams.set('warning', duplicateWarning);
    } else {
      queryParams.set('info', 'PDF read successfully! Please review the extracted fields and checks below.');
    }

    return res.redirect(303, `/pos/${po._id}?${queryParams.toString()}`);
  } catch (err) {
    return next(err);
  }
});

// ─── GET /pos/:id/pdf — Authenticated proxy to stream PDF from Cloudinary ────
router.get('/:id/pdf', async (req, res, next) => {
  try {
    const po = await PO.findById(req.params.id).lean();
    if (!po || (!po.pdf_public_id && !po.pdf_url)) {
      return res.status(404).render('error', {
        title: '404 — PDF Not Found',
        message: 'Original PDF not found for this Purchase Order.',
        user: req.user,
      });
    }

    const isOwner = po.creator && po.creator.toString() === req.user.userId;
    const isApprover = req.user.roles.includes('approver');

    // Same authorization rule as GET /pos/:id
    if (!isOwner && !(isApprover && po.status !== 'DRAFT')) {
      if (wantsJson(req)) {
        return res.status(403).json({ error: 'Forbidden: you do not have access to this PDF' });
      }
      return res.status(403).render('error', {
        title: '403 — Access Denied',
        message: 'You do not have permission to view this Purchase Order PDF.',
        user: req.user,
      });
    }

    const downloadUrl = po.pdf_public_id
      ? cloudinary.utils.private_download_url(po.pdf_public_id, '', {
          resource_type: 'raw',
          type: 'upload',
        })
      : po.pdf_url;

    const upstream = await fetch(downloadUrl);
    if (!upstream.ok) {
      throw new Error(`Cloudinary returned ${upstream.status}`);
    }

    const arrayBuf = await upstream.arrayBuffer();
    const safeName = `${(po.po_number || 'PO').replace(/[^a-zA-Z0-9._-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    return res.send(Buffer.from(arrayBuf));
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }
    return next(err);
  }
});

// ─── GET /pos/:id — View / Edit PO Detail ───────────────────────────────────
router.get('/:id', async (req, res, next) => {
  try {
    const po = await PO.findById(req.params.id).populate('creator', 'username').lean();
    if (!po) {
      return res.status(404).render('error', {
        title: '404 — PO Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }

    const isOwner = po.creator && po.creator._id.toString() === req.user.userId;
    const isApprover = req.user.roles.includes('approver');

    // Rule 4: Creator can open only their own POs. Approvers can open SUBMITTED/APPROVED/REJECTED POs.
    if (!isOwner && !(isApprover && po.status !== 'DRAFT')) {
      if (wantsJson(req)) {
        return res.status(403).json({ error: 'Forbidden: you do not have access to this PO' });
      }
      return res.status(403).render('error', {
        title: '403 — Access Denied',
        message: 'You do not have permission to view this Purchase Order.',
        user: req.user,
      });
    }

    const canEdit = isOwner && (po.status === 'DRAFT' || po.status === 'REJECTED');
    const canDecide = isApprover && !isOwner && po.status === 'SUBMITTED';

    // Run checks for display
    const checkResult = validatePO({
      po_number: po.po_number,
      po_date: po.po_date,
      vendor_name: po.vendor_name,
      line_items: po.line_items,
      document_total: po.document_total,
    });

    // Also check if po_number looks like a duplicate placeholder or matches another PO
    const errors = { ...checkResult.errors };
    if (po.po_number && po.po_number.includes('(DUPLICATE-')) {
      errors.po_number = 'This PO Number already exists in the system. Please enter a unique PO Number.';
    }

    return res.render('po-detail', {
      title: `${po.po_number} — PEP Brands PO Portal`,
      po,
      isOwner,
      isApprover,
      canEdit,
      canDecide,
      errors,
      notes: checkResult.notes,
      flash: {
        info: req.query.info || null,
        warning: req.query.warning || null,
        success: req.query.success || null,
        error: req.query.error || null,
      },
    });
  } catch (err) {
    if (err.name === 'CastError') {
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }
    return next(err);
  }
});

// ─── POST /pos/:id — Save Draft or Submit / Resubmit PO (Creator only) ──────
router.post('/:id', requireRole('creator'), async (req, res, next) => {
  try {
    const po = await PO.findById(req.params.id);
    if (!po) {
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }

    const isOwner = po.creator.toString() === req.user.userId;
    if (!isOwner) {
      if (wantsJson(req)) return res.status(403).json({ error: 'Forbidden' });
      return res.status(403).render('error', {
        title: '403 — Access Denied',
        message: 'You can only edit your own Purchase Orders.',
        user: req.user,
      });
    }

    // Rule 4: Creator can edit only while DRAFT or REJECTED
    if (po.status !== 'DRAFT' && po.status !== 'REJECTED') {
      if (wantsJson(req)) return res.status(409).json({ error: 'PO is locked and cannot be edited' });
      return res.status(409).render('error', {
        title: '409 — PO Locked',
        message: `Cannot edit a PO in ${po.status} status.`,
        user: req.user,
      });
    }

    const intent = req.body.intent === 'submit' ? 'submit' : 'save';
    const po_number = (req.body.po_number || '').trim();
    const po_date = normalizeDateToISO(req.body.po_date) || (req.body.po_date || '').trim();
    const vendor_name = (req.body.vendor_name || '').trim();
    const document_total = parseCurrencyToPaise(req.body.document_total);

    // Parse line_items array from form
    const rawItems = Array.isArray(req.body.line_items)
      ? req.body.line_items
      : req.body.line_items && typeof req.body.line_items === 'object'
      ? Object.values(req.body.line_items)
      : [];

    const line_items = rawItems
      .filter((row) => row && (row.sku || row.description || row.quantity || row.unit_price || row.line_total))
      .map((row) => ({
        sku: (row.sku || '').trim(),
        description: (row.description || '').trim(),
        quantity: row.quantity ? Number(row.quantity) : null,
        unit_price: parseCurrencyToPaise(row.unit_price),
        line_total: parseCurrencyToPaise(row.line_total),
      }));

    // Run all checks server-side
    const checkResult = validatePO({
      po_number,
      po_date,
      vendor_name,
      line_items,
      document_total,
    });

    const errors = { ...checkResult.errors };

    // Check 5: Duplicate PO number check (excluding current PO)
    if (po_number) {
      const duplicate = await PO.findOne({ po_number, _id: { $ne: po._id } }).lean();
      if (duplicate) {
        errors.po_number = `PO Number "${po_number}" already exists in the system.`;
      }
    }

    // If submitting and any check failed, block submit and highlight failed fields
    if (intent === 'submit' && Object.keys(errors).length > 0) {
      const poView = {
        ...po.toObject(),
        po_number,
        po_date,
        vendor_name,
        line_items,
        document_total,
        calculated_total: checkResult.calculatedTotal,
        totals_match: checkResult.totalsMatch,
        creator: { _id: req.user.userId, username: req.user.username },
      };

      return res.status(422).render('po-detail', {
        title: `${po_number || 'PO'} — Fix Errors`,
        po: poView,
        isOwner: true,
        isApprover: req.user.roles.includes('approver'),
        canEdit: true,
        canDecide: false,
        errors,
        notes: checkResult.notes,
        flash: {
          info: null,
          warning: null,
          success: null,
          error: 'Please fix the highlighted errors before submitting for approval.',
        },
      });
    }

    // Update PO fields
    po.po_number = po_number || po.po_number;
    po.po_date = po_date;
    po.vendor_name = vendor_name;
    po.line_items = line_items;
    po.document_total = document_total;
    po.calculated_total = checkResult.calculatedTotal;
    po.totals_match = checkResult.totalsMatch;

    if (intent === 'submit') {
      const wasRejected = po.status === 'REJECTED';
      po.status = 'SUBMITTED';
      po.rejection_reason = null;
      po.action_history.push({
        user_id: req.user.userId,
        username: req.user.username,
        action: wasRejected ? 'resubmitted' : 'submitted',
        remark: wasRejected ? 'Edited and resubmitted for approval' : 'Submitted for approval',
      });
    } else {
      po.action_history.push({
        user_id: req.user.userId,
        username: req.user.username,
        action: 'edited',
        remark: 'Saved draft changes',
      });
    }

    try {
      await po.save();
    } catch (saveErr) {
      // Catch DB-level unique constraint violation (MongoDB E11000)
      if (saveErr.code === 11000) {
        errors.po_number = `PO Number "${po_number}" already exists in the system.`;
        return res.status(422).render('po-detail', {
          title: `${po_number} — Duplicate PO`,
          po: {
            ...po.toObject(),
            creator: { _id: req.user.userId, username: req.user.username },
          },
          isOwner: true,
          isApprover: req.user.roles.includes('approver'),
          canEdit: true,
          canDecide: false,
          errors,
          notes: checkResult.notes,
          flash: {
            info: null,
            warning: null,
            success: null,
            error: `PO Number "${po_number}" already exists.`,
          },
        });
      }
      throw saveErr;
    }

    const msg = intent === 'submit' ? 'PO submitted for approval!' : 'Draft saved.';
    return res.redirect(303, `/pos/${po._id}?success=${encodeURIComponent(msg)}`);
  } catch (err) {
    return next(err);
  }
});

// ─── POST /pos/:id/delete — Discard DRAFT PO (Creator only, DRAFT only) ────
router.post('/:id/delete', requireRole('creator'), async (req, res, next) => {
  try {
    const po = await PO.findById(req.params.id);
    if (!po) {
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }

    const isOwner = po.creator.toString() === req.user.userId;
    if (!isOwner) {
      if (wantsJson(req)) return res.status(403).json({ error: 'Forbidden' });
      return res.status(403).render('error', {
        title: '403 — Access Denied',
        message: 'You can only discard your own Purchase Orders.',
        user: req.user,
      });
    }

    // Only DRAFT POs may be discarded
    if (po.status !== 'DRAFT') {
      if (wantsJson(req)) return res.status(409).json({ error: 'Only DRAFT POs can be discarded' });
      return res.status(409).render('error', {
        title: '409 — Cannot Discard',
        message: `Cannot discard a PO in ${po.status} status.`,
        user: req.user,
      });
    }

    await PO.deleteOne({ _id: po._id });
    return res.redirect(303, `/pos?success=${encodeURIComponent('Draft discarded.')}`);
  } catch (err) {
    return next(err);
  }
});

// ─── POST /pos/:id/approve — Approve PO (Approvers only, not creator) ──────
router.post('/:id/approve', requireRole('approver'), async (req, res, next) => {
  try {
    const existing = await PO.findById(req.params.id).lean();
    if (!existing) {
      if (wantsJson(req)) return res.status(404).json({ error: 'PO not found' });
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }

    // Rule 3: Nobody can approve or reject a PO they created, whatever their roles
    if (existing.creator.toString() === req.user.userId) {
      if (wantsJson(req)) return res.status(403).json({ error: 'Forbidden: cannot approve your own PO' });
      return res.status(403).render('error', {
        title: '403 — Self-Approval Forbidden',
        message: 'You cannot approve a Purchase Order that you created.',
        user: req.user,
      });
    }

    // Rule 5: Only SUBMITTED POs can be approved (atomic conditional update prevents double-approve)
    const updated = await PO.findOneAndUpdate(
      { _id: req.params.id, status: 'SUBMITTED' },
      {
        $set: { status: 'APPROVED' },
        $push: {
          action_history: {
            user_id: req.user.userId,
            username: req.user.username,
            action: 'approved',
            remark: (req.body.remark || 'Approved').trim(),
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    if (!updated) {
      if (wantsJson(req)) return res.status(409).json({ error: 'Conflict: PO is not in SUBMITTED status' });
      return res.status(409).render('error', {
        title: '409 — Invalid State',
        message: 'This PO is no longer in SUBMITTED status and cannot be approved.',
        user: req.user,
      });
    }

    if (wantsJson(req)) return res.json({ status: 'APPROVED', po_id: updated._id });
    return res.redirect(303, `/pos/${updated._id}?success=${encodeURIComponent('PO approved!')}`);
  } catch (err) {
    return next(err);
  }
});

// ─── POST /pos/:id/reject — Reject PO with required reason ──────────────────
router.post('/:id/reject', requireRole('approver'), async (req, res, next) => {
  try {
    const reason = (req.body.reason || '').trim();

    // Rule 6: A rejection must include a non-empty reason
    if (!reason) {
      if (wantsJson(req)) return res.status(400).json({ error: 'Rejection reason is required' });
      return res.redirect(303, 
        `/pos/${req.params.id}?error=${encodeURIComponent('A rejection reason is required.')}`
      );
    }

    const existing = await PO.findById(req.params.id).lean();
    if (!existing) {
      if (wantsJson(req)) return res.status(404).json({ error: 'PO not found' });
      return res.status(404).render('error', {
        title: '404 — Not Found',
        message: 'Purchase Order not found.',
        user: req.user,
      });
    }

    // Rule 3: Nobody can approve or reject a PO they created
    if (existing.creator.toString() === req.user.userId) {
      if (wantsJson(req)) return res.status(403).json({ error: 'Forbidden: cannot reject your own PO' });
      return res.status(403).render('error', {
        title: '403 — Forbidden',
        message: 'You cannot reject a Purchase Order that you created.',
        user: req.user,
      });
    }

    // Rule 5: Only SUBMITTED POs can be rejected (atomic update)
    const updated = await PO.findOneAndUpdate(
      { _id: req.params.id, status: 'SUBMITTED' },
      {
        $set: { status: 'REJECTED', rejection_reason: reason },
        $push: {
          action_history: {
            user_id: req.user.userId,
            username: req.user.username,
            action: 'rejected',
            remark: reason,
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    );

    if (!updated) {
      if (wantsJson(req)) return res.status(409).json({ error: 'Conflict: PO is not in SUBMITTED status' });
      return res.status(409).render('error', {
        title: '409 — Invalid State',
        message: 'This PO is no longer in SUBMITTED status and cannot be rejected.',
        user: req.user,
      });
    }

    if (wantsJson(req)) return res.json({ status: 'REJECTED', po_id: updated._id });
    return res.redirect(303, `/pos/${updated._id}?success=${encodeURIComponent('PO rejected with reason.')}`);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
