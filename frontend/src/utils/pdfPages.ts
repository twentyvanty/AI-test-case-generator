// PDFs are read page by page (D-043): code reads every page, and pages it can't
// read well can be read by the vision AI. These helpers build the PDF's block in
// the requirement details, the same way the backend does (pdfPagesText in
// backend/services/document.service.js).

// empty = no text (read by AI automatically); picture / drawing = may need the AI
export type PdfPageTag = "empty" | "picture" | "drawing" | null;

export type PdfPage = {
  number: number;
  tag: PdfPageTag;
  // The first 60 characters read by code
  preview: string;
  readBy: "code" | "ai";
  text: string;
  // Why the AI couldn't read it
  error: string | null;
};

// One page read by the AI on request
export type PdfPageRead = { number: number; text: string; error: string | null };

export const MAX_AI_PAGES = 10;

export const isPdfFileName = (fileName: string) => fileName.toLowerCase().endsWith(".pdf");

const pageLabel = (number: number) => `[Page ${number} — read by AI]`;

export const aiPageNumbers = (pages: PdfPage[]) =>
  pages.filter((page) => page.readBy === "ai").map((page) => page.number);

// Pages worth reading with the AI that haven't been yet
export const suggestedPages = (pages: PdfPage[]) =>
  pages.filter((page) => page.tag !== null && page.readBy === "code");

function tidy(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The pages as one text: a blank line between pages, AI pages under their label
export function pdfPagesText(pages: PdfPage[]) {
  return tidy(
    pages
      .map((page) => (page.readBy === "ai" ? `${pageLabel(page.number)}\n${page.text}` : page.text))
      .filter((part) => part.trim() !== "")
      .join("\n\n")
  );
}

const pageList = (numbers: number[]) =>
  `${numbers.length === 1 ? "page" : "pages"} ${numbers.join(", ")}`;

// "--- from spec.pdf ---", or "--- from spec.pdf (pages 3, 4 read by AI, please check) ---"
export function pdfBlock(fileName: string, pages: PdfPage[]) {
  const ai = aiPageNumbers(pages);
  const header =
    ai.length > 0
      ? `--- from ${fileName} (${pageList(ai)} read by AI, please check) ---`
      : `--- from ${fileName} ---`;

  return `${header}\n${pdfPagesText(pages)}`;
}

// The pages after an AI read: a page with text now counts as read by the AI
export function withAiPages(pages: PdfPage[], read: PdfPageRead[]): PdfPage[] {
  return pages.map((page) => {
    const result = read.find((item) => item.number === page.number);

    if (!result) {
      return page;
    }

    return result.text
      ? { ...page, readBy: "ai", text: result.text, error: null }
      : { ...page, error: result.error };
  });
}

// When the tester has edited the PDF's block, AI pages go in a block of their own
// so nothing they typed is overwritten
export function aiPagesBlock(fileName: string, read: PdfPageRead[]) {
  const pages = read.filter((item) => item.text);
  const header = `--- from ${fileName}, ${pageList(pages.map((page) => page.number))} (read by AI, please check) ---`;
  const body = pages.map((page) => `${pageLabel(page.number)}\n${page.text}`).join("\n\n");

  return `${header}\n${tidy(body)}`;
}
