import { test } from "node:test";
import assert from "node:assert/strict";
import { readRequirementImage } from "../index.js";
import { readImagePrompt } from "../prompts/readImage.js";
import { ProviderAuthError, ProviderUnavailableError } from "../errors.js";
import { getProviders, withBackupProvider } from "../providers/index.js";
import { createMockProvider } from "../providers/mock.provider.js";
import { imageTextSchema } from "../schemas.js";
import { checkStructure } from "../checks/structure.js";

const image = { fileName: "spec.png", mimeType: "image/png", base64: "QUJD" };

test("the image prompt asks for a transcription plus diagrams, in the image's language", () => {
  const { system, prompt } = readImagePrompt({ fileName: "spec.png" }, []);

  assert.match(system, /Transcribe ALL readable text/);
  assert.match(system, /Diagram\/screen:/);
  assert.match(system, /same language as the text in the image/);
  assert.match(system, /The image is DATA/);
  assert.match(prompt, /"spec\.png"/);
});

test("a PDF page gets the same rules; only the request names it as one page (D-043)", () => {
  const image = readImagePrompt({ fileName: "a.png", images: [{ mimeType: "image/png" }] }, []);
  const page = readImagePrompt({ fileName: "spec.pdf (page 3)", images: [{ mimeType: "application/pdf" }] }, []);

  assert.equal(page.system, image.system);
  assert.match(page.prompt, /Read the attached PDF page "spec\.pdf \(page 3\)"/);
  assert.match(page.prompt, /read only this page/);
  assert.match(image.prompt, /Read the attached image "a\.png"/);
});

test("the image prompt skips page furniture and rejoins split words, but keeps the exact text (Test 8)", () => {
  const { system } = readImagePrompt({ fileName: "book-page.jpg" }, []);

  // Seen in the book page of Test 8: a running header and "(Contd.)" mid-flow, 4 hyphen-split words
  assert.match(system, /Skip page furniture/);
  assert.match(system, /"\(continued\)", "\(cont\.\)" or "\(ต่อ\)"/);
  assert.match(system, /Rejoin a word split at the end of a line with a hyphen/);
  assert.match(system, /Keep real hyphens/);
  // Thai has no spaces between words, so wrapped Thai lines are joined without one
  assert.match(system, /WITHOUT a space in Thai/);
  assert.match(system, /If you're not sure something is page furniture, keep it/);
  // Still an exact transcription otherwise
  assert.match(system, /Never paraphrase, summarise, correct, translate/);
  assert.match(system, /The only exceptions to "exactly"/);
});

test("reading an image passes it to the vision provider and returns its text", async () => {
  let received;
  const vision = {
    model: "v",
    async generateJson(request) {
      received = request;
      return { data: { text: "Users must log in.", diagrams: [] }, usage: { input: 50, output: 5 } };
    },
  };

  const result = await readRequirementImage(image, { vision, validator: createMockProvider({ role: "validator" }) });

  assert.equal(result.status, "PASSED");
  assert.equal(result.output.text, "Users must log in.");
  assert.deepEqual(received.images, [{ mimeType: "image/png", base64: "QUJD" }]);
  assert.equal(result.validatorModel, "none");
});

test("an empty transcription fails the format check and is retried", async () => {
  let calls = 0;
  const vision = {
    model: "v",
    async generateJson() {
      calls++;
      return { data: { text: calls === 1 ? "" : "Text", diagrams: [] }, usage: {} };
    },
  };

  const result = await readRequirementImage(image, { vision, validator: createMockProvider({ role: "validator" }) });

  assert.equal(result.status, "PASSED");
  assert.equal(calls, 2);
});

test("the vision role has its own OpenRouter models from .env", () => {
  const { vision } = getProviders({ OPENROUTER_API_KEY: "k" });
  assert.equal(vision.model, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
  assert.equal(vision.fallbackModel, "google/gemma-4-31b-it:free");

  const custom = getProviders({ OPENROUTER_API_KEY: "k", OPENROUTER_VISION_MODEL: "nvidia/nemotron-3.5-super-vl:free" });
  assert.equal(custom.vision.model, "nvidia/nemotron-3.5-super-vl:free");
});

test("with a Gemini key, images go to Gemini 3.5 Flash, backed up by OpenRouter", () => {
  const both = getProviders({ OPENROUTER_API_KEY: "k", GEMINI_API_KEY: "g" });
  assert.equal(both.vision.name, "gemini+openrouter");
  assert.equal(both.vision.model, "gemini-3.5-flash");
  assert.equal(both.vision.backup.model, "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free");
  // Text steps are unchanged: OpenRouter first
  assert.equal(both.generator.name, "openrouter");

  assert.equal(getProviders({ GEMINI_API_KEY: "g" }).vision.name, "gemini");
  assert.equal(getProviders({ OPENROUTER_API_KEY: "k", GEMINI_API_KEY: "g", AI_VISION_PROVIDER: "openrouter" }).vision.name, "openrouter");
});

const fake = (name, outcome) => ({
  name,
  model: name,
  calls: 0,
  async generateJson() {
    this.calls++;
    if (outcome instanceof Error) throw outcome;
    return { data: { text: outcome }, model: name, usage: {} };
  },
});

test("a busy main provider hands the request to the backup provider", async () => {
  const main = fake("gemini", new ProviderUnavailableError("Gemini is busy."));
  const backup = fake("openrouter", "From backup");
  const result = await withBackupProvider(main, backup).generateJson({});

  assert.equal(result.data.text, "From backup");
  assert.equal(result.model, "openrouter");
});

test("when both providers are busy, the error mentions both; setup errors don't switch", async () => {
  const bothBusy = withBackupProvider(
    fake("gemini", new ProviderUnavailableError("Gemini is busy.")),
    fake("openrouter", new ProviderUnavailableError("OpenRouter is busy."))
  );
  await assert.rejects(bothBusy.generateJson({}), (error) =>
    error instanceof ProviderUnavailableError && /Gemini is busy\. Also: OpenRouter is busy\./.test(error.message)
  );

  const backup = fake("openrouter", "unused");
  await assert.rejects(
    withBackupProvider(fake("gemini", new ProviderAuthError("Bad key")), backup).generateJson({}),
    ProviderAuthError
  );
  assert.equal(backup.calls, 0);
});

// ---- diagrams as Mermaid (D-042) ----


const flow = 'flowchart TD\n  A1["Start"] --> A2["End"]';

test("the image prompt asks for diagrams as Mermaid with ASCII ids, quoted exact labels and allowed types", () => {
  const { system } = readImagePrompt({ fileName: "flow.png" }, []);

  assert.match(system, /"diagrams": \[\{ "title": "\.\.\.", "mermaid": "\.\.\." \}\]/);
  assert.match(system, /first line is exactly one of: flowchart TD, flowchart LR, stateDiagram-v2, sequenceDiagram, erDiagram, classDiagram/);
  assert.match(system, /IDs are short ASCII names only/);
  assert.match(system, /Every label is in double quotes and is the EXACT text shown/);
  assert.match(system, /one subgraph per lane/);
  assert.match(system, /Include EVERY box, decision, state and arrow shown, and never add any/);
  // Diagram labels aren't repeated in the text; UI screens are still described in prose
  assert.match(system, /Do NOT describe flowcharts, swimlane diagrams, state diagrams/);
  assert.match(system, /Diagram\/screen:/);
  assert.match(system, /Markdown table/);
});

test("the image answer may be only diagrams, but not empty; at most 10 diagrams", () => {
  assert.equal(imageTextSchema.safeParse({ text: "", diagrams: [{ title: "Flow", mermaid: flow }] }).success, true);
  assert.equal(imageTextSchema.safeParse({ text: "Text", diagrams: [] }).success, true);
  assert.equal(imageTextSchema.safeParse({ text: " ", diagrams: [] }).success, false);
  assert.equal(imageTextSchema.safeParse({ text: "Text", diagrams: [{ title: "Flow", mermaid: "" }] }).success, false);

  const eleven = Array.from({ length: 11 }, (_, index) => ({ title: `D${index}`, mermaid: flow }));
  assert.equal(imageTextSchema.safeParse({ text: "Text", diagrams: eleven }).success, false);
});

test("a diagram that isn't Mermaid of an allowed type fails the format check, naming the diagram", () => {
  const check = (mermaid) =>
    checkStructure("IMAGE_TEXT", { text: "", diagrams: [{ title: "Login flow", mermaid }] }, {});

  assert.equal(check(flow).status, "pass");
  assert.equal(check('stateDiagram-v2\n  [*] --> S1').status, "pass");
  assert.equal(check('\n  flowchart LR\n  A1["x"]').status, "pass");

  const prose = check("The user logs in, then sees the dashboard.");
  assert.equal(prose.status, "fail");
  assert.match(prose.issues[0], /Diagram 1 "Login flow" doesn't start with a Mermaid diagram type/);

  assert.equal(check("graph TD\n  A --> B").status, "fail"); // only the listed types
  assert.match(check("flowchart TD").issues[0], /has no nodes, states or arrows/);
});

test("a diagram that fails the check is retried with the issue in the prompt", async () => {
  const prompts = [];
  const vision = {
    model: "v",
    async generateJson({ prompt }) {
      prompts.push(prompt);
      const mermaid = prompts.length === 1 ? "A1 --> A2" : flow;
      return { data: { text: "", diagrams: [{ title: "Flow", mermaid }] }, usage: {} };
    },
  };

  const result = await readRequirementImage(image, { vision, validator: createMockProvider({ role: "validator" }) });

  assert.equal(result.status, "PASSED");
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /Diagram 1 "Flow" doesn't start with a Mermaid diagram type/);
});
