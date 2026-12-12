import path from "node:path";
import mammoth from "mammoth";
import { extractText, getDocumentProxy, getResolvedPDFJS } from "unpdf";
import { readRequirementImage } from "../ai/index.js";

// Turns an uploaded requirement file into plain text.
//   documents (PDF, DOCX, MD, TXT) → read by code
//   images (PNG, JPG, WebP)        → read by a vision AI model (D-027)
// Nothing is stored: the text goes back to the page, into the requirement details.

export const DOCUMENT_EXTENSIONS = [".pdf", ".docx", ".md", ".markdown", ".txt"];
export const IMAGE_TYPES = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
export const SUPPORTED_EXTENSIONS = [...DOCUMENT_EXTENSIONS, ...Object.keys(IMAGE_TYPES)];
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
// Images are smaller: the whole image is sent to the AI
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES = 5;

export const isImageFile = (fileName) =>
  Object.hasOwn(IMAGE_TYPES, path.extname(fileName).toLowerCase());

// A problem with the file itself (wrong type, broken file) → HTTP 400
export class DocumentError extends Error {
  constructor(message, { cause } = {}) {
    super(message, { cause });
    this.name = "DocumentError";
  }
}

// ---------------------------------------------------------------------------
// PDF, page by page (D-043)
// ---------------------------------------------------------------------------
// Code reads every page. Each page also gets a tag saying whether the AI should
// look at it:
//   "empty"   — (almost) no text layer, e.g. a scan → read by the AI automatically
//   "picture" — has an image of at least 100×100 px  → suggested to the tester
//   "drawing" — many drawn lines/shapes              → suggested to the tester
//   null      — normal text page
// Pictures and drawings are only suggested: a table's lines look like a drawing
// and a photo may not matter, so the tester decides what is worth paying for.
export const PDF_MIN_TEXT_CHARS = 20;
export const PDF_MIN_PICTURE_PX = 100;
export const PDF_MIN_DRAWING_PATHS = 40;
const PREVIEW_CHARS = 60;

// The same tidy-up unpdf applied when it merged all pages (before D-043)
const normalizePdfText = (text) =>
  text.replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n");

const countLettersAndDigits = (text) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

async function pageTag(page, text, OPS) {
  if (countLettersAndDigits(text) < PDF_MIN_TEXT_CHARS) {
    return "empty";
  }

  const { fnArray, argsArray } = await page.getOperatorList();
  const imageOps = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject]);
  let paths = 0;

  for (let index = 0; index < fnArray.length; index++) {
    if (imageOps.has(fnArray[index])) {
      // pdf.js gives [id, width, height] for an image; small ones are logos and icons
      const [, width, height] = argsArray[index] ?? [];

      if (width >= PDF_MIN_PICTURE_PX && height >= PDF_MIN_PICTURE_PX) {
        return "picture";
      }
    } else if (fnArray[index] === OPS.constructPath) {
      paths++;
    }
  }

  return paths >= PDF_MIN_DRAWING_PATHS ? "drawing" : null;
}

// → [{ number, text, tag, preview }], number starting at 1
export async function readPdfPages(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));

  try {
    const { text: texts } = await extractText(pdf, { mergePages: false });
    const { OPS } = await getResolvedPDFJS();

    return await Promise.all(
      texts.map(async (raw, index) => {
        const text = cleanText(normalizePdfText(raw));

        return {
          number: index + 1,
          text,
          tag: await pageTag(await pdf.getPage(index + 1), text, OPS),
          preview: text.replace(/\s+/g, " ").slice(0, PREVIEW_CHARS),
        };
      })
    );
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export const pdfPageLabel = (number) => `[Page ${number} — read by AI]`;

// The pages as one text, with a blank line between pages. A page read by the AI
// (readBy "ai") stands in its place under "[Page N — read by AI]"; empty pages are
// left out. The page builds the same text in frontend/src/utils/pdfPages.ts.
export function pdfPagesText(pages) {
  return cleanText(
    pages
      .map((page) => (page.readBy === "ai" ? `${pdfPageLabel(page.number)}\n${page.text}` : page.text))
      .filter((part) => part.trim() !== "")
      .join("\n\n")
  );
}

async function pdfToText(buffer) {
  return pdfPagesText(await readPdfPages(buffer));
}

async function docxToText(buffer) {
  const { value } = await mammoth.extractRawText({ buffer });

  return value;
}

// Tidy up extracted text: unify line endings, trim line ends, max one blank line
export function cleanText(text) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// fileName: the original file name (its extension decides how it's read)
// buffer:   the file's bytes
export async function extractDocumentText(fileName, buffer) {
  const extension = path.extname(fileName).toLowerCase();

  if (!DOCUMENT_EXTENSIONS.includes(extension)) {
    throw new DocumentError(
      `"${fileName}" isn't a supported file type. Use PDF, DOCX, Markdown, TXT or an image (PNG, JPG, WebP).`
    );
  }

  try {
    let text;

    if (extension === ".pdf") {
      text = await pdfToText(buffer);
    } else if (extension === ".docx") {
      text = await docxToText(buffer);
    } else {
      text = buffer.toString("utf8");
    }

    return cleanText(text);
  } catch (error) {
    throw new DocumentError(`Couldn't read "${fileName}". Is the file damaged?`, {
      cause: error,
    });
  }
}

// The first bytes of each image format, so a renamed non-image is refused
function looksLikeImage(buffer, mimeType) {
  if (mimeType === "image/png") {
    return buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }

  if (mimeType === "image/jpeg") {
    return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  }

  return (
    buffer.subarray(0, 4).toString("latin1") === "RIFF" &&
    buffer.subarray(8, 12).toString("latin1") === "WEBP"
  );
}

// Reads an image with the vision model. A problem with the FILE throws a
// DocumentError (400); an AI problem (busy, quota…) is returned as `error`,
// so the other uploaded files still come back.
// providers: only for tests (see ai/index.js)
export async function readImageText(fileName, buffer, providers) {
  const mimeType = IMAGE_TYPES[path.extname(fileName).toLowerCase()];

  if (!mimeType) {
    throw new DocumentError(`"${fileName}" isn't a PNG, JPG or WebP image.`);
  }

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new DocumentError(
      `"${fileName}" is larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB. Images must be 5 MB or smaller.`
    );
  }

  if (!looksLikeImage(buffer, mimeType)) {
    throw new DocumentError(
      `"${fileName}" isn't a valid ${path.extname(fileName).slice(1).toUpperCase()} image.`
    );
  }

  const started = Date.now();
  const result = await readRequirementImage(
    { fileName, mimeType, base64: buffer.toString("base64") },
    providers
  );
  // For the ImageRead log (D-033): the pipeline result and the wall time
  const run = { ...result, mimeType, size: buffer.length, seconds: (Date.now() - started) / 1000 };

  if (!result.output) {
    return { text: "", error: result.errorMessage ?? "The AI couldn't read this image.", run };
  }

  return { text: imageTextWithDiagrams(result.output), error: null, run };
}

// The reader's answer as one editable text: the transcription, then each diagram
// as a fenced ```mermaid block under "Diagram: <title>", which the page draws (D-042).
export function imageTextWithDiagrams({ text, diagrams = [] }) {
  const blocks = diagrams.map(
    ({ title, mermaid }) =>
      `Diagram: ${title}\n\`\`\`mermaid\n${joinQuotedLines(cleanText(mermaid))}\n\`\`\``
  );

  return cleanText([text, ...blocks].filter((part) => part.trim() !== "").join("\n\n"));
}

// Mermaid doesn't allow a line break inside a quoted label, but a reader may copy
// one from the picture: A1 -- "Getting⏎information" --> A2, or write it as
// "บันทึกข้อมูลคำขอ<br/>งบประมาณ" (both seen with gemini-3.5-flash, 2026-12-11).
// Both are joined like wrapped lines in rule 2 of the reader prompt: without a
// space between Thai letters (Thai has no spaces between words), with one
// otherwise. A line with an unclosed quote is joined to the next, up to 3 times;
// if the quote is still open after that, the lines are left as they were. The
// page does the same when drawing (frontend/src/utils/mermaidBlocks.ts).
const MAX_JOINED_LINES = 3;
const THAI = /[\u0E00-\u0E7F]/;
const hasOpenQuote = (line) => ((line.match(/"/g) ?? []).length % 2) === 1;

const BREAK_TAG = /[ \t]*<br\s*\/?>[ \t]*/gi;
const bothThai = (before, after) => THAI.test(before) && THAI.test(after);

const joinWrapped = (before, after) =>
  bothThai(before.slice(-1), after.charAt(0)) ? before + after : `${before} ${after}`;

// "คำขอ<br/>งบประมาณ" → "คำของบประมาณ", "Getting<br>information" → "Getting information"
const joinBreakTags = (line) =>
  line.replace(BREAK_TAG, (tag, offset, whole) =>
    bothThai(whole.charAt(offset - 1), whole.charAt(offset + tag.length)) ? "" : " "
  );

export function joinQuotedLines(code) {
  const lines = code.split("\n").map(joinBreakTags);
  const result = [];

  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    let joined = 0;

    while (hasOpenQuote(line) && joined < MAX_JOINED_LINES && index + joined + 1 < lines.length) {
      joined++;
      line = joinWrapped(line.trimEnd(), lines[index + joined].trimStart());
    }

    if (hasOpenQuote(line)) {
      result.push(lines[index]);
    } else {
      result.push(line);
      index += joined;
    }
  }

  return result.join("\n");
}
