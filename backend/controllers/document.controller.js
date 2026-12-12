import {
  DocumentError,
  extractDocumentText,
  isImageFile,
  readImageText,
} from "../services/document.service.js";
import { recordImageRead } from "../services/image-read.service.js";
import {
  isPdfBuffer,
  loadPdf as loadPdfDocument,
  parsePageNumbers,
  pdfPageName,
  readPdfDocument,
  readPdfPagesWithAi,
} from "../services/pdf-pages.service.js";
import { originalName } from "./upload-names.js";

// Logs one AI page read like an image read (D-033); a page too large to send has no run
const logPage = (user, fileName) => async ({ number, text, run }) => {
  if (run) {
    await recordImageRead(user, { fileName: pdfPageName(fileName, number), text, run });
  }
};

export async function extractText(req, res) {
  try {
    const files = req.files ?? [];

    if (files.length === 0) {
      return res.status(400).json({
        message: "Attach at least one file (field name: files)",
      });
    }

    // In parallel: reading an image with the AI can take up to a minute
    const documents = await Promise.all(
      files.map(async (file) => {
        const fileName = originalName(file);

        if (isImageFile(fileName)) {
          const { text, error, run } = await readImageText(fileName, file.buffer);
          // Logged whether it worked or not (D-033)
          await recordImageRead(req.user, { fileName, text, run });
          return { fileName, size: file.size, text, readBy: "ai", error };
        }

        // PDFs page by page; scanned pages are read by the AI (D-043)
        if (fileName.toLowerCase().endsWith(".pdf")) {
          const { text, pages } = await readPdfDocument(fileName, file.buffer, {
            onRead: logPage(req.user, fileName),
          });
          return { fileName, size: file.size, text, readBy: "code", error: null, pages };
        }

        return {
          fileName,
          size: file.size,
          text: await extractDocumentText(fileName, file.buffer),
          readBy: "code",
          error: null,
        };
      })
    );

    res.json(documents);
  } catch (error) {
    if (error instanceof DocumentError) {
      return res.status(400).json({
        message: error.message,
      });
    }

    console.error("Extract text error:", error);

    res.status(500).json({
      message: "Failed to read the files",
    });
  }
}

// The tester chose pages of a PDF to read with the AI (D-043). The PDF is sent
// again because files are never stored.
export async function readPdfPages(req, res) {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({ message: "Attach the PDF (field name: file)" });
    }

    const fileName = originalName(file);

    if (!isPdfBuffer(file.buffer)) {
      return res.status(400).json({ message: `"${fileName}" isn't a PDF.` });
    }

    const pdf = await loadPdfDocument(fileName, file.buffer);
    const numbers = parsePageNumbers(req.body?.pages, pdf.getPageCount());
    const pages = await readPdfPagesWithAi(fileName, file.buffer, numbers, {
      onRead: logPage(req.user, fileName),
    });

    res.json({
      fileName,
      pages: pages.map(({ number, text, error }) => ({ number, text, error })),
    });
  } catch (error) {
    if (error instanceof DocumentError) {
      return res.status(400).json({ message: error.message });
    }

    console.error("Read PDF pages error:", error);

    res.status(500).json({ message: "Failed to read the PDF pages" });
  }
}
