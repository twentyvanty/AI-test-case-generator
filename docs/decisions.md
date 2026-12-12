# Decision records

Short records of important choices: the situation, what we decided, and what follows from it. Newest at the bottom. Add a new record rather than editing an old one; if a decision changes, add a new record that replaces it.

---

### D-001 — Keycloak for authentication
**Context.** Testers need accounts with email/password and Google login. More roles (developer, admin) may come later.
**Decision.** Use Keycloak (Docker) as the identity provider. The frontend logs in with OpenID Connect, and the backend verifies JWTs against Keycloak's public keys.
**Consequences.** Registration, password reset, social login and roles come from configuration, not our code. Our database only keeps a `User` row linked by `keycloakId`. Roles (M4) will be Keycloak realm roles.

### D-002 — Mock data behind service functions
**Context.** The UI was designed before the backend features existed.
**Decision.** Pages only call functions in `frontend/src/services/`. Until an API exists, those functions return data from `frontend/src/mocks/`.
**Consequences.** Connecting a real API changes only the service function. The mock files are deleted as each slice lands.

### D-003 — The real 4-step workflow drives the design
**Context.** The lovable.dev design showed a 3-step flow that didn't match how testers actually work.
**Decision.** The flow is Requirement → Scenarios → Test cases → Report. The design's look and components are reused, but screens are adapted to this flow.
**Consequences.** The existing requirement-page drafts get reworked in Slices 3–6.

### D-004 — Build in slices, checked between each
**Context.** The scope is large, and the team wants to be able to step in and change direction.
**Decision.** Work is split into small slices. Each is planned, approved, built and checked before the next starts, and every slice ends with a docs update.
**Consequences.** Slower per feature, but mistakes are caught early and the docs stay current for the report.

### D-005 — Gemini free tier now, provider-agnostic AI layer
**Context.** The team hasn't chosen a paid AI provider (OpenAI / Gemini / Claude are candidates), and the demo is close.
**Decision.** Build the AI layer behind a common provider interface. Implement a **Gemini** provider (free tier) and a **mock** provider (used for tests and when no API key is set).
**Consequences.** Switching provider later means changing env vars or adding one provider file (guide: `docs/ai-providers.md`). Free-tier limits and privacy apply (D-010).

### D-006 — The validator uses a different model from the generator
**Context.** A model checking its own output tends to agree with itself.
**Decision.** Generator and validator are configured separately (`AI_GENERATOR_*` / `AI_VALIDATOR_*`). On the free tier they're two different Gemini models. Deterministic checks (format, duplicates, leaked secrets) run in code before the AI validator.
**Consequences.** Less bias than self-checking, but still the same vendor. A different provider for the validator can come with the paid tier.

### D-007 — Store numbers, not display codes
**Context.** The UI shows codes like REQ-0001, SC-01 and TC-0001.
**Decision.** Tables store an integer `number`, unique within the parent (`@@unique([projectId, number])` etc.), and the app formats the code.
**Consequences.** No string parsing, and the code format can change without a migration. New numbers are `max + 1`, so deleted numbers aren't reused.

### D-008 — Techniques are string keys, not a database enum
**Context.** More testing techniques will be added over time.
**Decision.** Store technique keys (e.g. `"boundaryValue"`) as strings/JSON. The list of techniques lives in code.
**Consequences.** Adding a technique needs no migration, only code and translations.

### D-009 — Keep every AI generation as a GenerationRun
**Context.** Testers want to bring back earlier generations, and a credit system may come later.
**Decision.** Every AI call is stored with its input, output snapshot, validation results per attempt, models used and token usage. The UI shows the latest 10 per requirement and kind, and "restore" copies a snapshot back.
**Consequences.** Full history and audit. Token usage is already there for credits (M5). The table grows over time, and old runs can be pruned later if needed.

### D-010 — Free-tier privacy caveat
**Context.** Google states that content sent on the Gemini free tier may be used to improve its products; paid-tier content isn't.
**Decision.** Use only sample or non-confidential requirements while on the free tier. Move to a paid tier before real client documents are used.
**Consequences.** This is recorded in `docs/ai-providers.md` and should be mentioned in the project report's limitations.

### D-011 — Synchronous generation for the demo
**Context.** AI generation can take 10–60 seconds, and the demo is close.
**Decision.** Generation endpoints respond when the pipeline finishes (no job queue). The UI shows a loading state.
**Consequences.** Simple to build. For heavy use, move to background jobs with polling (M5).

### D-012 — Gemini SDK: `@google/genai` with `models.generateContent`
**Context.** The old `@google/generative-ai` package is superseded by `@google/genai`. Google's newest examples use an `interactions` API, but the SDK still provides `models.generateContent`.
**Decision.** Use `@google/genai` (v2.24) with `ai.models.generateContent`, which supports a system instruction, a JSON-schema response (`responseJsonSchema`), a request timeout and token usage (`usageMetadata`). Remove `@google/generative-ai`.
**Consequences.** Only `ai/providers/gemini.provider.js` depends on the SDK, so a later API change touches one file.

### D-013 — Duplicate detection: exact duplicates fail, near-duplicates warn
**Context.** The plan first said "≥ 85% similar = duplicate". But boundary-value cases like "Enter age 17" and "Enter age 18" are deliberately almost identical text, and would have been rejected.
**Decision.** After normalising (case, spacing, punctuation; digits kept), identical titles, or identical steps + expected result, **fail**. Titles ≥ 92% similar (character-pair similarity, which also works for Thai) only **warn**. The AI validator also looks for semantic duplicates.
**Consequences.** Legitimate boundary cases pass. Subtle duplicates are flagged for the tester rather than blocking generation.

### D-014 — Which AI errors stop the pipeline
**Context.** Retrying costs free-tier requests, and some errors can't be fixed by retrying.
**Decision.**
- Quota/rate-limit errors, a rejected API key, and an unknown model name are **fatal**: the run stops at once as `FAILED` with a clear message.
- Invalid JSON or other temporary provider errors count as a failed attempt and are retried.
- If the **validator** is unavailable, the generator's output is kept but marked `NEEDS_REVIEW`. It's never auto-approved without an AI check.

**Consequences.** Fewer wasted calls, clear messages for configuration problems, and no unchecked output presented as validated.

### D-015 — Handling a slow or overloaded free-tier AI service
**Context.** The first real runs (2026-09-27) hit three service problems:
- `gemini-3.8-flash` answered "high demand" (503) several times.
- One request hung for 17 minutes.
- A whole run took 37 minutes, because the SDK re-sent every timed-out request and the pipeline treated timeouts as quality failures.

Separately, the `gemini-2.5-*` models turned out to be unavailable to new keys, and Gemini rejected list-size limits in our JSON schema.
**Decision.**
- **Service problems are handled in the provider, not by the 3 quality attempts:**
  - busy → wait and retry the same model twice (3 s, 8 s)
  - still busy, or no answer within 120 s → switch to a fallback model
  - fallback also failing → stop with "try again in a few minutes"
- We enforce the time limit ourselves: an abort signal **plus** a hard deadline (`Promise.race`) that stops waiting even if the SDK ignores the abort. We don't rely on the SDK's own retry, which also re-sends timed-out requests.
- **Default models** chosen by measurement: generator `gemini-3.5-flash` (fallback `gemini-3.7-flash`), validator `gemini-3.5-flash-lite` (fallback `gemini-3.1-flash-lite`).
- An invalid request (HTTP 400) stops at once.
- List-size limits (`minItems`/`maxItems`) aren't sent to the provider; zod still enforces them.
- The results record which model actually answered, and how long each call took.

**Consequences.** The worst case is bounded to minutes, not half an hour. Model names may need updating as Google retires models; the AI guide shows how to list the models a key can use.

### D-016 — Duplicate test cases also compare the precondition
**Context.** In a real run, two boundary cases ("link used at 29:59" and "at exactly 30:00") had identical steps and expected results and differed only in their precondition, and were wrongly flagged as duplicates (a refinement of D-013).
**Decision.** Two test cases are exact duplicates only if their precondition, steps and expected result are all the same (or their titles are).
**Consequences.** Legitimate boundary cases pass. Real duplicates are still caught.

### D-017 — One requirement page with 4 steps
**Context.** The first UI draft split the flow: requirements were added in a small form on the project page, then a 3-tab page (Setup / Review / Validate). A later design put everything on one page with 4 steps.
**Decision.** One page per requirement with the steps **01 Requirement · 02 Scenarios · 03 Test cases · 04 Report**. The same page creates a new requirement (`/requirements/new`). A step unlocks when the requirement's status reaches it (`DRAFT` → `SCENARIOS_READY` → `CASES_READY` → `REPORTED`), and the step is kept in the URL (`?step=`). Step 1 is a single column of numbered cards (describe → attach files → choose techniques), so first-time users read it top to bottom.
**Consequences.** Slices 4–6 fill in steps 2–4 on this page. The project page only lists requirements.

### D-018 — Document text goes into the editable details; files aren't stored
**Context.** Testers can attach PDF, DOCX, Markdown or TXT files. The AI can only use text, and testers should see exactly what the AI reads.
**Decision.** The backend extracts the text (`POST /api/documents/extract-text`) and returns it without storing the file. The page adds each file's text to the requirement details under a `--- from <file> ---` line, where the tester can check and edit it. Only the file names are saved (`sourceFileName`).
**Consequences.** No file storage is needed, and the text sent to the AI is always visible. The original files can't be downloaded again later. Scanned PDFs (images only) give no text; the page says so.

### D-019 — AI endpoints answer 201 with the run's status
**Context.** An AI run can fail for reasons that aren't server errors (busy service, free-tier limit), and even then it's saved in the history.
**Decision.** The technique-suggestion and scenario-draft endpoints always answer **201** with the saved `GenerationRun`. The page reads `status` (PASSED / NEEDS_REVIEW / FAILED) and `errorMessage`. HTTP errors (4xx/5xx) are kept for real problems: bad input, not found, bugs.
**Consequences.** The page shows AI problems as normal messages, and every attempt appears in the history. Node's request timeout is raised to 10 minutes because generation is synchronous (D-011).

### D-020 — No user API key; the server's key is used
**Context.** One design had a card where each tester pastes their own AI provider key.
**Decision.** Not built. Every request uses the server's key (`GEMINI_API_KEY` in `backend/.env`), as in Slice 2.
**Consequences.** It's simpler and safer: keys are never sent from browsers or stored per user. If the project later lets users bring their own key, it belongs with the credit system (M5).

### D-021 — Scenario priority: suggested by the AI, decided by the tester
**Context.** One design showed a High / Medium / Low priority on each scenario. The team wants testers to choose it, with a sensible default.
**Decision.** New `Scenario.priority` (HIGH / MEDIUM / LOW). When drafting, the AI suggests it based on risk: money, security, data loss or the main flow → high; cosmetic or rare cases → low. The tester can change it at any time with a dropdown on the scenario. Scenarios added by hand start as Medium.
**Consequences.** Testers get a useful default without extra work, and the report (Slice 6) can sort or filter by priority.

### D-022 — "Generate more" adds scenarios and checks them against the existing ones
**Context.** A first draft sometimes misses something, and redrafting throws away the tester's edits.
**Decision.** `scenario-drafts` takes `mode: "more"`. The AI receives the current scenarios as data and is asked for 1–10 new, non-overlapping ones. The duplicate check and the AI validator compare the new scenarios with the existing ones: a repeat fails and triggers a retry. Pairs of existing scenarios are never reported, because those are the tester's. The new scenarios are numbered after the current ones.
**Consequences.** Testers can grow a list step by step. It's still one GenerationRun of kind `SCENARIOS`; its `input.mode` records "more".

### D-023 — Every scenario run stores a full snapshot for restore
**Context.** "Restore any of the last 10 generations" has to work the same for a normal draft and for "generate more", whose AI output is only the new scenarios.
**Decision.** A run's `output` stores the **full scenario list right after the run** (for "more": existing + new), in one format (title, description, technique, priority, estimated cases, source). Restoring replaces the current scenarios with that list. FAILED runs have no snapshot and can't be restored.
**Consequences.** Restore is one simple operation. Manual edits made *after* a run aren't in any snapshot, so the Redraft and Restore dialogs warn that current edits will be replaced.

### D-024 — Recently deleted: 7-day soft delete
**Context.** The team wants deleted requirements, scenarios and test cases to be recoverable for a while.
**Decision.**
- `deletedAt` on Requirement, Scenario and TestCase. Delete sets it; queries skip those rows.
- History → Recently deleted lists them with the days left, and offers Restore and Delete forever.
- After **7 days** (`TRASH_DAYS`) the server removes them for good. It checks at start-up and every hour.
- A deleted requirement brings its scenarios, test cases and history back when restored.
- Redraft and Restore-a-draft replace the current scenarios directly, without using the bin: the draft history already keeps those versions.
- Scenario and test case numbers are unique among active rows only (checked in code), so a number can be taken while an old item waits in the bin. A restored item gets the next free number if its own is taken.

**Consequences.** Mistakes can be undone for a week. Every new query must filter `deletedAt: null`; Slice 5 must do this for test cases.

### D-025 — OpenRouter as the main AI provider
**Context.** The team wants one account that gives access to many models: free models now, paid models later once pricing is agreed. Gemini's free tier was often overloaded during development (D-015).
**Decision.**
- Add an OpenRouter provider (`ai/providers/openrouter.provider.js`) and make it the default whenever `OPENROUTER_API_KEY` is set.
- It uses the `openai` SDK with OpenRouter's address.
- It asks for structured JSON output first, and falls back to JSON mode with the schema in the prompt for models without it.
- The time limit, busy retries and fallback model are shared with the Gemini provider (`reliability.js`), so both behave the same.
- Gemini and the mock stay available.

**Consequences.**
- Moving to paid models is only an `.env` change: credits + model names.
- Free models allow 50 requests a day until $10 of credits has been bought (1,000 a day after). One scenario draft uses 2–6 requests.
- Free hosts may log prompts, so only non-confidential requirements should be used on free models.
- The default models are provisional until they're measured on real requirements.

### D-026 — The output language is decided in code, not by the model
**Context.** Free OpenRouter models didn't follow the rule "answer in the same language as the requirement" reliably: a Thai requirement got English scenarios (2026-11-06).
**Decision.** `detectLanguage()` counts Thai vs Latin letters in the requirement, and the majority wins. Every prompt (generator and validator) ends with an explicit `OUTPUT LANGUAGE: Thai` / `English` line.
**Consequences.** Predictable output language. A mixed requirement follows its main language, and Thai text with English product terms stays Thai. If a future requirement needs a third language, extend `detectLanguage` (or let the tester choose, as discussed).

### D-027 — Requirement images are read by a vision model into editable text
**Context.** Testers often have requirements as screenshots, scans, UI mock-ups or diagrams, not as text files.
**Decision.**
- Step 1 accepts PNG / JPG / WebP images (up to 5 MB each; a file-signature check refuses renamed files).
- A separate **vision** AI role transcribes the text exactly and describes diagrams and screens.
- The result is added to the requirement details as `--- from <image> (read by AI, please check) ---`, the same idea as documents (D-018). The image isn't stored, and the rest of the pipeline stays text-only.
- There's no AI validator for this step; the tester checks the text.
- An AI problem (busy, quota) returns an error for that image only; the other uploaded files still come back.
- Provider: **Gemini 3.5 Flash** when a Gemini key is set, even though OpenRouter handles the text steps. It was suggested by the partner company, and it was the only model that read a Thai swimlane diagram correctly; every free OpenRouter model failed or invented text.
  - If Gemini is busy or out of quota, the request goes to OpenRouter: `nemotron-3-nano-omni` (the best free OpenRouter reader on a simple Thai screenshot), then `gemma-4-31b`.

**Consequences.**
- Each image uses one AI request and usually 10–80 s, up to about 3 minutes when every host is busy.
- The vision role needs a Gemini key for the best results.
- Transcriptions can contain small errors, so the "please check" marking is essential.
- Images go to the free model hosts, so no confidential screenshots on free models.

### D-028 — Priority removed from scenarios
**Context.** Slice 4 added a risk priority (High / Medium / Low) that the AI suggested for each scenario. The final mock-up removed it from the scenarios step.
**Decision.** Drop `Scenario.priority` (and the unused `Scenario.selected`) from the database, the AI schema and prompt, the API and the screens. Older AI answers that still contain a priority are accepted; the field is ignored.
**Consequences.** Simpler scenario cards and a smaller AI answer. Priority returns where the mock-up has it: on defects (Slice 6).

### D-029 — Scenarios lock once they have test cases
**Context.** The mock-up regenerated **all** test cases when scenarios changed, and kept a snapshot of the scenarios to warn when they were out of date. Regenerating would throw away the tester's Pass/Fail results and edits.
**Decision.**
- A scenario with test cases is **locked**: it can't be edited, and the scenario list can't be drafted again or restored from an earlier draft (409).
- New scenarios can still be added or generated. "Generate test cases" only writes cases for scenarios that have none, and never replaces existing cases.
- Deleting a locked scenario deletes its test cases with it, after a warning; restoring the scenario brings exactly those cases back (`deletedWithScenario`). A scenario whose test cases are all deleted unlocks again.
- "Test cases may be out of date" therefore only means "scenarios without test cases", so no snapshot or comparison is needed.

**Consequences.** Test results are never lost by regenerating. To change a locked scenario, the tester deletes it (with its cases) and adds a new one. Simpler code than the mock-up's snapshot diff.

### D-030 — Test cases are generated in small batches, two at a time
**Context.** A test-case answer is the longest the AI writes. On free models, 8 scenarios in one request ran past the 120 s limit on both models; batches of 4 scenarios still failed in Thai (101 s for one batch); a whole generation took about 9 minutes when batches ran one after another.
**Decision.**
- Batches of at most **8 estimated test cases** (`MAX_CASES_PER_BATCH`), usually 2–3 scenarios; a scenario that alone asks for more goes in a batch of its own. _(Raised to 12 by D-041.)_
- **Two batches at a time** (`PARALLEL_BATCHES`); results are saved in scenario order, so TC numbers follow the scenarios.
- Each batch is its own GenerationRun; the runs of one click share a `generationId`, so History shows them as one entry.
- A failed batch stops the generation after its pair; batches that passed keep their cases, and the rest can be generated again.
- The 120 s limit stays: generation must not take longer than writing the cases by hand.

**Consequences.** With these settings, 26 Thai cases passed first try. More requests per generation than one big request (about 2 per batch), which matters for daily limits. Gemini's free tier allows 5 requests a minute, so a large requirement can reach that limit.

### D-031 — An empty AI answer counts as "busy"
**Context.** On 2026-11-12 an overloaded OpenRouter host answered 6 times in a row with no text (0 tokens). The pipeline treated it like a bad answer and retried the same model three times, without trying the fallback model.
**Decision.** In the OpenRouter provider an empty answer is an HTTP-503-like "busy" error: wait 3 s and retry, wait 8 s and retry, then the fallback model; if both are empty, the run stops at once with "busy, try again".
**Consequences.** A busy host no longer wastes the three attempts, and the fallback model gets its chance. A model that always answers empty for a given prompt costs two extra calls before the fallback.

### D-032 — Three more test design techniques: syntax, pairwise, use case
**Context.** The team asked for more techniques: syntax testing, combinatorial techniques, cause-effect graphing, scenario-based testing, random testing and "evidence-based". The system works only from requirement text and produces manual test cases, which a validator checks against the technique's rules, so a technique must fit that.
**Decision.**
- Added: **Syntax testing** (`syntax`), **Combinatorial (pairwise) testing** (`pairwise`) and **Use case (scenario-based) testing** (`useCase`, named so it isn't confused with the Scenarios step).
- Each has AI guidance that says **when it applies** ("use ONLY when the requirement defines an input format", "…several independent parameters"), and a validator rule.
- Not added for now (to be discussed with the team): **cause-effect graphing** (gives the same cases as a decision table; its graph can't be shown), **random testing** (needs many automated runs; a candidate for test scripts, Slice 7), and **"evidence-based"** (not a standard technique name; if experience-based was meant, error guessing fits).

**Consequences.** Seven techniques. The AI's pairwise sets are a reasonable pairwise-style selection, not a computed all-pairs set; an exact set would need code. No database change: techniques are stored as keys.

### D-033 — Image reads are logged in their own table
**Context.** Requirement images (D-027) were read without saving anything, so failures left no trace and time, tokens and accuracy couldn't be measured afterwards. `GenerationRun` can't hold them: every run belongs to a saved requirement, but images are read **before** the requirement is saved (the image often *is* the requirement).
**Decision.**
- A separate `ImageRead` table: one row per image read, **successful or failed**: user, file name, type, size, status, attempts, the model that answered, wall time, tokens, the text that was read, the format checks and the error message.
- The image itself is still never stored (D-027 unchanged).
- Saving the row can never fail the upload: a logging error only goes to the server log.
- Backend only for now: nothing new on screen, and no link to a requirement yet (the browser doesn't send one).

**Consequences.** Image reads can be measured like the other generations, and overloaded moments become evidence. Token counts for every AI call are now recorded, which the credit system (M5) needs. Showing image reads in History, and linking them to the requirement, would need a frontend change later.

### D-034 — Concrete test data is a test-case rule, not a scenario rule
**Context.** In Test 8 of the AI Test Log (2026-11-13), the GPT validator failed good use-case scenarios three times in a row because they "lack concrete school data". The use-case guidance asked for concrete data without saying at which level, and other guidance (boundary values "in the steps", pairwise combinations "in the precondition") also talks about test cases. Each failure made the AI rewrite every scenario. The scenarios ended "Needs review" after 3 attempts (140–158 s instead of 63 s), and the two real gaps the validator found were buried among these complaints.
**Decision.**
- The use-case guidance names both levels: **scenarios**, one per flow (main, alternative, exception), naming its start and visible end result, without made-up test data; **test cases** follow the flow step by step with concrete test data.
- The scenario prompt says not to invent test data (example names, codes, records) in scenario descriptions.
- The scenario validator is told that scenarios are outlines: missing test data or steps is never a fail or a warning, and technique guidance about steps, test data or preconditions applies to test cases. Values from the requirement (limits, conditions) still count for coverage.
- The test-case validator is unchanged: steps without concrete values are still a problem there.

**Consequences.** Scenario checks should pass sooner with a strict validator, and the review note should keep the real gaps. To be confirmed with one paid run of the same use case (logged in the AI Test Log).

### D-035 — One test-data plan shared by every test-case batch
**Context.** Test cases are written in batches (D-030) that can't see each other, so each batch made up its own test data. In Test 8 of the AI Test Log (2026-11-13), runs 1 and 3 used different school codes and formats across batches, and in run 2 one case deleted a school that later cases still needed, so the cases depended on their order.
**Decision.**
- Before the batches, one short AI call (`planTestData`, kind `TEST_DATA_PLAN`) writes a **test-data plan**: naming conventions and shared records (`exists` or `doesNotExist`). Generator only, no AI validator (like technique suggestion); format check (unique ids) and sensitive-data check; **at most 2 tries** (not 3), because the batches wait for it and still run without it.
- Every batch gets the same plan. **Shared records are read-only.** A case that adds, edits or deletes data sets up its own record in its precondition, with an id that includes its scenario number and position, so ids never clash across batches or later clicks.
- The test-case validator gets the plan; breaking it is a **warning only**, so it never costs a retry.
- The plan is stored on the requirement (`Requirement.testDataPlan`). Later clicks send it back and only add records; the code keeps existing records even if the AI changes them. It's cleared when no test cases are left.
- Only a PASSED plan is used. If planning fails, the batches run without a plan, as before: a plan must never block test cases.
- Backend only for now; the plan isn't shown on screen yet.

**Consequences.** One extra call per click (about 10–30 s and a few cents). Test cases share one set of data and can run in any order. Test cases restored from Recently deleted after the plan was cleared may use the old records. Showing the plan (in Step 3 or the downloaded table) is a later frontend part. To be confirmed with one paid run.



### D-036 — An assumed validation rule is stated, never invented silently
**Context.** The school use case says a name or code can be "invalid" but never says what makes it invalid. Every model invented a rule anyway: Hydrogen used values like "12345!@#" and "###$$$"; GPT-6 Luna (Test 9) treated its own test-data naming rules ("Test School" + a word, "SCH-" + 3 digits) as the system's rules. A tester can't tell a real rule from a guess. In the same runs, "exit at any point" got cases for only some of the flows it can interrupt (Luna missed View; Hydrogen covered only Edit).
**Decision.**
- Valid and invalid values come from the requirement. If it mentions invalid input without defining it, the case still uses a clearly wrong value, and its precondition starts with "Assumed rule (not in the requirement): …" so the tester can confirm it. Blank or missing values need no assumption.
- The test-data plan's conventions only name test data; they are never validation rules.
- The test-case validator **warns** (never fails) on an invalid value without a stated assumption.
- Use case: a flow that can happen during other flows (exit, cancel, timeout) names every flow it can interrupt and estimates one case per flow; the validator fails a scenario that doesn't name them, and then (existing rule) a named flow without a case. _(Replaced by D-038.)_
- Prompt examples were made neutral (no school codes, page headers or words from the test page), and the rule count of every prompt stayed the same: the new rules were merged into existing lines.

**Consequences.** Cases with guessed rules stay (the book has "invalid name" and "invalid code" cases too) but are marked. Prompts grew by about 240 words in total. To be confirmed with one run of the school use case (the user runs paid tests).

### D-037 — Defect screenshots on disk, served only through login
**Context.** Testers attach up to 3 screenshots to a defect (Slice 6). Screenshots of a system under test can show confidential screens, and uploaded files are a classic attack route: a file named `.png` can be anything, and an SVG can carry scripts that run when opened in the browser.
**Decision.**
- Files are stored on the server's disk under `UPLOAD_DIR/defects/<defectId>/` (default `backend/uploads`, git-ignored), under **random names**; the tester's file name is stored for display only. The database (`DefectImage`) holds the details.
- **No public folder:** an image is served only by `GET …/defects/:n/images/:id`, after login, to the defect's owner (404 for anyone else), with `nosniff`, `Content-Security-Policy: default-src 'none'` and `Cache-Control: private, no-store`.
- **Checked by content:** only PNG, JPEG and WebP, recognised by their first bytes, never by name or the browser's claimed type; SVG, GIF and anything else are refused. At most 5 MB each and 3 per defect.
- **Cleanup:** deleting a screenshot removes its file; a defect in Recently deleted keeps its files; deleting for good (the defect, or its requirement, project or user, through the database cascade) and the hourly purge run a **sweep** that removes folders of defects that no longer exist and stray files older than 10 minutes.

**Consequences.** No extra service or cloud storage is needed for the demo. Images can't be shown with a plain `<img src>` (the browser must send the login token), so the frontend fetches them (6b). Moving the backend into Docker or to several servers needs a shared volume, or object storage later.

### D-038 — No special rule for "exit at any point" (back to the original use-case prompt)
**Context.** D-036 made a flow that can happen at any point (exit, cancel) name every flow it can interrupt, and the validator failed scenarios that didn't. Two runs of the school use case with the rule (AI Test Log, Tests 10 and the eighth try) went opposite ways, decided by the judge: with Claude Haiku 5.5 as validator, Terra Pro wrote the ideal 5 exit cases; with GPT-6.1 Terra Pro as validator, it read "every flow" to include the alternative flows (invalid entry, not found, cancelled…), failed Meta Muse Ember's first attempt, and the retry estimated 14 exit cases (the book has 4). Without the rule, the strong generators (Terra Pro, Opus, Fable) covered every exit case anyway; only the cheaper Luna (1) and Hydrogen (3) missed some. The rule was also tuned to one test document.
**Decision.**
- The validator's use-case check is back to the original wording: "the main flow plus alternative and exception flows". A missed exit case no longer fails a run.
- The generator's use-case guidance has no sentence about such flows, as in the original prompt (commit `ecee711`). A softer sentence was tried first ("A flow that can happen at any point (e.g. exit, cancel, timeout) should be tested in the main places it can occur"), but with GPT-6.1 Terra Pro + Gemini 4 Carbon (tenth try) it read "main places" as the main stages inside each flow: 8 exit cases and 5 cancel cases (the book has 4 + 2), 40 estimated cases against 30 in the first run with the same models and no sentence. So it was removed.
- Principle: prompts are written for capable models; a rule is added only for a problem the strong models have too, or that no model can solve alone (like the shared test-data plan, D-035).
- The rest of D-036 (stated "Assumed rule" values, plan conventions aren't system rules, warn-only check) is unchanged.

**Consequences.** No forced retries or blown-up exit scenarios. A weaker model may sometimes miss an exit case (as Luna did, 17/18; Hydrogen 15/18). To be confirmed with one paid run; a clean comparison is the same generator and validator before and after this change. Future prompt changes should be checked on more than the school use case (the fixed test set in the roadmap ideas).

### D-039 — One AI generation at a time per requirement; never the mock in production
**Context.** A scenario draft or test-case generation runs for one to a few minutes. Refreshing the page only cancels the browser's request: the server finishes and saves the results, but the page didn't know, and a second click started a second run. For test cases that meant paying twice, duplicate test cases for the same scenarios, possibly two cases with the same TC number (the numbers were only kept unique by the code, with no database rule), and test-data plan records lost when the later run saved over the earlier one. Separately, with no API key the backend quietly falls back to the mock AI, which would put fake test cases in front of real users or a demo.
**Decision.**
- **A "generating" mark on the requirement** (`generatingKind`, `generatingSince`). It's set by one database update that only matches when there's no mark, so two clicks at the same moment can't both start. Scenario drafts ("replace" and "more") and test-case generation take it; a second request gets **409**. The work reads the scenarios, test cases and test-data plan only after the mark is set. Technique suggestion isn't guarded (it changes no scenarios or test cases).
- The mark is always cleared when the run ends (passed, failed or crashed), and only by the run that set it. **A mark older than 15 minutes is ignored** (requests stop after 10), so a backend that stopped mid-run can't block a requirement for good.
- The requirement detail returns `generating: { kind, since } | null`. The page then shows **"Still generating…"** in place of an error (also after a 409), disables the generate buttons (generate more, redraft, history, generate test cases, Step 1's draft), checks every 5 seconds, and shows the results when the run ends. Editing, adding and deleting scenarios stay allowed.
- **TC numbers are unique per requirement in the database** (`@@unique([requirementId, number])`, as defects already have). Deleted test cases keep their numbers, which numbering already counted, so no row breaks the rule.
- **With `NODE_ENV=production` the backend refuses to start if any AI role would use the mock.** The mock stays for development, tests and browser checks, where it's needed (no cost, the same answer every time, failures on demand; `MOCK_DELAY_MS` makes it slow for checks like this one).

**Consequences.** A refresh during a run is safe, and a second click can't duplicate work or numbers. A tester can't cancel a run; deleting a scenario while its test cases are being generated is still possible (rare, and the cases are then saved without it being shown). The mark lives in the database, so it also works with several backend instances.

### D-040 — The test completion report is built live, with a strict suggested verdict and risks to confirm
**Context.** Step 5 showed only coverage and pass rates. Slice 6 adds a full test completion report (decided with the team on 2026-11-14), modelled on ISO/IEC/IEEE 29119-3 (test completion report) and ISTQB: what was tested, the results, the defects, what's still risky and whether the requirement is ready.
**Decision.**
- The backend builds the report from the current data on every request (`GET …/report`), in one pure function (`services/report-builder.js`): header, summary, results per scenario, traceability (scenario → test cases → defects), defects by severity × status, **risks to confirm** and AI generation info.
- **Suggested verdict, strict:** READY only when every test case was run, none failed and no Critical or Major defect is open (Open or In progress). Otherwise NOT_READY with each reason (no test cases, n not run, n failed, the open serious defects). The tester's own conclusion comes with finalizing (6c-2); the verdict is a suggestion, not a decision.
- **Risks to confirm**, listed only when they apply: failed cases without a defect, cases not run, scenarios without test cases (marked out of date when test cases exist, which in this app is the out-of-date warning, since scenarios with cases are locked by D-029), AI runs whose notes aren't marked reviewed (NEEDS_REVIEW, or PASSED with warnings), and cases whose precondition states an "Assumed rule" (D-036).
- The report returns **codes**, not text (NOT_RUN, CRITICAL, technique keys), so the page shows it in English or Thai.
- AI info covers the runs behind what's on screen: number of runs and attempts, runs passed on the first try, runs that needed review, models, and **tokens** (the test-data plan calls included). No cost in money: prices change and differ per model.

- **Finalizing (6c-2)** saves the live report as a new **version** (`TestReport`: 1, 2, 3… per requirement; earlier versions never change) with the tester's conclusion, the verdict, whether risks were listed, and a **snapshot**: the report's data at that moment (not an image), so the page can show that version again exactly. The requirement becomes REPORTED.
  - Finalizing is allowed at any time once test cases exist, but a NOT_READY verdict needs `acceptOpenRisks: true` (the page asks "Finalize with open risks?"). It waits for a running generation (409, D-039), so a half-made list is never saved.
  - The tester's conclusion is saved as a draft on the requirement while writing (`reportConclusion`).
  - **"Changed since finalizing":** a SHA-256 fingerprint of the report's content (everything except the report date and the AI info, so a later GET or token counts don't count) is stored with each version and compared with the live report; an edited conclusion counts too.
  - REPORTED stays when the data changes afterwards (the page shows the change instead); it drops back only when no test cases are left. The versions are kept either way.
- Found while planning this: a scenario draft always set SCENARIOS_READY, so "Generate more" after test cases locked steps 3–5 (and would have dropped REPORTED). The draft now recounts the status (`refreshStatus`), like every other change.

- **Adapted, not copied, from the standards.** The test completion report in ISO/IEC/IEEE 29119-3 lists: summary of testing performed, deviations from planned testing, test completion evaluation, factors that blocked progress, test measures, residual risks, test deliverables, reusable test assets and lessons learned; the ISTQB Foundation syllabus v4.0.1 (5.3.2) lists a similar set. The report covers the summary, the measures, an evaluation against completion criteria (the suggested verdict) and the residual risks (risks to confirm, open defects). The app has no test planning step, so items that compare testing with a plan (deviations, the planned schedule and effort) aren't included and the completion criteria are fixed rather than defined by the tester. Factors that blocked progress and lessons learned are narrative: the conclusion box's placeholder asks the tester for them. Traceability (recommended by ISTQB 1.4.4) and the AI generation info were added.

**Consequences.** The report is always current, and every finalized version stays as it was, for showing later what was reported. "Assumed rule" is found by its English marker; a Thai answer that translates the marker isn't caught.

### D-041 — Test-case batches of 12 estimated cases on the paid models
**Context.** D-030 set batches of at most 8 estimated cases because free models were slow (about 13 Thai cases took 101 s against the 120 s limit per call). Every batch resends the same context: the rules, the techniques, the whole requirement, the test-data plan, and the validator's instructions. In the clear reading-room run (AI Test Log, Test 17: 98 cases in 16 batches) that repeated input was about 12,000 generator and 7,000 validator tokens per batch, roughly $0.026 a batch or 30% of the test-case cost. Across the 93 paid test-case calls so far, the slowest generator answer for a batch of 8 took 54.7 s (Terra Pro, Thai) and the average was 27.5 s; the slowest validator answer took 32.4 s.
**Decision.** `MAX_CASES_PER_BATCH` = 12 (the frontend's time estimate mirrors it). At the slowest rate seen (about 6–7 s per case) a batch of 12 takes about 80 s, still well inside the 120 s limit; 16 would come too close (about 105–110 s).
**Consequences.** About a third fewer batches on large requirements, about 10% cheaper there (estimated $0.15 on the $1.51 run); small requirements are unchanged. A failed batch now regenerates up to 12 cases instead of 8, and validators read longer answers. To be confirmed with one paid run of a large requirement (time per batch, cost, any timeouts).

### D-042 — Diagrams in requirement images are read as Mermaid
**Context.** The image reader described diagrams in prose under "Diagram/screen:". Prose is hard to check: a missing arrow or a wrong branch label hides inside a paragraph, and the tester can't compare it with the picture at a glance. Passing the original image to every generator call instead was rejected: the tester couldn't see or fix what the AI understood, each test-case batch would read the image again (possibly differently), and the image would be resent and billed in every call.
**Decision.**
- The reader answers `{ text, diagrams: [{ title, mermaid }] }`. Flowcharts, swimlanes (one `subgraph` per lane), state, sequence, ER and class diagrams become **Mermaid** code; the first line must be `flowchart TD|LR`, `stateDiagram-v2`, `sequenceDiagram`, `erDiagram` or `classDiagram`. IDs are ASCII, labels are quoted and exact (Thai stays Thai), arrow labels keep their conditions, nothing is added. Tables become Markdown tables; UI screens and other visuals are still described in prose.
- A code check rejects a diagram that doesn't start with an allowed type (retried with the issue, max 3 attempts). The full syntax check is in the browser, because Mermaid needs a DOM.
- Each diagram goes into the editable details as `Diagram: <title>` + a fenced ```` ```mermaid ```` block. The text stays the single source of truth: no database or API change.
- Step 1 draws every Mermaid block under the details (`DiagramPreview`, Mermaid 11.17.2, loaded only when a block exists, `securityLevel: "strict"`), live while the tester edits; broken code shows Mermaid's error and blocks nothing.
- When the requirement contains a Mermaid block, one sentence before `<requirement>` tells every AI step to treat its nodes, states and labelled arrows as part of the requirement. Other requirements get exactly the same prompts as before.

**Consequences.** The tester checks a diagram by comparing two pictures, and fixes it by editing a few lines of code. Generators get every transition spelled out. Answers are slightly longer (same number of calls). Large or messy diagrams may produce Mermaid that can't be drawn; the code is still kept and used. To be confirmed with paid reads of a Thai swimlane, a state diagram and a UI screenshot. PDFs: see D-043.

### D-043 — PDFs are read page by page, with the vision AI only where code can't
**Context.** PDFs were read by code only (all pages merged). A scanned page has no text layer and came back empty; a diagram or screenshot inside a PDF was lost, or only its loose labels appeared in a jumbled order; and the tester couldn't tell which pages lost content. Sending every PDF to the AI would be slow, paid for every page, and less exact than code on normal text.
**Decision.**
- Code reads every page (`readPdfPages`, unpdf). Each page gets a tag from pdf.js: `empty` (fewer than 20 letters or digits), `picture` (an image of at least 100×100 px, so logos are skipped), `drawing` (≥ 40 drawn paths) or none. Pages are joined with one blank line (before: pdf.js's own page joining; same text otherwise).
- `empty` pages (scans) are read by the vision AI **automatically** on upload, at most 10 per file. `picture` and `drawing` pages are only **suggested**: table lines look like a drawing and a photo may not matter, so the tester chooses in a "Read pages with AI" chooser (never pre-ticked; at most 10 pages per read). New endpoint `POST /api/documents/read-pdf-pages`; the PDF isn't stored, the browser sends it again.
- Each chosen page is cut out as a one-page PDF (`pdf-lib` 1.17.1) and read by the same reader as images (same rules, Mermaid diagrams from D-042), 3 pages at a time. OpenRouter gets it as a `file` part with the `file-parser` plugin, engine `native`, so the model sees the page and its text layer; Gemini takes the PDF as inline data. Not rendered to PNG: Node has no canvas without a native library, and the text layer helps the model.
- An AI page stands in its place in the PDF's block under `[Page N — read by AI]`, and the header names the AI pages. If the tester has edited the block, AI pages are added as a block of their own instead, so nothing typed is overwritten. Every page read is logged in `ImageRead` as `<file> (page N)` (D-033); no database change.

**Consequences.** Scanned PDFs work without converting them to images; diagram pages get Mermaid drawings. The tester controls what costs money, except the scanned pages (up to 10 reads per upload). Picture/drawing tags are hints, not certainty. A reopened requirement can't read pages again until the PDF is attached again (files aren't stored).
