import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { DocumentError, extractDocumentText, pdfPagesText, readPdfPages } from "../document.service.js";
import {
  isPdfBuffer,
  loadPdf,
  parsePageNumbers,
  readPdfDocument,
  readPdfPagesWithAi,
  splitPage,
} from "../pdf-pages.service.js";
import { createMockProvider } from "../../ai/providers/mock.provider.js";
import { ProviderUnavailableError } from "../../ai/errors.js";

// Hybrid PDF reading (D-043). The test PDFs are built here with pdf-lib.

// A plain grey RGB PNG of the given size
function png(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes) => {
    let c = 0xffffffff;
    for (const byte of bytes) c = table[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  const rows = Buffer.alloc((width * 3 + 1) * height, 200);
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0; // filter byte

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const LONG = "Users must be able to reset their password via an email link.";

// pages: "text" | "empty" | "picture" | "logo" | "drawing" | "table"
async function makePdf(pages) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  for (const [index, kind] of pages.entries()) {
    const page = pdf.addPage();
    const write = (text, y = 720) => page.drawText(text, { x: 72, y, font, size: 11 });

    if (kind === "text") write(`Page ${index + 1}: ${LONG}`);
    if (kind === "picture") {
      write(`Figure on page ${index + 1}: the reset flow.`);
      page.drawImage(await pdf.embedPng(png(200, 150)), { x: 72, y: 400, width: 200, height: 150 });
    }
    if (kind === "logo") {
      write(LONG);
      page.drawImage(await pdf.embedPng(png(20, 20)), { x: 72, y: 740, width: 20, height: 20 });
    }
    if (kind === "drawing") {
      write("Diagram: login flow with many arrows.");
      for (let i = 0; i < 45; i++) page.drawLine({ start: { x: 72, y: 100 + i * 12 }, end: { x: 400, y: 100 + i * 12 } });
    }
    if (kind === "table") {
      write(LONG);
      for (let i = 0; i < 10; i++) page.drawLine({ start: { x: 72, y: 100 + i * 12 }, end: { x: 400, y: 100 + i * 12 } });
    }
  }

  return Buffer.from(await pdf.save());
}

const mock = (failMode = "never") => ({
  vision: createMockProvider({ role: "vision", failMode }),
  validator: createMockProvider({ role: "validator", failMode }),
});

test("each PDF page gets its text and a tag: empty, picture, drawing or none", async () => {
  const pages = await readPdfPages(await makePdf(["text", "empty", "picture", "logo", "drawing", "table"]));

  assert.deepEqual(
    pages.map(({ number, tag }) => [number, tag]),
    [[1, null], [2, "empty"], [3, "picture"], [4, null], [5, "drawing"], [6, null]]
  );
  assert.equal(pages[0].text, `Page 1: ${LONG}`);
  assert.equal(pages[1].text, "");
  // The preview is the start of the page, for the page chooser
  assert.equal(pages[0].preview, `Page 1: ${LONG}`.slice(0, 60));
});

test("a PDF's text is its pages with a blank line between them; empty pages are left out", async () => {
  const text = await extractDocumentText("spec.pdf", await makePdf(["text", "empty", "text"]));

  assert.equal(text, `Page 1: ${LONG}\n\nPage 3: ${LONG}`);
});

test("pages read by the AI stand in their place under a label", () => {
  const text = pdfPagesText([
    { number: 1, text: "Intro", readBy: "code" },
    { number: 2, text: "Scanned rules", readBy: "ai" },
    { number: 3, text: "", readBy: "code" },
    { number: 4, text: "End", readBy: "code" },
  ]);

  assert.equal(text, "Intro\n\n[Page 2 — read by AI]\nScanned rules\n\nEnd");
});

test("a page is cut out as a one-page PDF", async () => {
  const buffer = await makePdf(["text", "picture", "text"]);
  const single = await splitPage(await loadPdf("spec.pdf", buffer), 2);
  const pages = await readPdfPages(single);

  assert.equal(isPdfBuffer(single), true);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].tag, "picture");
});

test("a damaged PDF can't be opened for page reading", async () => {
  await assert.rejects(loadPdf("bad.pdf", Buffer.from("%PDF-1.4 nothing else")), (error) =>
    error instanceof DocumentError && /Couldn't open "bad\.pdf"/.test(error.message)
  );
  assert.equal(isPdfBuffer(Buffer.from("PK\x03\x04")), false);
});

test("page numbers: 1–10 distinct pages of this PDF", () => {
  assert.deepEqual(parsePageNumbers("2, 5,7", 8), [2, 5, 7]);

  const refused = (value, message) =>
    assert.throws(() => parsePageNumbers(value, 8), (error) => error instanceof DocumentError && message.test(error.message));

  refused("", /at least one page/);
  refused(undefined, /at least one page/);
  refused("0", /"0" isn't a page/);
  refused("9", /"9" isn't a page of this PDF \(it has 8 pages\)/);
  refused("2.5", /"2\.5" isn't a page/);
  refused("abc", /"abc" isn't a page/);
  refused("2,2", /only be chosen once/);
  assert.throws(() => parsePageNumbers("1,2,3,4,5,6,7,8,9,10,11", 20), /at most 10 pages/);
});

test("chosen pages are sent to the vision model as one-page PDFs, and logged one by one", async () => {
  const buffer = await makePdf(["text", "picture", "drawing"]);
  const sent = [];
  const logged = [];
  const providers = mock();
  const generateJson = providers.vision.generateJson;
  providers.vision.generateJson = (request) => {
    sent.push(request);
    return generateJson(request);
  };

  const pages = await readPdfPagesWithAi("spec.pdf", buffer, [3, 2], {
    providers,
    onRead: (page) => logged.push(page.number),
  });

  assert.deepEqual(pages.map((page) => page.number), [3, 2]);
  assert.deepEqual(logged.sort(), [2, 3]);
  for (const page of pages) {
    assert.equal(page.error, null);
    assert.match(page.text, new RegExp(`Mock text read from spec\\.pdf \\(page ${page.number}\\)`));
    assert.match(page.text, /PDF page/);
    // Diagrams come back as Mermaid, as for images (D-042)
    assert.match(page.text, /```mermaid\nflowchart TD/);
    assert.equal(page.run.mimeType, "application/pdf");
  }

  const [image] = sent[0].images;
  assert.equal(image.mimeType, "application/pdf");
  assert.match(image.fileName, /^spec\.pdf \(page \d\)$/);
  assert.equal(isPdfBuffer(Buffer.from(image.base64, "base64")), true);
  assert.match(sent[0].prompt, /Read the attached PDF page "spec\.pdf \(page \d\)"/);
  assert.match(sent[0].prompt, /read only this page/);
});

test("a page the AI can't read gets an error; the other pages still come back", async () => {
  const providers = mock();
  const generateJson = providers.vision.generateJson;
  providers.vision.generateJson = (request) =>
    /page 2/.test(request.prompt)
      ? Promise.reject(new ProviderUnavailableError("The AI service is busy"))
      : generateJson(request);

  const pages = await readPdfPagesWithAi("spec.pdf", await makePdf(["text", "text", "text"]), [1, 2, 3], {
    providers,
  });

  assert.deepEqual(pages.map((page) => page.error === null), [true, false, true]);
  assert.equal(pages[1].text, "");
  assert.match(pages[1].error, /busy/);
});

test("an uploaded PDF: scanned pages are read by the AI automatically, picture pages are only tagged", async () => {
  const logged = [];
  const { text, pages } = await readPdfDocument("spec.pdf", await makePdf(["text", "empty", "picture"]), {
    providers: mock(),
    onRead: (page) => logged.push(page.number),
  });

  assert.deepEqual(logged, [2]);
  assert.deepEqual(
    pages.map(({ number, tag, readBy }) => [number, tag, readBy]),
    [[1, null, "code"], [2, "empty", "ai"], [3, "picture", "code"]]
  );
  assert.match(text, /^Page 1: .+\n\n\[Page 2 — read by AI\]\nMock text read from spec\.pdf \(page 2\)/s);
  assert.match(text, /Figure on page 3/);
});

test("an uploaded text-only PDF doesn't call the AI", async () => {
  const providers = mock();
  providers.vision.generateJson = () => assert.fail("the AI was called");

  const { text, pages } = await readPdfDocument("spec.pdf", await makePdf(["text", "text"]), { providers });

  assert.equal(text, `Page 1: ${LONG}\n\nPage 2: ${LONG}`);
  assert.deepEqual(pages.map((page) => page.readBy), ["code", "code"]);
});

test("at most 10 scanned pages are read automatically; a failed one keeps its error", async () => {
  const read = [];
  const providers = mock();
  const generateJson = providers.vision.generateJson;
  providers.vision.generateJson = (request) => {
    read.push(request.images[0].fileName);
    return /page 3\)/.test(request.prompt)
      ? Promise.reject(new ProviderUnavailableError("The AI service is busy"))
      : generateJson(request);
  };

  const { pages } = await readPdfDocument("scan.pdf", await makePdf(Array(12).fill("empty")), { providers });

  assert.equal(new Set(read).size, 10);
  assert.deepEqual(
    pages.map((page) => page.readBy),
    [...Array(2).fill("ai"), "code", ...Array(7).fill("ai"), "code", "code"]
  );
  assert.match(pages[2].error, /busy/);
  assert.equal(pages[11].error, null);
});
