# Development log

Newest entries first. Each entry records the goal, what was built, the decisions made (and why), how it was checked, and what's left.

---

## 2026-12-09 — Hybrid PDF reading (D-043, Part B)

**Goal.** Stop losing scanned pages and diagrams in PDFs: code still reads every page, and the vision AI reads only the pages code can't (scans automatically, pictures and drawings when the tester chooses).

**What was built**
- **Per-page reading** (`services/document.service.js`): `readPdfPages` gives each page its text, a 60-character preview and a tag (`empty` / `picture` / `drawing` / none) from pdf.js's operator list; `pdfPagesText` joins pages with a blank line, AI pages under `[Page N — read by AI]`.
- **AI page reading** (`services/pdf-pages.service.js`, `pdf-lib` 1.17.1): `splitPage` cuts one page out; `readPdfPagesWithAi` reads pages with `readRequirementImage` (3 at a time, each logged in `ImageRead`); `readPdfDocument` auto-reads up to 10 empty pages on upload; `parsePageNumbers` checks the chooser's pages (1–10, in range, no duplicates). `loadPdf` refuses broken or password-protected PDFs (pdf-lib alone "opens" some broken files).
- **Providers:** OpenRouter sends a PDF as a `file` part plus the `file-parser` plugin (`native`), only when a PDF is attached; Gemini needed no change. The reader prompt gains "single pages of PDF documents", and a PDF request says to read only that page. The mock says "PDF page".
- **API:** `extract-text` returns `pages` for PDFs; new `POST /api/documents/read-pdf-pages` (OpenAPI updated).
- **Frontend:** `utils/pdfPages.ts` (builds the block exactly like the backend), `PdfPageChooser` (suggested pages first, never pre-ticked, max 10, "Select the suggested pages"), file row badge "AI: p. 2, 3" and a "Read pages with AI" link, `Attachment.blocks` (a PDF can own two blocks), EN/TH strings.

**Decisions.** Scans are read automatically because code gets nothing from them; pictures and drawings are only suggested because tags can't tell a diagram from a table's lines or a logo. Native PDF instead of rendering to PNG: no canvas in Node, and the model also gets the text layer. If the tester edited the PDF's block, AI pages are appended as their own block so nothing typed is overwritten. Page breaks now always give one blank line (small whitespace change for text-only PDFs).

**How it was checked**
- Backend `npm test`: 186 pass. New tests build their PDFs with pdf-lib: page tags, joining, splitting, damaged PDFs, page-number checks, pages sent as one-page PDFs, per-page failure, auto-read limit of 10, the OpenRouter file part/plugin only for PDFs, and the PDF prompt.
- Frontend lint, `tsc`, build; the block helpers were checked against the backend's `pdfPagesText` (same output).
- Browser (headless Chrome, harness with the real `RequirementPage`, the real controllers and the mock AI, no login, no database writes): upload → page 2 read automatically; chooser → page 3 replaced in place and its diagram drawn; edited block → page 4 added as its own block with a note; removing the file removed only the unedited block. EN, TH and phone width.

**First paid check (2026-12-11, `google/gemini-3.5-flash` via OpenRouter).** The ATM book page (Software Testing p. 410) was tagged `drawing`; read with the chooser, the PDF `file` part was accepted and all 13 states, 14 transitions and both guards were correct. The diagram couldn't be drawn: Flash kept the picture's line breaks inside quoted labels (`"Getting⏎information"`), which Mermaid rejects, and the per-line `<`/`>` escaping then also escaped `-->` on the second line. Fixed in code, not in the prompt: a line with an unclosed quote is joined to the next with a space (up to 3 lines), both when a read is saved (`joinQuotedLines`, backend) and when drawing (`mermaidBlocks.ts`), so saved text and hand edits draw too. Carbon had written each label on one line.

The labels then drew clipped in the tester's browser ("Alph" for "Alpha"): Mermaid's HTML label boxes were measured too small. Fixed by drawing labels as SVG text (`htmlLabels: false`), which is also safer.

**Second paid check: a scanned page.** The Thai swimlane PNG exported to a one-page PDF (image only) was tagged `empty` and read automatically on upload (11.2 s; the ATM page took 12.1 s, ≈ 3× faster than Carbon). Boxes, end circle, all 6 arrows (dashed one included) and the 3 lanes were exact, but Flash dropped the pool title and the four phase columns that Carbon kept, and wrote line breaks in labels as `<br/>`. `joinQuotedLines` now also joins `<br>` tags, and joins wrapped Thai without a space (as rule 2 of the reader prompt does), both in the backend and when drawing.

**Left.** Results in the AI Test Log (Test 19).

---

## 2026-12-09 — Diagrams in requirement images read as Mermaid (D-042, Part A)

**Goal.** Make diagrams read from images easy to check: instead of a prose description, the reader writes each diagram as Mermaid code, and Step 1 draws it so the tester can compare it with the original. Built on `feature/diagram-reading`; Part B (hybrid PDF reading, D-043) follows.

**What was built**
- **Reader answer** `{ text, diagrams: [{ title, mermaid }] }` (`ai/schemas.js`; `text` may be empty when the image is only a diagram, but not both). `MERMAID_DIAGRAM_TYPES` lists the allowed first lines.
- **Prompt** (`ai/prompts/readImage.js`): tables as Markdown tables; flowcharts, swimlanes (subgraph per lane), state, sequence, ER and class diagrams as Mermaid with ASCII IDs, quoted exact labels, arrow labels kept, nothing added; diagram labels not repeated in `text`; UI screens still in prose. Two generic examples (not from the test images).
- **Code check** (`checks/structure.js`, `IMAGE_TEXT`): each diagram must start with an allowed type and have content; a failure is retried with the named issue.
- **Into the details** (`services/document.service.js → imageTextWithDiagrams`): the text, then `Diagram: <title>` + a fenced `mermaid` block per diagram. Same text in the `ImageRead` log; no DB or API change.
- **AI steps** (`prompts/shared.js → requirementBlock`): one sentence about Mermaid blocks, only when the requirement contains one.
- **Mock reader** returns a small flowchart, so the preview can be tried without real AI.
- **Frontend:** `DiagramPreview` under the details draws every `mermaid` block (Mermaid 11.17.2 pinned, loaded with a dynamic import, `securityLevel: "strict"`, app font and colours), redraws 0.5 s after typing stops, shows Mermaid's error for broken code; `utils/mermaidBlocks.ts` finds the blocks and their `Diagram:` titles. EN + TH texts.

**How it was checked**
- `npm test`: 173 pass (new: prompt rules, schema with diagrams / limits, the Mermaid first-line check and its retry, the text + fenced block format, the Mermaid note only when a block is present).
- Frontend `lint`, `tsc` and `build` pass; Mermaid is in its own lazily loaded chunks (the main bundle only has the dynamic import).
- First paid read (ATM statechart, Gemini 4 Carbon): all 14 transitions and 13 states correct, the book text transcribed without obeying its "Draw a Statechart…" line. Drawing it showed a bug: Mermaid's HTML sanitiser dropped `<amount]` from the guard `[balance<amount]`. Fixed for drawing only (`utils/mermaidBlocks.ts → toDrawableMermaid`): `<` and `>` inside labels (quoted text, and the text after `:` in transitions and messages) become `#lt;` / `#gt;`; arrows and the details text are untouched.
- Second paid read (Thai budget swimlane): all 6 boxes, the unlabelled end circle and 6 arrows correct (the dashed one as `-.->`, the two identical labels as separate nodes), lanes and phase columns as nested subgraphs, exact Thai. It couldn't be drawn: Mermaid rejects the empty label `A7((""))`. Fixed for drawing only: an empty shape label is drawn as `" "`.
- The preview in a stand-alone page (outside the repo) with the real component, styles and texts: an English flowchart, a Thai state diagram, a Thai swimlane, a sequence diagram and a broken diagram, in EN and TH. Editing a label redraws it; fixing the broken code draws it. The full upload flow wasn't clicked through because the local MySQL wasn't running; it's covered by the backend tests with the mock reader.

**Left**
- Paid check by the team: a Thai swimlane image, a state-diagram image, a UI screenshot.
- Part B: hybrid PDF reading (D-043).

---

## 2026-11-16 — Test-case batches of 12 (D-041)

**Goal.** Fewer batches on the paid models, so the shared context (requirement, plan, rules) is resent less often.

**What was changed**
- `MAX_CASES_PER_BATCH` 8 → 12 (`services/test-case-rows.js`), and the frontend's time estimate (`services/requirements.ts`). Comments, the OpenAPI text ("usually 3–4 scenarios"), `ai-providers.md` and `architecture.md` updated; D-030 points to D-041.
- Measured first: the slowest paid batch of 8 took 54.7 s (Terra Pro, Thai), the average 27.5 s; each batch resent about 12,000 generator and 7,000 validator input tokens (Test 17).

**How it was checked**
- `npm test`: 167 pass (the batching test now uses 12: 3, 3, 4 + 3, 3, 4 + 3, 3; exactly 12 fits; 13 goes alone; the old limit still works when passed in).
- `batch-check.mjs` with the mock AI: 10 scenarios × 3 cases → 3 batches of 4, 4 and 2 scenarios, saved in order, TC numbers continuous; with `MOCK_FAIL_MODE=busy` it stops after the first pair and saves nothing.
- Frontend `tsc` and `lint` pass. To be confirmed with one paid run of a large requirement.

---

## 2026-11-15 — Slice 6d-2b: Finalized versions and printing (Step 5) · Slice 6 done

**Goal.** Let the tester open any finalized version of the report and print or save the report as a PDF (D-040). Last part of Slice 6.

**What was built**
- **Version picker** ("Show: Live report / Version 2 · date · verdict…"), shown only once the report has been finalized. A version opens its saved snapshot (`GET …/report/versions/:version`, `services/report.ts → getReportVersion`) in the same `ReportView`, read-only: a banner "Finalized version N · date · verdict · read-only" with "Back to the live report", its own conclusion as text (`report/ConclusionText`), no Finalize, no links to fix risks, no CSV buttons (they're for the live report).
- **Print / Save as PDF** (`window.print()`): prints whatever is open. On paper the top menu, sidebar, back link, page header, step tabs, picker, buttons and banners are hidden (`print:hidden`; the layout grid becomes a single column), a print-only line names "Live report" or "Version N, finalized date" and the print date, the live conclusion prints as text instead of a text box, and everything folded or cut short is shown (from the small fixes). `index.css` print rules: 14 mm margins, white page, colours kept, report sections not split where avoidable.
- EN + TH texts.

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check (423 keys, none missing).
- Browser check (`ui-check6d2b.mjs`: headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099; all removed afterwards): 18 checks. They covered no picker before the first finalize; the picker's options; version 1 with its own Not ready verdict and conclusion, read-only (no Finalize, no text box, no fix links, no CSV, Print shown); the print layout (menus, sidebar, step tabs and picker hidden, print header naming version 1); back to live (Ready, its own conclusion, the "changed" banner); printing the live report (print header, the conclusion as text, the banner not printed); the Thai picker; and no sideways scrolling at phone width.
- Two real A4 PDFs made by headless Chrome (version 1 and the live report): 3 pages each, with the right verdict and conclusion and none of the menu, sidebar or button texts.

---

## 2026-11-15 — Slice 6d-2a: Conclusion and Finalize (Step 5)

**Goal.** Let the tester write a conclusion and finalize the report on the page (backend from 6c-2, D-040). 6d-2 was split: 6d-2a is the conclusion and Finalize; 6d-2b adds viewing earlier versions and printing.

**What was built**
- `report/ReportConclusion`: the conclusion box at the end of the report. Its placeholder asks for what ISO/IEC/IEEE 29119-3 and ISTQB put in a completion report that the app can't fill in itself: the assessment, anything that blocked testing, and lessons learned. It saves itself 1 second after typing stops ("Saving…" / "Saved"; only the newest save's answer is used; a save still waiting is sent when the tester leaves the step).
- **Finalize report:** when the verdict is Ready it finalizes at once; when Not ready a dialog, "Finalize with open risks?", lists the same reasons as the report (`verdictReasonText` in `reportLabels`, shared) with Cancel / Finalize anyway. The conclusion on screen goes with the request. Afterwards: "Finalized as version N", "Last finalized: version N · date · verdict", and the status badge becomes Reported. A 409 during a generation shows "Still generating…", not an error.
- "Changed since version N was finalized (date). Finalize again to save the current results." above the report when the content or the conclusion changed since the last version.
- `services/report.ts`: `saveConclusion`, `finalizeReport`. EN + TH texts.
- D-040 gained a note on how the report was adapted from ISO/IEC/IEEE 29119-3 and ISTQB.

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check (411 keys, none missing).
- Browser check (`ui-check6d2a.mjs`: headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099; all removed afterwards): 18 checks. They covered the placeholder, "Not finalized yet" with no banner, auto-save kept after a reload, the Not ready dialog listing the reasons, Cancel saving nothing, version 1 with "Not ready" and the Reported badge, no banner right after finalizing or after a reload, the banner after editing the conclusion and after results changed, Ready finalizing directly as version 2 with both versions kept, finalize during a generation showing "Still generating…", the Thai texts, and no sideways scrolling at phone width.

---

## 2026-11-15 — Small fixes: "Show more" in the report, clearer AI notes

**Goal.** Two things found while using the app: the report's long sections flooded the page on real runs (11–19 scenarios, 20–40 test cases), and the AI notes' headings didn't match their content: "Missing from your scenarios" held a note about a scenario going *beyond* the requirement, and one hint showed as the raw key `review.hint.scenarios.coverage`.

**What was changed**
- **Report (Step 5):**
  - **Results by scenario** shows 6 scenarios, then "Show all N scenarios" / "Show less" (`CoverageReport` gained a `limit`; the totals always count every scenario).
  - **Traceability** shows 6 scenarios, then "Show all", and 5 test cases per scenario, then "Show N more test cases". Failed cases and cases with defects are always shown.
  - **Risks to confirm:** "+N more" after a long code list is a link that shows the whole list.
  - `utils/usePrinting` (the browser's `beforeprint` / `afterprint`): while printing or saving as PDF, everything is shown and every scenario is opened.
- **AI notes (Steps 2 and 3):**
  - Headings named after what was checked, not a conclusion: "About the requirement", "About the technique", "Other" (EN + TH). A requirement note can mean something is missing or that an item goes beyond the requirement.
  - The missing hint was written, and the requirement hints now cover both directions ("Add a scenario if something is missing, or edit the scenario named if it goes beyond the requirement"). "Add a scenario for this" stays.
  - `ReviewNote` no longer builds text keys from parts: every key is written out in a table.
- **i18n check** (`test-scripts/i18n-check.mjs`): also checks key-like strings kept in tables and passed to `t()` later. Shown on a copy of the source: removing one hint text is now reported as missing.

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check (396 keys, none missing).
- Browser check (`ui-check-fixes.mjs`: headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099; all removed afterwards; a warning was added to the test run's saved checks because the mock never writes one): 19 checks. They covered the new heading and hint with no raw key, "Add a scenario for this" still there, results 6 → all 9 → 6 with the totals unchanged, traceability 6 → 9 scenarios, a failed 6th case shown while the limit is 5, "Show 1 more", the "+39 more" risk link, printing showing all 9 scenarios open and all 48 cases, and the Thai heading.

---

## 2026-11-15 — Slice 6d-1: The report page (Step 5)

**Goal.** Show the live test completion report (D-040) in Step 5. 6d was split: 6d-1 shows the report, 6d-2 adds the conclusion, Finalize, versions and printing.

**What was built**
- `services/report.ts`: the report types and `getReport`.
- `components/report/`: `ReportView` (header; suggested verdict with its reasons and the rule; the key numbers), `ReportRisks` (one line per risk with its TC / SC codes and a button to Step 3 or Step 2), results by scenario (the existing coverage card), `ReportTraceability` (scenario → cases with status badges → defects; folded when there are more than 6 scenarios), `ReportDefects` (severity × status table, not linked, on deleted cases) and `ReportAi` (runs, attempts, first-try passes, needed review, models, tokens). `ReportView` takes any report data, so 6d-2 can draw a finalized version with it.
- `ReportStep` loads the report each time the step opens. Downloads: a new **report CSV** (`utils/reportExport.ts`: header, summary, verdict, risks, then one row per test case with its scenario, status and defects; in the interface language; Excel-safe), plus the coverage CSV and test case table as before.
- EN + TH texts for every code (verdict, reasons, risks, sections). The old "Download report" / "Coverage & traceability report" texts were removed (no longer used).

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check (372 keys, none missing).
- Browser check (`ui-check6d1.mjs`: headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099; all removed afterwards): 17 checks. They covered Not ready with every case not run, the risk link opening Step 3, failures with an open Critical defect, each risk (failure without a defect, a scenario added afterwards shown as out of date, an assumed rule), DEF-1 under its case in the traceability, the defect table, the AI info, the results card, the report CSV (name, BOM, verdict, defects), Ready after fixing and retesting, the Thai report, and no sideways scrolling at phone width.
- Found by the phone screenshot and fixed: long scenario titles were squeezed beside their details in the traceability; the title now keeps at least 12rem and the details wrap below. The defect table scrolls sideways inside its card on a phone.

---

## 2026-11-15 — Slice 6c-2: Finalize the report (backend)

**Goal.** Let the tester write a conclusion and finalize the report: a saved version they can show later, the status REPORTED, and a note when things change afterwards (D-040).

**What was built**
- Migration `add_test_reports`: `TestReport` (requirement, version, verdict, withOpenRisks, conclusion, snapshot, fingerprint, finalizedAt; unique per requirement + version; deleted with the requirement), the `ReportVerdict` enum, and `Requirement.reportConclusion`. Prisma named it with the current time, which sorted before the guard migration's hand-picked `…120000` name, so it was renamed to `20261115120100_add_test_reports` (and its row in `_prisma_migrations` updated) to keep creation order.
- `reportFingerprint` in `report-builder.js`: SHA-256 of the report without its date and AI info.
- `report.service.js`: `getReport` now adds the draft conclusion, the latest finalized version, every version and `changedSinceFinalized`; `saveConclusion`; `finalizeReport` (409 with no test cases, during a generation, or NOT_READY without `acceptOpenRisks`; next version with a retry on a clash; REPORTED); `getReportVersion`.
- `dto/report/report.dto.js`, the controller, and the routes `PATCH …/report`, `POST …/report/finalize`, `GET …/report/versions/:version`, with `@openapi`.
- **Bug fix:** a scenario draft set SCENARIOS_READY even when test cases existed, so "Generate more" after test cases locked steps 3–5 (seen in the guard check's screenshot). It now calls `refreshStatus`.

**How it was checked**
- `npm test`: 167 pass (new: the fingerprint ignores the date and tokens but not a status or a new defect; the two DTOs).
- `finalize-check.mjs` (real services, mock AI, temporary user): 21 checks. They covered finalize refused without test cases, "Generate more" keeping CASES_READY and REPORTED, the draft conclusion, NOT_READY refused without acceptance and nothing saved, version 1 with its conclusion, REPORTED, a later GET unchanged, case statuses changing the report, version 2 READY with both versions listed and version 1's snapshot unchanged, an unknown version, an edited conclusion counting as a change, finalize during a generation refused, and all test cases deleted dropping the status with both versions kept.
- Migration: the database and a fresh replay match the schema. The new endpoints answer 401 without a token. Redocly lint: valid.

---

## 2026-11-15 — Slice 6c-1: Live test completion report (backend)

**Goal.** The data for the full Step 5 report (D-040), built live. 6c was split: 6c-1 is the live report (no database change), 6c-2 adds the conclusion, finalizing with a snapshot and REPORTED.

**What was built**
- `services/report-builder.js` (pure): `buildReport` with the header (REQ, title, project, tester, techniques, when the cases were generated), summary (Pass / Fail / Not run, pass rate, executed rate, open and resolved defects, suggested verdict), results per scenario, traceability (scenario → test cases → linked defects), defects by severity × status (every cell), risks to confirm and AI info. Helpers `suggestVerdict`, `findRisks`, `hasUnreviewedNotes`, `defectMatrix`, `aiSummary`.
- `services/report.service.js`: loads the requirement's scenarios, test cases, defects and the AI runs behind them (plus the test-data plan runs of the same clicks, for tokens). `GET /api/projects/:projectId/requirements/:number/report` (`routes/report.routes.js`, `controllers/report.controller.js`), with `@openapi` and the `TestReport` schema (new Swagger tag "Report").

**How it was checked**
- `npm test`: 164 pass (8 new: READY and each NOT_READY reason, every risk, out of date vs not, unreviewed notes, the defect table, AI totals, a whole report).
- `report-check.mjs` (real services, mock AI, temporary users): 17 checks. They covered an empty requirement, the generated cases all not run, fails with and without a defect, an open Critical blocking READY, then READY once fixed with only a Minor open, a scenario added afterwards shown as out of date, an assumed-rule case, the traceability link, and another user getting nothing.
- `GET …/report` without a token → 401. The report built on the eleventh try (REQ-0015) from the real database: 20 cases not run, 3 unreviewed AI-note runs, 4 "Assumed rule" cases, 4 runs / 8 attempts, about 134k input and 65k output tokens.
- Redocly lint: valid (the 2 warnings were there before: no license, localhost server).

---

## 2026-11-15 — Generation guard (D-039)

**Goal.** Make a refresh during an AI generation safe. The server always finished the run, but the page didn't know, and a second click could run the AI twice: duplicate test cases, possibly duplicate TC numbers, and lost test-data plan records. Also, never serve mock AI output in production.

**What was built**
- Migration `add_generation_guard`: `Requirement.generatingKind` / `generatingSince`, and `@@unique([requirementId, number])` on TestCase in place of the plain index. No duplicates existed beforehand (checked). Prisma's generated SQL re-added the wrong foreign key after dropping TestCase's (the same bug as in `add_priority_and_soft_delete`), so the migration re-adds `TestCase_requirementId_fkey` by hand. `migrate dev` couldn't create it here (it asks to confirm the unique rule), so the SQL came from `migrate diff` against a temporary shadow database.
- `services/generation-lock.js`: claim (one `updateMany` that matches only without a fresh mark), release (only the run's own mark), `withGenerationLock` (always releases), `activeGeneration` (null after 15 minutes). `draftScenariosFor` and `generateTestCasesFor` run inside it and read their data after the claim; the test-case flow reads the requirement again so its test-data plan is current.
- The requirement detail returns `generating`. OpenAPI updated (detail, both generation endpoints).
- `assertRealProvidersInProduction` in `ai/providers/index.js`, called by `server.js`: with `NODE_ENV=production` the backend exits with a clear message if any role would be the mock. `MOCK_DELAY_MS` makes the mock generator slow (`.env.example`, `ai-providers.md`).
- Frontend: `GenerationRunning` ("Still generating scenarios / test cases… (started 2 min ago)", checks every 5 s, then shows the results and "The generation has finished"). Shown on every step while `generating` is set. A 409 from a generate click reloads the detail and shows this state instead of an error when another run is the reason. Generate more, redraft, history, generate test cases and Step 1's draft wait; editing, adding and deleting scenarios don't. EN + TH.

**How it was checked**
- Backend `npm test`: 156 pass (4 new lock tests with a fake database: second claim refused, stale mark ignored and taken over without the old run clearing the new one, release after success and crash, a waiting second run never starts; plus the production check and the mock delay).
- `guard-check.mjs` (real services, mock AI with a 400 ms delay, temporary user): 14 checks. They covered a draft in progress shown in the detail, a second draft and a test-case run during it refused, two test-case generations at once giving one run and one 409 with no duplicate cases or numbers, the mark cleared after success and after a refused run, a stale mark ignored and taken over, and the database refusing a duplicate TC number.
- Migration: the database and a fresh replay of all migrations both match the schema (empty diffs).
- Browser check (`ui-check-guard.mjs`: headless Chrome, a temporary Keycloak user, a test backend on port 5099 with a 6 s mock delay; all removed afterwards): 15 checks. They covered a refresh during a scenario draft and during test-case generation (banner shown, the right buttons disabled, adding a scenario still allowed, results appearing by themselves), a click refused with 409 showing the banner and not an error, and the Thai text.
- `NODE_ENV=production` with the mock: the backend exits (code 1) with the message.
- Frontend `tsc`, `lint`, `build` and the i18n check pass.

---

## 2026-11-15 — Slice 6b-2: Defect screenshots (UI)

**Goal.** Attach, view and remove up to 3 screenshots per defect in the Step 3 defect report, on the backend from 6a-2 (D-037). Frontend only.

**What was built**
- `DefectForm`: a "Screenshots (optional)" field with the mock-up's hint, an "Attach image" button (hidden at 3), a preview per image with a remove (×) button, and the saved screenshots when editing. The browser checks each picked file first (PNG / JPG / WebP, ≤ 5 MB, 3 in total) and shows the mock-up's message for the first problem; the other files are still added. The backend checks again, by content.
- Saving: the defect first (a new one needs its DEF number), then removals, then uploads, so the 3-image limit counts the final set. An edit that only changes screenshots now saves instead of closing as "nothing changed". If a screenshot step fails, the defect stays saved and the card says "DEF-3 was saved, but its screenshots weren't: … Edit it to try again."
- `DefectReport`: thumbnails under each defect's name; a click opens the image full size (`ImageViewer`) with its file name and Close.
- `DefectImages.tsx`: the image endpoint needs the login token, which a plain `<img src>` can't send, so each image is downloaded with it (`requestBlob` in `services/http.ts`) and shown from an object URL, released when it leaves the screen. Picked files get their preview URL when picked, released on remove or when the form closes.
- `services/defects.ts`: upload, delete and fetch a screenshot, and the limits. `Modal` gained a `size="lg"`.
- EN + TH texts from the mock-up, with GIF left out of the hint (the backend refuses GIF), plus messages for a screenshot that can't be loaded or saved.
- The CSV's Images column already lists the file names (from 6b-1), so it was kept that way rather than changed to a count.

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check (309 keys, none missing) pass.
- A browser check (`ui-check6b2.mjs`: headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099 with a temporary upload folder; all removed afterwards): 21 checks. They covered two real PNGs attached to a new defect (one with a Thai file name), thumbnails loaded with the token, the full-size viewer, the image URL refused without login (401), the edit form showing saved screenshots, a GIF, a file over 5 MB and a 4th image each refused with its message, "Attach image" hidden at 3, a removal saved with no other change (file gone from the server, 404), the result after reload, the CSV file names, and the Thai labels and message. Screenshots compared with the mock-up.

---

## 2026-11-14 — Exit sentence removed: use-case prompt back to version A (D-038)

**Goal.** The soft exit sentence from the previous entry over-expanded with GPT-6.1 Terra Pro + Gemini 4 Carbon (tenth try): "tested in the main places it can occur" became the main stages of each flow, 8 exit and 5 cancel cases (the book has 4 + 2), 40 estimated cases against 30 in the first run with the same models. The strong models covered every exit without any sentence (runs 1–3).

**What was changed**
- `techniques.js`: the sentence removed. The use-case guidance is version A (commit `ecee711`) plus only the D-034 split (scenarios without made-up data, test cases with concrete data). The validator was already back to version A.
- `prompts.test.js`: the test now checks that the use-case guidance has no exit / "at any point" rule.
- D-038 updated (title, decision and the principle: prompts are written for capable models).

**How it was checked:** `npm test`: 150 pass. To be confirmed with one paid run (the user runs it).

---

## 2026-11-14 — "Exit at any point" softened (D-038)

**Goal.** Stop a strict validator from blowing up the exit scenario. In the eighth try (Meta Muse Ember + GPT-6.1 Terra Pro), the validator failed the scenarios because "exit" didn't name the alternative flows it can interrupt, and the retry estimated 14 exit cases (the book has 4).

**What was changed**
- `prompts/validate.js`: the use-case compliance check is back to "the main flow plus alternative and exception flows" (the "must name every flow it can interrupt" fail condition from D-036 removed).
- `techniques.js`: the use-case guidance says "A flow that can happen at any point (e.g. exit, cancel, timeout) should be tested in the main places it can occur" instead of "names every flow it can interrupt and estimates one case per flow".
- The rest of D-036 is unchanged.

**How it was checked:** `npm test`: 150 pass (the D-036 interrupting-flow test replaced by one for the soft hint, for both the scenario and the test-case validator). The real check is one paid run (the user runs it).

---

## 2026-11-14 — AI notes name the real scenario codes

**Goal.** The "AI notes to check" in Step 3 named scenarios as "S7" or "S1 to S4". Those are the keys of one AI request: each test-case batch numbers its scenarios from S1 again, so "S1" in two notes could mean SC-01 and SC-06. A tester couldn't match them to the screen. Found in a real run (AI Test Log, Test 10).

**What was built**
- `withScenarioCodes` in `services/test-case-rows.js`: replaces each key of the batch with the scenario's real code (S7 → SC-14) in every note of the validation (final result and each attempt). Text that isn't a key of that batch (e.g. "S9" in a 7-scenario batch, or test data like "SC001") stays as it is.
- `saveBatch` applies it before saving the run, so the notes are stored with the real codes. The prompts and the keys the AI uses are unchanged, so no new real-AI run is needed.
- Runs saved before this change keep their old "S" notes.

**How it was checked**
- A new unit test (keys, ranges, quoted keys, keys not in the batch, test-data codes, attempts, no validation). Backend tests: 150 pass.

---

## 2026-11-14 — Slice 6b-1: Defect report under Step 3

**Goal.** The defect UI from the final mock-up, under the test-case table. Screenshots in the form and table are part 6b-2.

**What was built**
- `DefectReport`: "Defect report" card with "Download defects" and "+ Add defect", the summary ("3 defects · 2 still open"; open = Open or In progress), the empty state, and the table (ID, defect + notes, test case, severity, priority, status, open → close, Edit / Delete). Badge colours from the mock-up (Critical red, Major amber; High red, Medium amber; Open amber, In progress blue, Fixed green, Closed grey).
- `DefectForm`, inline as in the mock-up (at the top for a new defect, in place of the row for an edit): name, linked test case (this requirement's test cases, or "Not linked"; a linked case in Recently deleted stays selectable), severity, priority, status, open date (today) and close date, notes. The backend's date rules are mirrored so the tester sees them before saving (Closed → closed today; back to Open / In progress → no close date; close before open → message). An edit sends only the fields that changed.
- Delete with a confirmation; it goes to Recently deleted.
- CSV with the mock-up's columns (BOM for Thai in Excel).
- Not in the mock-up, added: "Log a defect" in each test case's ⋯ menu (opens the form with that case linked and scrolls to it), and a "1 defect" badge on test cases that have defects. `ActionMenu` items can now be disabled (while a defect form is open).
- EN + TH texts from the mock-up. Thai calls a defect "ข้อบกพร่อง", so the Recently deleted label from 6a-1 changed from "Defect" to match. The requirement detail type gained `defectCount`.

**How it was checked**
- Frontend `tsc`, `lint`, `build` and the i18n check pass.
- A browser check (headless Chrome, a temporary Keycloak user, the mock AI and a test backend on port 5099; all removed afterwards): 18 checks — empty state, next ID shown, open date today, empty name refused and the message cleared when typing, a defect linked to a test case with Critical / High, "Log a defect" preselecting the case, the badge on the test case, Closed filling the close date, close before open refused, the CSV (BOM, rows, labels), delete → Recently deleted ("Defect · REQ-0001 · DEF-2") → restore, a deleted linked test case shown as "(deleted)", and the Thai summary. Screenshots in EN and TH compared with the mock-up.
- Two details fixed during the check: the browser's own date limit blocked our clearer "close date before open date" message (removed), and the error message now disappears once the tester changes a field.

---

## 2026-11-14 — Slice 6a-2: Defect screenshots (backend)

**Goal.** Up to 3 screenshots per defect, stored safely (D-037). Backend only; the upload button and viewer are part 6b.

**What was built**
- Migration `add_defect_images`: a `DefectImage` table (defect, file name, type, size, stored name), deleted with its defect.
- `services/defect-image-store.js`: type check by content (PNG, JPEG, WebP; SVG, GIF and others refused), random stored names (never the tester's, never a path), save without overwrite, remove, and a sweep for files whose defect is gone or that no database row knows (older than 10 minutes).
- Endpoints `POST …/defects/:n/images` (multipart `files`, 1–3, ≤ 5 MB each, ≤ 3 per defect), `GET …/images/:imageId` (owner only; nosniff, CSP `default-src 'none'`, private no-store, inline with the real file name), `DELETE …/images/:imageId`. The defect list returns `images` (details only). `@openapi` for all three.
- Every file is checked before any is saved; if saving the rows fails, the saved files are removed.
- Delete forever and the hourly purge run the sweep, so files of defects removed with their requirement, project or user (database cascade) go too. A failed sweep never fails the delete.
- `UPLOAD_DIR` in `.env.example`; `uploads/` git-ignored.
- **Fix found by the check:** Thai file names arrived garbled ("à¹à¸à¸¢.png"), because the upload parser reads names as Latin-1. The fix the document upload already had moved to `controllers/upload-names.js`, shared by both uploads.

**Decision:** D-037.

**How it was checked**
- `npm test`: **149 tests** (5 new: content check incl. an SVG with a script and a renamed text file, stored names and path safety, the sweep's choices, save / no overwrite / remove / sweep on a temporary folder).
- Migration SQL read before applying; replay check empty.
- An HTTP check through the real routes, multer and database, with only the login replaced by a fake user and a temporary upload folder (users and folder deleted afterwards): 19 checks — upload 2 with a Thai name, a 3rd and 4th refused, SVG-as-PNG and > 5 MB refused with no files left behind, download returns the same bytes with the safety headers, another user 404, delete one, no upload to a deleted defect, files kept in Recently deleted and back on restore, delete forever removes the folder, a requirement deleted for good sweeps its defects' folders.
- The 6a-1 defect check still passes (20 checks).

---

## 2026-11-14 — Slice 6a-1: Defects (backend)

**Goal.** First part of Slice 6: testers can log defects for a requirement. Backend only; the defect table under Step 3 is part 6b, screenshots part 6a-2.

**What was built**
- Migration `add_defects`: a `Defect` table. Number DEF-1, DEF-2… per requirement, unique and never reused (deleted ones count). Severity (Critical / Major / Minor / Trivial, default Major), priority (High / Medium / Low, default Medium), status (Open / In progress / Fixed / Closed, default Open), opened on (default today), closed on, notes, an optional linked test case.
- Rules (`services/defect-rows.js`): Closed without a date → closed today; back to Open / In progress → the close date is cleared (unless one is sent); the close date can't be before the open date. A new link must point at an active test case of the same requirement. If the linked case is deleted, the defect shows it as deleted; deleted for good → the link is cleared and the defect stays.
- Endpoints `GET/POST …/defects`, `PATCH/DELETE …/defects/:defectNumber` with `@openapi` (new Swagger tag "Defects"). A new `BadRequestError` answers 400 for a request that doesn't fit (a test case not in the requirement, dates in the wrong order).
- Recently deleted: new type `defect` (list, restore with its number, delete forever, 7-day purge). The requirement detail gains `defectCount`.
- Frontend (small): History → Recently deleted shows deleted defects as "Defect · REQ-0001 · DEF-2" and links a restored one to Step 3. EN + TH ("Defect" kept in English in Thai, like "Test Case").

**How it was checked**
- `npm test`: **144 tests** (9 new: field checks, dates, the close-date rules, API shape, the trash type).
- Migration SQL read before applying; replay check empty.
- A database check with the mock AI and two temporary users (deleted afterwards): 20 checks, including numbering after a delete, restore keeping DEF-2, another user getting 404, the linked test case deleted and then deleted for good, delete forever and the 7-day purge.
- The controllers answer 400 / 404 / 201 / 204 as documented; Swagger lists both paths.
- Frontend `tsc`, `lint`, `build` and the i18n check pass.

---

## 2026-11-14 — Stated assumptions, interrupting flows, neutral prompt examples

**Goal.** Two problems seen in Test 9 (GPT-6 Luna) and run 5 (Gemini 4 Hydrogen) of the AI Test Log, fixed as general rules rather than school-specific ones, without growing the prompts' rule count.

**What was built** (prompts only)
- `prompts/generateTestCases.js`: valid and invalid values come from the requirement; an undefined "invalid" gets a clearly wrong value and an "Assumed rule (not in the requirement): …" precondition. (Title and description rules merged to keep the count.)
- `prompts/planTestData.js`: conventions only name test data, never validation rules (in the plan prompt and the batch rules).
- `prompts/validate.js`: test cases → warn on an unstated assumption; use case → a flow that can happen during other flows must name every flow it can interrupt (and, in test cases, have a case for each).
- `techniques.js`: the same interrupting-flow rule in the use-case guidance.
- Neutral examples: "BK-" book ids instead of "SCH-" school codes; "Chapter 4 · 112", "(continued)" and "regis-tration" in the image reader instead of words from the test page.
- `docs/ai-providers.md`: "Changing a prompt: rules of thumb".

**Rule count** (rule lines per system prompt), before → after: scenarios 12 → 12, plan 11 → 11, test cases 15 → 15, scenario validator 13 → 13, test-case validator 13 → 13, image 11 → 11. Words: about +240 in total. Read through every prompt for contradictions: one found and fixed (the scenario validator was told to check "a case for each" flow, which only applies to test cases).

**Decision:** D-036.

**How it was checked:** `npm test`: **135 tests** (3 new: the assumption rule and its warn-only check; the interrupting-flow rule; no prompt contains words from the test documents). The mock can't judge prompts; the real check is one run of the school use case, which the user runs.

---

## 2026-11-14 — The image reader skips page furniture

**Goal.** Improvement 3 from Test 8 of the AI Test Log. The three stored reads of the book page (`ImageRead` #9–11, Gemini 4 Carbon, 683 words each) were otherwise exact, but contained:
- `(Contd.)`, `300 Software Testing` (running header + page number), `(Contd.)` in the middle of the Edit flow
- 4 words split at line ends (`updat-`/`ing`, `informa-`/`tion`, `mes-`/`sage`, `can-`/`celled`)
- the book's line wrapping inside sentences

**What was built** (prompt only): `ai/prompts/readImage.js` gained one rule with the only exceptions to "transcribe exactly": skip page furniture, rejoin hyphen-split words (keeping real hyphens like "e-mail" or "8-20"), join lines that only wrap inside a paragraph (without a space in Thai), and keep anything that might not be furniture.

**How it was checked:** `npm test`: **132 tests** (1 new: the rules are in the prompt, and the exact-transcription rule is still there). The mock can't read images, so the real effect needs one upload of the same page. Its `ImageRead` row can then be compared with #9–11 without another AI call.

---

## 2026-11-14 — One test-data plan for all test-case batches

**Goal.** Improvement 2 from Test 8 of the AI Test Log: batches made up their own test data (mixed school codes), and one case deleted a record other cases needed.

**What was built** (backend only)
- Migration `add_test_data_plan`: `Requirement.testDataPlan` (JSON, nullable) and the run kind `TEST_DATA_PLAN`.
- AI: `planTestData()` with a new prompt (`prompts/planTestData.js`) and schema (conventions + up to 20 records); format check for repeated ids and the sensitive-data check; at most 2 tries (the batches wait for it, and run without it if it fails); a mock answer. `ai/test-data-plan.js` keeps the plan add-only and uses only a PASSED plan.
- The test-case prompt gets the plan and the rules (shared records are read-only; a case that changes data sets up its own record, named with its scenario number). Batches now see each scenario's number. The validator gets the plan and only warns when a case breaks it.
- `generateTestCasesFor`: plan first (its own run, same `generationId`), saved on the requirement, then the batches with the plan. `refreshStatus` clears the plan when no test cases are left. History → Generated doesn't list plan runs.
- Swagger: the run kind, `testDataPlan` in the requirement detail, and the generation description.

**Decision:** D-035.

**How it was checked:**
- `npm test`: **131 tests** (10 new: the plan pipeline without a validator, at most 2 tries, secrets and repeated ids rejected and never used, add-only merge, a failed plan keeps the old one, the prompts with and without a plan, the validator only warns, the plan cleared with the last test case, History ignores plan runs).
- Migration SQL read before applying (one enum value, one nullable column); replay check empty.
- A database check with the mock AI and a temporary user (deleted afterwards): the plan is saved, both batches get the same plan, a second click only adds a record, History doesn't list it, and deleting every scenario clears it. With the AI "busy", the plan run is saved as FAILED and the batches still run without a plan.

**Follow-ups:** one paid run of the school use case to compare with Test 8 (only with the user's go-ahead); show the plan on screen later; improvement 3 (image prompt) next.

---

## 2026-11-14 — Scenarios no longer fail for "no concrete test data"

**Goal.** Fix the first of three improvements found in Test 8 of the AI Test Log: the GPT validator applied the use-case rule "concrete data" to scenarios, so good scenarios failed all 3 attempts.

**What was built** (prompts only, no code or API change)
- `ai/techniques.js`: the use-case guidance separates scenarios (one per flow, no made-up test data) from test cases (step by step, concrete test data).
- `ai/prompts/draftScenarios.js`: scenario descriptions name the requirement's inputs, conditions and values but don't invent test data.
- `ai/prompts/validate.js`: a scenario-only note: scenarios are outlines; missing test data or steps is never a fail or a warning; technique guidance about steps, test data or preconditions applies to test cases.

**Decision:** D-034.

**How it was checked:** `npm test`: **121 tests** (1 new: the note is in the scenario validator only, the test-case validator still asks for concrete values, and the generator prompt and use-case guidance say the same).

**Follow-ups:** one paid run of the same school use case to compare with Test 8 (only with the user's go-ahead). Improvements 2 (shared test-data plan across batches) and 3 (image prompt skips page furniture) come next, one at a time.

---

## 2026-11-12 — Image reads are logged (`ImageRead`)

**Goal.** Measure requirement-image reads like the other AI steps: an image test failed late at night ("Gemini is busy… Also: OpenRouter is busy…") and left no trace, because image reads weren't saved.

**What was built**
- Migration `add_image_read_log`: a new `ImageRead` table (user, file name, type, size, status, attempts, model, seconds, text, checks, tokens, error).
- `readImageText()` also returns the pipeline result and the wall time; `services/image-read.service.js` turns it into a row and saves it. The upload controller logs every image read, success or failure. A logging error never fails the upload.
- No API or screen change; Swagger's description of the upload endpoint mentions the log.

**Decision:** D-033.

**How it was checked:** `npm test`: **120 tests** (2 new: a successful and a failed read become the right rows). A database check with the mock AI: both reads saved for a temporary user (Thai file name included), and deleted with the user. Migration replay check: empty.

---

## 2026-11-12 — More test design techniques (syntax, pairwise, use case)

**Goal.** Add techniques the team asked for, after checking which ones fit a system that works from requirement text and writes manual test cases.

**What was built**
- `ai/techniques.js`: **Syntax testing**, **Combinatorial (pairwise) testing** and **Use case (scenario-based) testing**, each with a description and AI guidance that includes when the technique applies. The validator prompt gained a rule for each.
- Mock provider: scenario and test-case templates for the three techniques; a fix so boundary-value scenarios don't repeat the same limit (the mock read a number twice from the title and the description).
- Frontend: the technique list, type, and EN + TH names and descriptions; the picker now has 8 cards (7 techniques + "Let AI choose").
- README: the technique list now matches the app (it listed TDD and BDD, which the app doesn't have, and missed state transition).

**Decision:** D-032 (and why cause-effect graphing, random testing and "evidence-based" weren't added yet).

**How it was checked:** `npm test`: **118 tests** (4 new: the technique list, guidance and validator rules, the new keys in AI answers, and every technique end to end through the pipeline with the mock AI). Swagger lists the new keys. Frontend `tsc`, `lint`, `build` and the i18n check pass.

**Follow-ups:** one real-AI run per new technique on a matching requirement, logged in the AI Test Log; the team decides about the other techniques.

---

## 2026-11-12 — Slice 5: Test cases (Step 3), Report (Step 5) and History → Generated

**Goal.** Finish the main tester flow from the final mock-up: generate test cases from the scenarios, run them (Open / Pass / Fail), edit or delete them, and see coverage and downloads in a Report step. Also remove scenario priority, act on the AI's review notes, and list past generations in History.

The slice was built and checked in parts, each committed on its own, because building it all at once was hard to follow: 5a, 5b, 5c-1, 5c-2, 5d-1, 5d-2 (these docs).

**What was built**
- **5a: Priority removed, database migration.**
  - Scenario `priority` and the unused `selected` are dropped from the database, AI schema, prompt, mock, API and screens (D-028).
  - The migration `add_test_case_flow` also adds `TestCase.status` (`OPEN` / `PASS` / `FAIL`), `TestCase.runId`, `TestCase.deletedWithScenario` and `GenerationRun.reviewedAt`.
- **5b: Test-case API and the lock rules.**
  - `POST …/test-case-drafts` generates cases **only for scenarios that have none yet**; new cases continue the numbering, existing ones are never replaced. `GET / PATCH / DELETE …/test-cases` list, edit (status or text) and delete (to Recently deleted).
  - **Lock rules (D-029):** a scenario with test cases can't be edited; drafting again or restoring an earlier draft is refused once test cases exist (409); deleting a scenario takes its test cases along, and restoring it brings them back with their Pass/Fail.
  - **Batching (D-030):** test cases are generated in batches of at most 8 estimated cases, two batches at a time, each saved as its own run. A failed batch stops the generation but keeps the earlier batches' cases.
  - The requirement's status now follows what it has (no scenarios → DRAFT, scenarios → SCENARIOS_READY, test cases → CASES_READY).
  - `POST …/runs/:runId/reviewed` ("Mark as reviewed").
  - The test-case validator judges cases against the scenarios they were written for, and only fails values a scenario names (others are a warning).
- **5c-1: Steps 1 and 2.**
  - **Generate N test cases →** / **View test cases →**; a waiting message with an estimate; a clear message when only some batches succeeded.
  - Locked scenarios show "🔒 N test cases", have no Edit, and warn before deleting; Redraft and History → Restore are disabled with an explanation.
  - **"Test cases may be out of date"** panel for scenarios added after generating, with **Generate test cases for them**.
  - **Review note** for NEEDS_REVIEW runs (issues grouped as missing / technique / other, **Add a scenario for this**, **Mark as reviewed**), and collapsed **AI notes to check** for runs that passed with warnings.
  - Five step tabs: Requirement · Scenarios · Test cases · Test scripts · Report. Step 1 shows **Open scenarios →** once test cases exist.
- **5c-2: Step 3, Report and Recently deleted.**
  - Step 3 (full width, as in the mock-up): cases grouped by scenario, a pass checkbox plus an Open / Pass / Fail dropdown, a ⋯ menu with Edit (dialog) and Delete, the summary, the out-of-date banner and the notes of **every** batch's run (`caseRuns` in the requirement detail). The defect report will go under the table (Slice 6).
  - Step 5 (Report): the Coverage & traceability card with **Download report** and **Download test case table** (CSV with a Thai-safe BOM). Step 4 is a placeholder with **Skip to report**.
  - Recently deleted lists test cases, and scenarios show "+ N test cases (restored with it)".
- **5d-1: History → Generated.** `GET /api/history/generations` and a Generated card (filters, counts, Open). One click is one entry: the batches of a test-case generation share a `generationId`.

**Fixes along the way**
- **Empty AI answers** (D-031): an overloaded free host sometimes answered with no text; the app retried the same model 3 times and never tried the fallback. An empty answer now counts as "busy".
- **False "possible duplicate" notes:** the code check flagged boundary cases such as "4th / 5th / 6th link" in every real run. Titles that differ in their numbers are no longer near-duplicates.
- The waiting message showed a translation key (a plural text used without a count); the i18n check now catches this.
- The ⋯ menu closed when the page scrolled; it now moves with its button.
- Thai uses **"Test Case"** everywhere (it had "กรณีทดสอบ" and "เคส" in places).

**What real AI runs showed** (numbers in `docs/ai-providers.md` and the team's AI Test Log)
- 4 English scenarios fit one request (84 s); **8 Thai scenarios timed out** on both models. Batches of 4 scenarios still failed in Thai (101 s per batch); batches of at most 8 estimated cases passed all 26 Thai cases first try.
- **Gemini 3.5 Flash** wrote 18 test cases in about 31 s (English) and 34 s (Thai), every batch first try. OpenRouter's free models took 6.5–32 s **per case** and often needed retries. Gemini's validator, though, answered a bare "pass" every time, so it is probably a lenient judge.
- On Gemini, Thai needed 33–53% more output tokens than English for the same requirement, in about the same time.
- Gemini's confirmed free limits: Flash 5 requests a minute and 20 a day, Flash Lite 15 a minute and 500 a day.

**Decisions:** D-028, D-029, D-030, D-031.

**How it was checked**
- `npm test`: **114 tests** pass (99 + 15 new): status rule, S-key mapping and numbering, batching, test-case DTO, validator note, empty answers, boundary titles, History grouping and counts.
- A database check with the mock AI and a temporary user (23 checks): lock rules and 409s, cascade delete and restore, numbering across batches, unlock after the last case is deleted, Mark as reviewed, status rules.
- Browser checks with the mock AI and temporary users (deleted afterwards), EN and TH: Steps 1–3 and 5, the notes, the menus and dialogs, downloads, Recently deleted and History.
- Migration replay check (empty migration), Swagger lint, frontend `tsc`, `lint`, `build` and the i18n check.

**Follow-ups**
- Gemini and OpenRouter as automatic backup for each other for text, as already done for images.
- Gemini's 5-requests-a-minute limit: wait and retry instead of stopping as "limit reached".
- A fair Thai vs English rerun on OpenRouter at a quiet time (health check first).
- The sidebar's "Recent runs" still shows placeholder data (Slice 8, Dashboard).

---

## 2026-11-10 — Slice 4.6: Requirement images

**Goal.** Let testers attach requirement **images** (screenshots, scans, UI mock-ups, diagrams) in Step 1, as the team requested.

**What was built**
- **AI module:**
  - a new `IMAGE_TEXT` pipeline kind with the prompt `prompts/readImage.js` (transcribe exactly, then a `Diagram/screen:` description) and the schema `{ text }`
  - `readRequirementImage()` in `ai/index.js`
  - the generator only, with the format check and retries; no validator
- **Providers:**
  - `generateJson` accepts `images`: OpenRouter sends them as `image_url` data URLs, Gemini as inline data, and the mock returns sample text
  - a model that can't take images gets a clear "set OPENROUTER_VISION_MODEL" message, instead of the JSON-mode stepping
  - `providers/index.js` gains a **vision** role (`OPENROUTER_VISION_MODEL` / `…_FALLBACK_MODEL`, `AI_VISION_PROVIDER`); the role settings are now one table per provider
- **Document service:**
  - PNG / JPG / WebP up to 5 MB, with a file-signature check
  - images go to the vision model, documents are still read by code
  - files are processed in parallel
  - an AI failure returns `error` for that image only
  - the response now includes `readBy` (`code` / `ai`) and `error`, documented in Swagger
- **Frontend:**
  - the dropzone accepts images (5 MB limit) and attachments show a thumbnail
  - "Reading … with AI…" while waiting
  - the badge **"Read by AI, please check"**, plus the same note in the text block header so it survives saving
  - clear messages for AI failures and images with no text
  - EN + TH

**Choosing the vision model (real key).** The first prompt let the model paraphrase Thai words, so it was tightened (copy exactly, keep line breaks, exact state names). Then the same Thai screenshot was read by every free image model:
- **nemotron-3-nano-omni** was the most accurate (76 s) → the vision model
- super-vl paraphrased, and once invented an unrelated requirement
- dots timed out; both Gemma models were overloaded

The partner company suggested **Gemini 3.5 Flash**. On a harder image, a Thai swimlane diagram, it read every label and the whole flow correctly in 34–37 s (one small typo). On the same diagram, super-vl invented a purchasing process and nano-omni timed out.

So images now go to **Gemini first** (when a Gemini key is set) and to OpenRouter (nano-omni → Gemma 31B) when Gemini is busy or out of quota. This uses a small `withBackupProvider` wrapper in `providers/index.js`. Details are in `docs/ai-providers.md`.

**Decision:** D-027.

**How it was checked**
- `npm test`: **99 tests** pass (85 + 14 new):
  - image prompt
  - vision role defaults and overrides
  - pipeline passing images
  - empty transcription retried
  - OpenRouter image message format
  - "can't read images" message
  - image type, size and signature checks
  - AI failure for one image
  - images not read as documents
  - Gemini-first vision with the OpenRouter backup: provider choice, switching when busy, the error when both are busy, no switch on setup errors
- The upload controller with the mock AI: a Thai-named PNG and a Markdown file in one upload → `readBy: ai` and `readBy: code`; a fake `.png` → 400.
- Real requests for the model comparison: a Thai screenshot and a Thai swimlane diagram. The final default setup read the diagram via Gemini in 34 s.
- Frontend `tsc`, `lint` and `build` pass.

**Follow-ups:** the team checks it on the website with real screenshots (English, Thai and a diagram).

---

## 2026-11-06 — Slice 4.5: OpenRouter as the AI provider

**Goal.** Switch the AI to OpenRouter (free models now, paid later) before the test-case and test-script slices add more AI calls, so their prompts are tuned on the provider actually used.

**What was built**
- `ai/providers/openrouter.provider.js`: the same interface as the Gemini provider.
  - Structured output (`json_schema` + `require_parameters`) first. If a model doesn't support it, it switches to JSON mode with the schema in the prompt, and remembers that per model.
  - Tolerant JSON parsing (code fences, text around the JSON).
  - Error mapping: 429/402 quota, 401 key, 404 model, 403 moderation, 5xx busy, and errors inside a 200 answer.
  - Token usage and the model that answered are recorded.
- `ai/providers/reliability.js`: the time limit, busy retries and fallback logic moved out of the Gemini provider, so both providers share the same tested code. Gemini's behaviour is unchanged; its existing tests still pass.
- `providers/index.js`: `openrouter` is the default when `OPENROUTER_API_KEY` is set, with provisional free models (generator `google/gemma-4-31b-it:free`, validator `nvidia/nemotron-3.5-super-vl:free`, plus fallbacks).
- `.env.example` and `docs/ai-providers.md`: OpenRouter setup, free-tier limits, privacy note, how to move to paid.

**Facts checked in OpenRouter's docs (2026-11-06).**
- Free models allow 20 requests a minute and 50 a day; 1,000 a day once $10 of credits has been bought.
- Only 4 of the 11 free models supported structured output, which is why there's a JSON-mode fallback.

**Decision:** D-025.

**How it was checked**
- `npm test`: **80 tests** pass (67 before + 13 new OpenRouter tests with a fake client):
  - structured output request
  - JSON-mode fallback remembered per model
  - busy → fallback
  - hang → time limit → fallback
  - quota / credits / key / model / moderation mapping
  - error inside a 200 answer
  - invalid JSON
  - `.env` model overrides
  - the full pipeline through the provider
- A real call to OpenRouter with a deliberately wrong key returned 401 and was shown as our clear "rejected the API key" message, with no retry.

**Checked with the team's real key (same day)**
- **Bug 1:** the first real run failed. Gemma doesn't support structured output, and OpenRouter's real message ("No endpoints found that **can handle** the requested parameters") didn't match the check. Fixed, and the test now uses the real wording.
- **Bug 2:** Gemma's free host answered "429 Provider returned error". That was the *host* being overloaded, not the account limit: the key showed 0 of 50 requests used. Such 429s are now treated as "busy" (retry → fallback), while the account's own "Rate limit exceeded" still stops at once.
- **Added a third way to ask for JSON** (`prompt` mode: no format option, schema only in the prompt) for models that support neither structured output nor JSON mode. The provider steps schema → json → prompt per model and remembers the result.
- **Measured all free models** with the same Thai prompt. All 8 tried answered with valid Thai JSON; both Gemma models were overloaded. New defaults:
  - generator `nvidia/nemotron-3-ultra-550b-a55b:free` (fallback `dots-studio/dots-3-note-preview:free`)
  - validator `xingchen-agi/xing4.0-29b-a4b:free` (fallback `cohere/north-mini-code:free`)

  Each fallback runs on a different host. Details are in `docs/ai-providers.md`.
- **First full run:** PASSED after 3 attempts (279 s); the final scenarios covered every rule. The validator is strict and sometimes wrong; to watch during Slice 5.
- `npm test`: **82 tests** pass.
- **After the Thai run (2026-11-07):**
  - The Thai requirement got English scenarios.
  - The fast validators failed good drafts with false claims → NEEDS_REVIEW.
  - xing's host was often busy.

  Fixes:
  - the output language is now detected in code and stated at the end of every prompt (D-026)
  - a fairer validator prompt (fail only concrete problems)
  - validator → `dots-3-note-preview` (fallback cohere); generator fallback → `recursive/flint-v1.0`

  `npm test`: **85 tests** pass.
- **Validator comparison (Thai requirement):**
  - xing/cohere and dots each ended NEEDS_REVIEW after 3 attempts, with false objections; dots also garbled Thai.
  - `nvidia/nemotron-3.5-super-vl:free` **PASSED in 2 attempts**, and its objections were correct (the missing login and initial-status scenarios, which the generator then added). It became the default validator.
  - The output was fully Thai, confirming the language fix.

---

## 2026-09-30 — Slice 4: Scenarios step, priority and Recently deleted

**Goal.** The real Step 2: review the AI's scenarios and shape them before test cases are generated. Plus a 7-day "Recently deleted", requested during planning.

**Design input.** The team compared the white and black designs and chose the **white design's layout and actions** (add, edit, delete, generate more, redraft), plus the **priority level** from the black design. The black design's stat tiles, keep/drop checkboxes and `REQ-104.1` tags weren't used. Every scenario on the list will be expanded into test cases; unwanted ones are deleted.

**What was built**
- **Database** (migration `add_priority_and_soft_delete`):
  - `Scenario.priority`
  - `deletedAt` on Requirement / Scenario / TestCase
  - the scenario and test case number uniqueness moves from the database to the code (see D-024)
- **AI module**:
  - scenarios now include a risk-based `priority`
  - new "generate more" mode: the prompt lists the existing scenarios; the duplicate check and the validator compare new ↔ existing
  - the mock supports both
- **Backend**:
  - scenario endpoints: add, edit, delete, draft history, restore
  - `scenario-drafts` takes `{ mode: "replace" | "more" }`
  - every run stores a full snapshot for restore
  - `/api/trash`: list, restore, delete forever
  - hourly removal of items deleted over 7 days ago
  - all with Swagger docs
- **Frontend**:
  - Step 2 (`ScenariosStep`):
    - toolbar, summary line, cards with a priority dropdown
    - inline edit/add form
    - confirm dialogs for delete / redraft / restore
    - draft history modal
    - "Generate test cases" button (disabled until Slice 5)
  - The History page now shows **Recently deleted**. The delete dialogs point there.
  - Fixed from the team's screenshots: the thick blue focus box on the step tabs (now a soft ring for keyboard users only), and technique cards whose text sat too low.

**Problem found on the way: Prisma generated a wrong migration.** The generated SQL dropped the `TestCase → Requirement` foreign key but re-added `TestCase → Scenario`, which still existed, so MySQL stopped with "Duplicate foreign key constraint name" after 13 of 14 statements. The fix:
1. corrected the last statement in the migration file (with a comment)
2. added the missing key by hand
3. marked the migration as applied
4. removed the log row of the failed attempt

A replay of all migrations into a fresh database then gave **no differences**, so teammates' setups work.

**Decisions:** D-021 (priority), D-022 (generate more), D-023 (run snapshots), D-024 (Recently deleted).

**How it was checked**
- `npm test`: **67 tests** pass. New ones cover:
  - the priority schema
  - the "more" prompt and validator prompt
  - duplicates against existing scenarios
  - "more" with the mock
  - scenario DTOs
  - the 7-day date rules
- Services against the real database with the mock AI, **20 checks**:
  - replace/more numbering and snapshots
  - add/edit/delete; last one deleted → DRAFT
  - history + restore
  - a restored scenario renumbered when its number is taken
  - another user has no access
  - soft-deleted requirement listed, not reused, restored with its scenarios
  - delete forever
  - purge removes an 8-day-old item and keeps a 6-day-old one
  - a busy AI changes nothing
- Swagger spec valid (`redocly lint`).
- **Browser test** (headless Chrome, a temporary Keycloak user, mock AI), **16 checks**:
  - draft; priority change survives a reload; edit; add; delete
  - generate more; busy AI; redraft
  - history (including a failed run) → restore
  - History page restore; delete and restore a requirement
  - phone width; Thai

  No page errors. The temporary user and data were removed afterwards.
- Frontend `lint` and `build` pass.

**Follow-ups**
- Team checkpoint with the real Gemini key: are the AI's priorities sensible? Does "Generate more" avoid repeats? Does restoring an earlier draft work?
- Slice 5: test cases (and their deletes go to Recently deleted; queries must filter `deletedAt`).

---

## 2026-09-27 — Slice 3: Requirements API + Step 1 page

**Goal.** Make requirements real (saved in MySQL) and build Step 1 of the tester flow: write the requirement (or attach documents), choose techniques, and draft scenarios with the AI.

**Design input.** The team had two drafts of this page: an older white design (requirements added in a small form on the project page, then a 3-tab page with an "AI module" picker) and a newer black design (one page with **4 steps**: Requirement → Scenarios → Test cases → Report). We kept the **flow of the black design** and the **look of the white design**. The black design's "API key" card was dropped: the server's own key is used (D-020). Step 1 is one column, read top to bottom, so it's easy for anyone to follow.

**What was built**
- **Backend** (`routes` → `controllers` → `dto` → `services`, like projects):
  - `requirement.routes.js`: list, create, get, edit, delete requirements under `/api/projects/:projectId/requirements`. Requirements are addressed by their number in the project (REQ-0001 = number 1).
  - Two AI endpoints: `…/:number/technique-suggestions` and `…/:number/scenario-drafts`. Each runs the Slice 2 pipeline and saves a `GenerationRun`. A successful draft replaces the scenarios and sets the status to `SCENARIOS_READY`.
  - `document.routes.js`: `POST /api/documents/extract-text` reads PDF (`unpdf`), DOCX (`mammoth`), Markdown and TXT, via `multer` in memory. Nothing is stored.
  - Swagger comments and schemas for all 8 new operations.
  - Node's request timeout raised to 10 minutes, for long AI runs.
- **Frontend**:
  - `RequirementPage` handles `/requirements/new` and `/requirements/:number`, with the 4-step tabs. Steps unlock by status.
  - Step 1 (`RequirementStep`) has three numbered cards:
    1. describe (title + details)
    2. attach files; their text is added to the details, and removing a file takes its text out again
    3. choose techniques: option cards, "Let AI choose", and "Suggest with AI", which shows the AI's reason under each card
  - "Draft scenarios" saves first, then drafts.
    - FAILED → a red message, and the page stays on Step 1.
    - NEEDS_REVIEW → Step 2 with a yellow note listing the issues.
  - Step 2 is a temporary read-only scenario list (Slice 4 builds the real one).
  - The project page lists real requirements with a status badge. "Add requirement" opens the new page.
  - A small `request()` helper (`services/http.ts`) is used for every API call and shows the backend's own error messages.
- **Removed** (no longer used): `mocks/requirements.ts`, the old Setup/Review/Validate step components, `AddRequirementForm`, `EditableTitle`, `ScenarioCard`, `utils/exporters.ts`, and their text strings. They're still in git history; Slices 4–6 rebuild those steps on real data.

**Bug found and fixed on the way.** A brand-new user's first page load sends several requests at once. On MySQL, Prisma's `upsert` is "find, then create", so two requests both tried to create the user, and one failed with 500 "Failed to load projects". `getOrCreateUser` now retries once on that unique-constraint error.

**Decisions:** D-017 (one requirement page with 4 steps), D-018 (file text merged into the editable details; files not stored), D-019 (AI endpoints answer 201 with the run's status), D-020 (no user API key).

**How it was checked**
- `npm test`: **53 tests** pass: the 42 from Slice 2, plus requirement validation (DTO) tests and document-reading tests (a hand-built PDF, a DOCX fixture, Thai Markdown/TXT, a damaged file).
- The services were run against the real database with the mock AI:
  - numbering 1, 2
  - other users get nothing
  - edit, delete (the scenarios go with it)
  - suggestion saved
  - a draft saves scenarios and sets the status
  - `MOCK_FAIL_MODE=busy` keeps the old scenarios
  - `always` → NEEDS_REVIEW
- Swagger spec: valid (`redocly lint`).
- **Browser test** (headless Chrome, a temporary Keycloak user, mock AI), end to end:
  - create a project and a requirement
  - attach MD + DOCX + a Thai-named TXT; remove one file
  - suggest techniques; draft scenarios
  - reload, edit, save
  - busy AI, needs review
  - project list, phone width (no sideways scrolling), Thai, delete

  No errors in the page. The temporary user and its data were deleted afterwards.
- Frontend `npm run lint` and `npm run build` pass.

**Follow-ups**
- Team checkpoint: try it with the real Gemini key (English and Thai requirements).
- Slice 4: the real Step 2 (select, edit, add, redraft, history of the last 10 runs with restore).
- Scanned PDFs (images only) give no text; OCR isn't planned for M1.

---

## 2026-09-27 — Slice 2 fixes from the first real Gemini runs

**Goal.** The team's first real run with a Gemini key failed. Make the pipeline robust against a slow or overloaded free-tier service.

**What happened in the real runs**
1. `gemini-3.8-flash` answered "This model is currently experiencing high demand" (HTTP 503) 3 times in a row. The old code retried immediately and used up all 3 quality attempts.
2. The suggested workaround model, `gemini-2.5-flash`, was **no longer available to new keys** (404), even though Google's pricing page still listed it.
3. Test-case generation failed with "Request contains an invalid argument" (400). Narrowed down by sending schema variants: Gemini rejected the **list-size limits** (`maxItems`) in our JSON schema.
4. After those fixes, a run passed but took **37 minutes**. A direct measurement showed one `gemini-3.8-flash` request hanging for 17 minutes, and the SDK was re-sending every request that hit our 60 s timeout.
5. A false duplicate: two boundary cases (29:59 vs 30:00) differed only in their precondition.

**What was changed**
- `ai/providers/gemini.provider.js`:
  - our own time limit per request (120 s, `AI_REQUEST_TIMEOUT_SECONDS`)
  - busy → wait 3 s / 8 s and retry the same model
  - busy or too slow → **fallback model**
  - still failing → `ProviderUnavailableError` with "try again in a few minutes"
  - 400 → stops at once
  - Google's own message is shown for "model not available"
  - the model that actually answered is reported
- `ai/providers/index.js`: new default models from measurements. Generator `gemini-3.5-flash` (fallback `gemini-3.7-flash`), validator `gemini-3.5-flash-lite` (fallback `gemini-3.1-flash-lite`).
- `ai/schemas.js`: `minItems`/`maxItems` are no longer sent to the provider; zod still checks them.
- `ai/checks/duplicates.js`: the precondition is part of the duplicate comparison.
- `ai/orchestrator.js`: records which model answered and how many **seconds** each AI call took. `try-ai.js` prints both.
- `ai/errors.js`: new `ProviderUnavailableError`; `ProviderError` can be marked `fatal`.
- Mock: new `MOCK_FAIL_MODE=busy`.

**Decisions:** D-015 (handling a slow or overloaded service; default models), D-016 (precondition in the duplicate check).

**How it was checked**
- `npm test`: **41 tests** pass, including:
  - busy → retry → success
  - busy → fallback
  - a hanging model is cut off and the fallback is used
  - both models hanging → a clear error
  - a 400 isn't retried
  - quota and bad-key errors skip the fallback
  - the fallback model is recorded
  - same steps but a different precondition isn't a duplicate
- Real SDK: a request with a 1 s limit was cancelled after 1.0 s and reported "didn't answer within 1 s".
- Real models: listed the models the key can use; `gemini-3.5-flash`, `-3.5-flash-lite`, `-3.7-flash`, `-3.8-flash` and `-3.1-flash-lite` answered; the `2.5` models returned 404.
- One real test-case request on `gemini-3.5-flash` took 30 s and 67 s in two tries (9 cases).
- A first run with the new defaults still took 1,146 s: requests ran past the 120 s limit, although the cancel signal had worked in the 1 s test. The root cause couldn't be pinned down because it didn't happen again. Fix: a **hard deadline** that stops waiting when time is up, even if the SDK ignores the cancel signal (plus a test with a request that ignores it), and an `AI_DEBUG=1` log of every request.
- **Final real end-to-end run: PASSED in about 93 s in total**, while Google was answering "busy" to most requests:
  - Scenarios: 5 busy answers → waits → fallback `gemini-3.7-flash` answered in 7 s → validator 1.6 s → **PASSED** (53 s).
  - Test cases: 1 busy answer → `gemini-3.5-flash` answered in 31 s → validator 2 s → **PASSED** (41 s). There was 1 near-duplicate *warning* (registered vs unregistered email), which is shown to the tester, as designed.
  - Output quality: boundary cases at 29:59 / 30:00 / 30:01 with the difference in the precondition, state transitions, and email partitions, all with fake data.

**Follow-ups**
- In `backend/.env`, remove `GEMINI_GENERATOR_MODEL=gemini-2.5-flash` (that model no longer works).
- Free-tier AI calls take 30–70 s each. The Step 2/3 pages (Slices 4–5) need a clear "generating…" state, and possibly background jobs later (roadmap M5).

---

## 2026-09-26 — Project docs, Swagger API docs, AI pipeline (Slice 2)

_Awaiting the team's checkpoint: a run with a real Gemini key (see "Follow-ups")._

**Goal.** Before building more features: document the project, make the API browsable, and build the AI "engine" the 4-step flow will use.

**What was built**
- **Project docs** (`docs/`):
  - [README](README.md) index
  - [architecture](architecture.md) with Mermaid system and ER diagrams
  - this development log, backfilled from the start of the project
  - [decisions](decisions.md) D-001 to D-014
  - [roadmap](roadmap.md)
  - [AI providers guide](ai-providers.md)

  The root README links here.
- **Swagger:**
  - UI at `http://localhost:5001/api/docs`, raw spec at `/api/docs.json`
  - every endpoint documented by an `@openapi` comment above its route
  - "Authorize" works with a Keycloak login (OAuth2 + PKCE) or a pasted token
  - Keycloak settings moved to `backend/config/keycloak.js`, shared with the auth middleware
- **AI pipeline** (`backend/ai/`):
  - Three functions: `suggestTechniques`, `draftScenarios`, `generateTestCases`.
  - Each runs generate → format check (zod) → code checks (duplicates, leaked secrets and personal data) → AI validator (a different model) → up to 3 attempts, where retries are told the previous issues.
  - Results: `PASSED`, `NEEDS_REVIEW` (best draft + issues), or `FAILED`.
  - Providers: **Gemini** (`@google/genai`, JSON-schema output, token usage, clear quota/key/model errors) and a **mock** (offline, with `MOCK_FAIL_MODE` to simulate failures).
  - Prompts guard against prompt injection, answer in the requirement's language, and require fake test data.
- **Developer tool:** `backend/scripts/try-ai.js` runs the pipeline from the terminal (explained in the AI guide).
- **Dependencies:** added `zod`, `@google/genai`, `swagger-ui-express`, `swagger-jsdoc`; removed `@google/generative-ai`.

**Decisions:** D-012 (Gemini SDK), D-013 (duplicates: exact fail, near warn; changed from the plan so boundary-value cases aren't rejected), D-014 (which errors stop the pipeline).

**How it was checked**
- `npm test`: 29 tests pass, covering:
  - retries and a pass on attempt 2
  - `NEEDS_REVIEW` after 3 failures
  - a quota error or bad key stops after 1 call
  - a validator outage gives `NEEDS_REVIEW`
  - format checks
  - duplicate rules (including Thai text)
  - the secret and personal-data scan
  - provider selection
- `try-ai.js` was run in every mock mode, with the expected output each time.
- The Gemini call was sent with a deliberately fake key. Google answered `API_KEY_INVALID`, which proves the request format is accepted. The pipeline stopped after 1 attempt with a clear message.
- Swagger: the spec passes `redocly lint` (2 harmless warnings: no license, localhost server), the UI shows all 4 endpoints, and a call without a token returns 401.
- All 4 Mermaid diagrams render.

**Follow-ups**
- **Team checkpoint:** create a free key at aistudio.google.com, set `GEMINI_API_KEY`, and run `try-ai.js scenarios` and `cases` on real requirements in English and Thai. Judge the quality and check the results.
- Not yet verified: that the Gemini models accept every keyword in our JSON schemas, and real output quality. Both need a real key.
- For Swagger's Keycloak login, add the redirect URI and web origin in Keycloak (see [architecture.md](architecture.md#api-docs-swagger)).
- The `openai` package is still installed but unused. Keep it for a possible OpenAI provider, or remove it.

---

## 2026-09-26 — Slice 1: database schema for the tester flow

**Commit:** `23df944` (together with the UI drafts below)

**Goal.** Create the tables the real 4-step tester flow needs, before building any API or AI code on top.

**What was built**
- New tables: `Requirement`, `GenerationRun`, `Scenario`, `TestCase`, `UserPreference` (see the ER diagram in [architecture.md](architecture.md#data-model)).
- New enums: `RequirementStatus`, `GenerationKind`, `GenerationStatus`, `ItemSource`.
- `Project.description` changed from `VARCHAR(191)` to `TEXT`, because descriptions longer than 191 characters used to fail.
- Migration `20260926144741_add_requirement_flow`.

**Decisions** (details in [decisions.md](decisions.md))
- Store a `number` and format codes like REQ-0001 in the app (D-007).
- Techniques are stored as string keys in JSON, so a new technique needs no migration (D-008).
- `GenerationRun` stores the full output snapshot (for restore) and token usage (for a future credit system) (D-009).

**How it was checked**
- A throwaway script ran against the real MySQL database, and all 9 checks passed:
  - inserts into every table, including Thai text and a 5,000-character requirement
  - duplicate REQ and TC numbers are rejected
  - deleting a requirement also deletes its runs, scenarios and test cases
  - deleting a run keeps its scenarios
  - the test data was cleaned up afterwards
- `prisma migrate diff` shows the database is identical to `schema.prisma`, and the backend boots.

---

## 2026-09-26 — Real workflow defined and roadmap agreed

**Goal.** Replace the UI-first approach with a plan built around the real tester workflow.

**Outcome**
- Main flow: **Requirement → Scenarios → Test cases → Report**, with an AI generator, a *separate* AI validator, up to 3 retries, then "needs manual review", plus a history of the last 10 generations.
- Milestone 1 (before the demo, about 2–4 weeks away) is just this flow end to end on a real database, split into 6 slices. Later milestones: test execution, history/account pages, roles, credits. See [roadmap.md](roadmap.md).
- AI provider: the Gemini free tier for now, with a mock provider for development. A paid provider is chosen later (D-005).
- Working style: one slice at a time, checked by the team between slices (D-004).

---

## 2026-09-26 — UI drafts: Dashboard, Workspace, Project, Requirement pages

**Commit:** `23df944`

**Goal.** Build the team's design (made in lovable.dev) in the real app, starting with mock data.

**What was built**
- **Design system:**
  - Tailwind tokens: colors `ink`, `brand`, `success`, `warning`, `danger`; fonts Space Grotesk, IBM Plex Sans / Sans Thai / Mono.
  - Glass-style cards and a soft gradient background.
  - New shared components: `PageHeader`, `ButtonLink`, `BackLink`, `ProgressBar`, `Dropzone`, `FieldLabel`, `SectionLabel`, `CardTitle`.
- **App shell:**
  - Sticky top nav, and a sidebar with sections and recent runs.
  - EN/TH toggle that is remembered across visits.
  - Avatar menu with the account link and logout.
- **Dashboard:** stat cards, weekly activity bar chart (pure CSS), technique mix, failing by area, quick actions, recent runs.
- **Workspace:** real project list and create-project popup, with project cards (key, coverage, requirement count, "updated 2 hours ago").
- **Project page:** add-requirement form, requirement list, coverage & traceability card.
- **Requirement page:** a 3-step draft (Setup / Review scenarios / Validate & report) with inline editing, a pass/fail/open status table, and CSV and Markdown downloads.
- **Backend:** `GET /api/projects/:id` (returns the project only if it belongs to the user).
- The whole UI was scaled down after feedback that everything looked too big.

**Decisions**
- The "Vantar QA" name and logo in the design were placeholders, so the app keeps its own name.
- Mock data sits behind service functions (`services/dashboard.ts`, `services/requirements.ts`), so pages won't change when real APIs arrive (D-002).

**How it was checked:** type-check, lint and build passed, and headless-Chrome screenshots of every page at desktop and phone widths, in English and Thai.

**Follow-ups:** these drafts get reworked into the real 4-step flow in Slices 3–6.

---

## 2026-09-25 — Codebase review, cleanup, routing and shared components

**Commit:** `6fb53d7`

**Goal.** Understand the existing code, remove leftovers from the old version of the project, and set up foundations for new pages.

**What was done**
- **Reviewed the architecture** (summarised in [architecture.md](architecture.md)).
- **Removed leftovers:**
  - the old glassmorphism `App.css`
  - the old TDD/BDD `requirements.md`
  - a duplicate root `index.html` and an empty root `package-lock.json`
  - an unused spinner
- **Fixed the frontend build:** `npm run build` was failing because the TypeScript/ESLint configs were in the repo root. They were moved into `frontend/`.
- **Added real routing** with `react-router-dom` (the back button and page links now work).
- **Added shared UI components:** `Button`, `Card`, `Badge`, `Modal`, `TextInput`/`TextArea`, `Spinner`, plus `AppLayout`.
- **Moved hardcoded URLs into config** (`frontend/src/config.ts`, backend env vars), keeping the old values as defaults.
- **Bug fixes:**
  - The Keycloak access token wasn't refreshed, so API calls failed after about 5 minutes. It's now refreshed before each request.
  - The backend loaded `.env` too late for some modules. It now loads first.
  - A `console.log` that printed the access token was removed.
- Fixed two lint errors in `AuthProvider` (split into `AuthContext.ts`).

**How it was checked:** type-check, lint and production build all passed.

---

## Before 2026-09-25 (from git history)

- 2026-09-17 to 2026-09-19: the project foundation was rebuilt:
  - projects API (`GET/POST /api/projects`)
  - i18n setup
  - custom Keycloak theme and Google login
  - backend restructured into routes, controllers, dto and services
- 2026-04 and earlier: an older single-page version generated TDD/BDD test cases directly with Gemini. It was replaced by the current project-based design.
