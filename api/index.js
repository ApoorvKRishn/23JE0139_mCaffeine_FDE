const app = require('../app');

/**
 * Vercel Serverless Function Entry Point
 *
 * config.api.bodyParser: false  — MUST be set so Vercel does not consume the
 * request body before multer can read the PDF multipart upload.
 *
 * config.api.responseLimit: '8mb' — allows up to 5 MB PDF responses.
 */
const handler = (req, res) => app(req, res);

handler.config = {
  api: {
    bodyParser: false,
    responseLimit: '8mb',
  },
};

module.exports = handler;
