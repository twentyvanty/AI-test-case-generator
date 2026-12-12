import { PDFDocument } from "pdf-lib";
import { readRequirementImage } from "../ai/index.js";
import {
  DocumentError,
  imageTextWithDiagrams,
  MAX_IMAGE_BYTES,
  pdfPagesText,
  readPdfPages,
} from "./document.service.js";

// Reads single PDF pages with the vision AI (D-043): pages code can't read (scans)
// or that hold a diagram. Each page is cut out as its own one-page PDF and read
// like an image, so it gets the same rules and Mermaid diagrams (D-042).

// At most this many pages per request, and this many AI reads at the same time
export const MAX_AI_PAGES = 10;
const PARALLEL_READS = 3;

const PDF = "application/pdf";

export const isPdfBuffer = (buffer) => buffer.subarray(0, 5).toString("latin1") === "%PDF-";

// The name a page gets in the AI request and in the ImageRead log
export const pdfPageName = (fileName, number) => `${fileName} (page ${number})`;

export async function loadPdf(fileName, buffer) {
  let pdf = null;
  let cause;

  try {
    // Throws for password-protected PDFs too. pdf-lib is lenient: a broken file
    // can "open" and only fail (or have no pages) when its pages are counted.
    pdf = await PDFDocument.load(buffer);
    pdf = pdf.getPageCount() > 0 ? pdf : null;
  } catch (error) {
    pdf = null;
    cause = error;
  }

  if (!pdf) {
    throw new DocumentError(`Couldn't open "${fileName}" to read its pages. Is it damaged or password-protected?`, {
      cause,
    });
  }

  return pdf;
}

// One page of an opened PDF (pdf-lib) as the bytes of a new one-page PDF
export async function splitPage(pdf, number) {
  const single = await PDFDocument.create();
  const [page] = await single.copyPages(pdf, [number - 1]);
  single.addPage(page);

  return Buffer.from(await single.save());
}

// Runs task(item) for every item, at most `limit` at a time; keeps the order
async function mapLimit(items, limit, task) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}

// Reads one page with the AI. Like an image: an AI problem (busy, quota…) comes
// back as `error`, so the other pages still come back.
async function readPage(fileName, pdf, number, providers) {
  const bytes = await splitPage(pdf, number);
  const name = pdfPageName(fileName, number);

  if (bytes.length > MAX_IMAGE_BYTES) {
    return {
      number,
      text: "",
      error: `Page ${number} is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB, too large to read with AI.`,
      run: null,
    };
  }

  const started = Date.now();
  const result = await readRequirementImage(
    { fileName: name, mimeType: PDF, base64: bytes.toString("base64") },
    providers
  );
  // For the ImageRead log (D-033), as for images
  const run = { ...result, mimeType: PDF, size: bytes.length, seconds: (Date.now() - started) / 1000 };

  if (!result.output) {
    return { number, text: "", error: result.errorMessage ?? `The AI couldn't read page ${number}.`, run };
  }

  return { number, text: imageTextWithDiagrams(result.output), error: null, run };
}

// numbers: page numbers starting at 1 (checked by the caller)
// onRead(page): called after each page, e.g. to log it — before all pages are done
// → [{ number, text, error, run }] in the order of `numbers`
export async function readPdfPagesWithAi(fileName, buffer, numbers, { providers, onRead } = {}) {
  const pdf = await loadPdf(fileName, buffer);

  return mapLimit(numbers, PARALLEL_READS, async (number) => {
    const page = await readPage(fileName, pdf, number, providers);
    await onRead?.(page);
    return page;
  });
}

// "2, 5,7" → [2, 5, 7]; throws a DocumentError (400) for anything else
export function parsePageNumbers(value, pageCount) {
  const parts = String(value ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    throw new DocumentError("Choose at least one page to read.");
  }

  if (parts.length > MAX_AI_PAGES) {
    throw new DocumentError(`Read at most ${MAX_AI_PAGES} pages at a time.`);
  }

  const numbers = parts.map(Number);
  const wrong = parts.find((part, index) => {
    const number = numbers[index];
    return !/^\d+$/.test(part) || number < 1 || number > pageCount;
  });

  if (wrong !== undefined) {
    throw new DocumentError(`"${wrong}" isn't a page of this PDF (it has ${pageCount} pages).`);
  }

  if (new Set(numbers).size !== numbers.length) {
    throw new DocumentError("Each page can only be chosen once.");
  }

  return numbers;
}

// An uploaded PDF: every page read by code, then the pages with no text (scans)
// read by the AI automatically — the first MAX_AI_PAGES of them; the tester can
// read the rest with POST /read-pdf-pages.
// → { text, pages: [{ number, tag, preview, readBy, text, error }] }
export async function readPdfDocument(fileName, buffer, { providers, onRead } = {}) {
  let pages;

  try {
    pages = await readPdfPages(buffer);
  } catch (error) {
    throw new DocumentError(`Couldn't read "${fileName}". Is the file damaged?`, { cause: error });
  }

  pages = pages.map((page) => ({ ...page, readBy: "code", error: null }));

  const empty = pages
    .filter((page) => page.tag === "empty")
    .slice(0, MAX_AI_PAGES)
    .map((page) => page.number);

  if (empty.length > 0) {
    const read = await readPdfPagesWithAi(fileName, buffer, empty, { providers, onRead });

    for (const { number, text, error } of read) {
      pages[number - 1] = {
        ...pages[number - 1],
        ...(text ? { readBy: "ai", text } : {}),
        error,
      };
    }
  }

  return { text: pdfPagesText(pages), pages };
}
