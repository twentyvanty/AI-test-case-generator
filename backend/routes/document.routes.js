import express from "express";
import multer from "multer";
import { authenticateToken } from "../middleware/auth.js";
import { extractText, readPdfPages } from "../controllers/document.controller.js";
import { MAX_FILE_BYTES, MAX_FILES } from "../services/document.service.js";

const router = express.Router();

// Files are kept in memory only long enough to read their text
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES },
}).array("files", MAX_FILES);

// One PDF whose pages the tester chose to read with the AI (D-043)
const uploadPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
}).single("file");

const UPLOAD_ERRORS = {
  LIMIT_FILE_SIZE: `A file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`,
  LIMIT_FILE_COUNT: `Upload at most ${MAX_FILES} files at a time`,
  LIMIT_UNEXPECTED_FILE: `Upload at most ${MAX_FILES} files, using the field name "files"`,
};

// Runs multer and turns its errors (too big, too many) into a 400 answer
const receive = (handler) => (req, res, next) => {
  handler(req, res, (error) => {
    if (!error) {
      return next();
    }

    if (error instanceof multer.MulterError) {
      return res.status(400).json({
        message: UPLOAD_ERRORS[error.code] ?? error.message,
      });
    }

    next(error);
  });
};

const receiveFiles = receive(upload);
const receivePdf = receive(uploadPdf);

/**
 * @openapi
 * /api/documents/extract-text:
 *   post:
 *     tags: [Documents]
 *     summary: Read the text of requirement documents and images
 *     operationId: extractDocumentText
 *     description: |
 *       Upload 1–5 files and get their plain text back. The files are not stored.
 *       Every image read is logged (file name, model, time, tokens, the text read or
 *       why it failed) in the ImageRead table (D-033); the image itself isn't kept.
 *
 *       - **Documents** (PDF, DOCX, Markdown, TXT; up to 20 MB) are read by code
 *         (`readBy: "code"`). A PDF that only contains scanned images returns empty text.
 *       - **Images** (PNG, JPG, WebP; up to 5 MB) are read by a vision AI model
 *         (`readBy: "ai"`): it transcribes the text and describes screens. Diagrams
 *         (flowcharts, swimlanes, state, sequence, ER, class) come back in the text as
 *         `Diagram: <title>` + a fenced ```mermaid block, which Step 1 draws (D-042).
 *         Each image uses one AI request and can take up to a minute. If the AI is
 *         busy or over its limit, that file comes back with empty `text` and an
 *         `error` message; the other files are still returned.
 *       - **PDFs** are read page by page (D-043). Pages with (almost) no text, such as
 *         scans, are read by the vision AI automatically (the first 10 per file);
 *         they appear in `text` under `[Page N — read by AI]`. `pages` lists every
 *         page with a `tag`: `empty`, `picture` or `drawing` pages may need the AI,
 *         which the tester can ask for with `/api/documents/read-pdf-pages`.
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *             required: [files]
 *     responses:
 *       200:
 *         description: The text of each file, in upload order
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/ExtractedDocument'
 *       400:
 *         description: No files, unsupported type, too large, too many, not a valid image, or unreadable file
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post("/extract-text", authenticateToken, receiveFiles, extractText);

/**
 * @openapi
 * /api/documents/read-pdf-pages:
 *   post:
 *     tags: [Documents]
 *     summary: Read chosen pages of a PDF with the vision AI
 *     operationId: readPdfPages
 *     description: |
 *       For pages code can't read well: scans, diagrams, screenshots (D-043). Each
 *       page is cut out as a one-page PDF and read like an image, so diagrams come
 *       back as `Diagram: <title>` + a ```mermaid block (D-042). At most 10 pages,
 *       read 3 at a time; each can take up to a minute. The PDF is not stored (send
 *       it again); every page read is logged in the ImageRead table as
 *       "<file> (page N)". A page the AI couldn't read has empty `text` and an `error`.
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *               pages:
 *                 type: string
 *                 description: Page numbers starting at 1, comma-separated
 *                 example: "2,5"
 *             required: [file, pages]
 *     responses:
 *       200:
 *         description: The text of each page, in the order asked
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PdfPagesRead'
 *       400:
 *         description: No file, not a PDF, damaged or password-protected, or wrong page numbers
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/Error'
 *       401:
 *         $ref: '#/components/responses/Unauthorized'
 *       500:
 *         $ref: '#/components/responses/ServerError'
 */
router.post("/read-pdf-pages", authenticateToken, receivePdf, readPdfPages);

export default router;
