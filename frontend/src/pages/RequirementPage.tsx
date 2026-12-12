import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  createRequirement,
  deleteRequirement,
  draftScenarios,
  extractText,
  formatRequirementCode,
  getRequirement,
  readPdfPages,
  suggestTechniques,
  TECHNIQUE_KEYS,
  updateRequirement,
  type RequirementDetail,
  type RequirementStatus,
  type TechniqueSuggestion,
} from "../services/requirements";
import RequirementStep, {
  type Busy,
  type RequirementForm,
} from "../components/requirement/RequirementStep";
import GenerationRunning from "../components/requirement/GenerationRunning";
import ScenariosStep from "../components/requirement/ScenariosStep";
import ReportStep from "../components/requirement/ReportStep";
import StepPlaceholder from "../components/requirement/StepPlaceholder";
import TestCasesStep from "../components/requirement/TestCasesStep";
import type { Attachment, ReadingPages } from "../components/requirement/SpecificationFiles";
import StepTabs from "../components/requirement/StepTabs";
import { isStepUnlocked, STEPS, type Step } from "../components/requirement/steps";
import BackLink from "../components/ui/BackLink";
import Badge, { type BadgeTone } from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Modal from "../components/ui/Modal";
import PageHeader from "../components/ui/PageHeader";
import Spinner from "../components/ui/Spinner";
import { ApiError } from "../services/http";
import { isImageFileName } from "../utils/files";
import { aiPagesBlock, pdfBlock, withAiPages, type PdfPage } from "../utils/pdfPages";

const EMPTY_FORM: RequirementForm = { title: "", text: "", techniques: [] };

const STATUS_TONE: Record<RequirementStatus, BadgeTone> = {
  DRAFT: "neutral",
  SCENARIOS_READY: "info",
  CASES_READY: "info",
  REPORTED: "success",
};

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((item) => b.includes(item));

// Saved file names are one string: "spec.pdf, rules.docx"
const joinFileNames = (attachments: Attachment[]) =>
  attachments.map((attachment) => attachment.fileName).join(", ").slice(0, 255) || null;

const splitFileNames = (sourceFileName: string | null): Attachment[] =>
  (sourceFileName ?? "")
    .split(", ")
    .filter(Boolean)
    .map((fileName) => ({ fileName, size: null, blocks: [], readByAi: isImageFileName(fileName) }));

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

// One page for the whole requirement flow:
//   /projects/:projectId/requirements/new   → step 1 for a new requirement
//   /projects/:projectId/requirements/3     → REQ-0003, step from ?step=
function RequirementPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const projectId = Number(params.projectId);
  const number = params.requirementNumber === "new" ? null : Number(params.requirementNumber);

  const [detail, setDetail] = useState<RequirementDetail | null>(null);
  const [form, setForm] = useState<RequirementForm>(EMPTY_FORM);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [readingFiles, setReadingFiles] = useState<string[]>([]);
  const [readingPages, setReadingPages] = useState<ReadingPages | null>(null);
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<TechniqueSuggestion[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(number !== null);
  const [notFound, setNotFound] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // "The generation has finished", after a "Still generating…" wait
  const [finishedNotice, setFinishedNotice] = useState(false);

  // The requirement on screen. After the first save the URL changes from "new"
  // to the new number — this stops that change from reloading the page.
  const shownNumber = useRef<number | null>(null);

  useEffect(() => {
    if (number === null || number === shownNumber.current) {
      return;
    }

    let cancelled = false;

    getRequirement(projectId, number)
      .then((data) => {
        if (cancelled) {
          return;
        }

        shownNumber.current = data.number;
        setDetail(data);
        setForm({ title: data.title, text: data.text, techniques: data.techniques });
        setAttachments(splitFileNames(data.sourceFileName));
        setSuggestions([]);
      })
      .catch((error) => {
        console.error("Failed to load requirement:", error);

        if (!cancelled) {
          setNotFound(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, number]);

  // The current step lives in the URL (?step=scenarios) so refresh/back keep it
  const [searchParams, setSearchParams] = useSearchParams();
  const stepParam = searchParams.get("step") as Step;
  const status = detail?.status ?? null;
  const step: Step =
    STEPS.includes(stepParam) && isStepUnlocked(stepParam, status) ? stepParam : "requirement";
  const goToStep = (next: Step) => setSearchParams({ step: next });

  const sourceFileName = joinFileNames(attachments);
  const isDirty =
    detail === null ||
    form.title.trim() !== detail.title ||
    form.text.trim() !== detail.text ||
    !sameList(form.techniques, detail.techniques) ||
    sourceFileName !== detail.sourceFileName;
  const hasScenarios = (detail?.scenarioCount ?? 0) > 0;
  // D-029: scenarios with test cases are locked, so they can't be drafted again
  const hasTestCases = (detail?.testCaseCount ?? 0) > 0;

  const changeForm = (changes: Partial<RequirementForm>) =>
    setForm((current) => ({ ...current, ...changes }));

  // Steps 2 and 3 report what changed so the header, tabs and other steps stay in sync
  const changeDetail = (changes: Partial<RequirementDetail>) =>
    setDetail((current) => current && { ...current, ...changes });

  // Saves the form (create or update) and returns the requirement number
  const save = async () => {
    const input = { ...form, sourceFileName };

    if (!detail) {
      const created = await createRequirement(projectId, input);

      shownNumber.current = created.number;
      setDetail({
        ...created,
        text: form.text.trim(),
        scenarios: [],
        testCases: [],
        testCaseCount: 0,
        defectCount: 0,
        latestScenarioRun: null,
        latestCaseRun: null,
        caseRuns: [],
        generating: null,
      });
      navigate(`/projects/${projectId}/requirements/${created.number}`, { replace: true });

      return created.number;
    }

    if (isDirty) {
      const updated = await updateRequirement(projectId, detail.number, input);
      setDetail((current) => current && { ...current, ...updated, text: form.text.trim() });
    }

    return detail.number;
  };

  // A generation still running on the server (D-039): generate buttons wait
  const running = detail?.generating ?? null;

  // The run behind "Still generating…" finished: show its results
  const handleGenerationFinished = useCallback((fresh: RequirementDetail) => {
    setDetail(fresh);
    setFinishedNotice(true);
  }, []);

  // After a 409: if another generation is running, show "Still generating…"
  // instead of an error. Returns true when that was the reason.
  const showRunningGeneration = useCallback(async () => {
    if (number === null) {
      return false;
    }

    const fresh = await getRequirement(projectId, number);

    if (!fresh.generating) {
      return false;
    }

    setDetail((current) => current && { ...current, generating: fresh.generating });
    return true;
  }, [projectId, number]);

  // Runs one action with the busy state + error message handled
  const run = async (kind: Exclude<Busy, null>, action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    setFinishedNotice(false);

    try {
      await action();
    } catch (error) {
      console.error(`Failed (${kind}):`, error);

      const elsewhere =
        error instanceof ApiError && error.status === 409 && (await showRunningGeneration().catch(() => false));

      if (!elsewhere) {
        setError(errorText(error));
      }
    } finally {
      setBusy(null);
    }
  };

  const handleSave = () =>
    run("saving", async () => {
      await save();
    });

  const handleSuggest = () =>
    run("suggesting", async () => {
      const saved = await save();
      const result = await suggestTechniques(projectId, saved);

      if (result.status === "FAILED" || !result.output) {
        setError(t("requirementPage.aiFailed", { message: result.errorMessage }));
        return;
      }

      const suggested = result.output.suggestions.filter((item) =>
        TECHNIQUE_KEYS.includes(item.technique)
      );

      setSuggestions(suggested);
      changeForm({ techniques: [...new Set(suggested.map((item) => item.technique))] });
    });

  // With test cases the scenarios can't be redrafted: save, then open step 2
  const handleOpenScenarios = () =>
    run("saving", async () => {
      await save();
      goToStep("scenarios");
    });

  const handleDraft = () =>
    run("drafting", async () => {
      const saved = await save();
      const result = await draftScenarios(projectId, saved);

      if (result.run.status === "FAILED") {
        setDetail((current) => current && { ...current, latestScenarioRun: result.run });
        setError(t("requirementPage.aiFailed", { message: result.run.errorMessage }));
        return;
      }

      setDetail(
        (current) =>
          current && {
            ...current,
            status: "SCENARIOS_READY",
            scenarios: result.scenarios,
            scenarioCount: result.scenarios.length,
            latestScenarioRun: result.run,
          }
      );
      navigate(`/projects/${projectId}/requirements/${saved}?step=scenarios`);
    });

  const handleDelete = () =>
    run("deleting", async () => {
      if (detail) {
        await deleteRequirement(projectId, detail.number);
      }

      navigate(`/projects/${projectId}`);
    });

  // Read the files' text and add it to the details, one block per file
  const handleFiles = async (files: File[]) => {
    const newFiles = files.filter(
      (file) => !attachments.some((attachment) => attachment.fileName === file.name)
    );

    if (newFiles.length === 0) {
      return;
    }

    setReadingFiles(newFiles.map((file) => file.name));
    setFileProblems([]);

    try {
      const documents = await extractText(newFiles);
      const added: Attachment[] = [];
      const problems: string[] = [];
      let text = form.text.trim();

      for (const document of documents) {
        const readByAi = document.readBy === "ai";
        const file = newFiles.find((item) => item.name === document.fileName);

        // PDF pages the AI couldn't read (D-043); the rest of the PDF still counts
        problems.push(...pageProblems(document.fileName, document.pages ?? []));

        if (document.error) {
          problems.push(
            t("specificationFiles.aiFailed", { name: document.fileName, message: document.error })
          );
          continue;
        }

        if (!document.text) {
          const noTextKey = readByAi
            ? "specificationFiles.noTextImage"
            : document.pages
              ? "pdfPages.noText"
              : "specificationFiles.noText";
          problems.push(t(noTextKey, { name: document.fileName }));

          // A PDF without text stays attached, so its pages can be read with AI
          if (document.pages && file) {
            added.push({
              fileName: document.fileName,
              size: document.size,
              blocks: [],
              file,
              pages: document.pages,
            });
          }

          continue;
        }

        // AI-read text is marked in the details too, so it's still visible after
        // saving. A PDF's header names the pages the AI read (D-043).
        const header = readByAi
          ? `--- from ${document.fileName} (read by AI, please check) ---`
          : `--- from ${document.fileName} ---`;
        const block = document.pages
          ? pdfBlock(document.fileName, document.pages)
          : `${header}\n${document.text}`;

        text = text ? `${text}\n\n${block}` : block;
        added.push({
          fileName: document.fileName,
          size: document.size,
          blocks: [block],
          readByAi,
          previewUrl: readByAi && file ? URL.createObjectURL(file) : null,
          // Kept so pages can be read with AI later in this visit
          ...(document.pages && { file, pages: document.pages }),
        });
      }

      setFileProblems(problems);
      setAttachments((current) => [...current, ...added]);
      changeForm({
        text,
        // A new requirement gets the first file's name as its title
        title: form.title || (added[0]?.fileName.replace(/\.[^.]+$/, "") ?? ""),
      });
    } catch (error) {
      console.error("Failed to read files:", error);
      setFileProblems([errorText(error)]);
    } finally {
      setReadingFiles([]);
    }
  };

  const pageProblems = (fileName: string, pages: { number: number; error: string | null }[]) =>
    pages
      .filter((page) => page.error)
      .map((page) =>
        t("pdfPages.pageFailed", { name: fileName, number: page.number, message: page.error })
      );

  // Read chosen PDF pages with the AI (D-043). Each page's text takes the place of
  // what code read, if the PDF's block is unedited; otherwise it's added below.
  const handleReadPages = async (fileName: string, numbers: number[]) => {
    const attachment = attachments.find((item) => item.fileName === fileName);

    if (!attachment?.file || !attachment.pages) {
      return;
    }

    setReadingPages({ fileName, count: numbers.length });
    setFileProblems([]);

    try {
      const { pages: read } = await readPdfPages(attachment.file, numbers);
      const problems = pageProblems(fileName, read);
      const pages: PdfPage[] = withAiPages(attachment.pages, read);
      const [block, ...extra] = attachment.blocks;
      let blocks = attachment.blocks;
      let text = form.text;

      if (read.some((page) => page.text)) {
        if (block === undefined || text.includes(block)) {
          // Unedited (or not added yet): rebuild the PDF's block with the new pages
          const rebuilt = pdfBlock(fileName, pages);
          text =
            block === undefined
              ? [text.trim(), rebuilt].filter(Boolean).join("\n\n")
              : text.replace(block, rebuilt);
          blocks = [rebuilt, ...extra];
        } else {
          // Edited: keep the tester's text and add the AI pages as a block of their own
          const added = aiPagesBlock(fileName, read);
          text = `${text.trim()}\n\n${added}`;
          blocks = [...attachment.blocks, added];
          problems.push(t("pdfPages.addedBelow", { name: fileName }));
        }
      }

      setFileProblems(problems);
      setAttachments((current) =>
        current.map((item) => (item.fileName === fileName ? { ...item, pages, blocks } : item))
      );

      if (text !== form.text) {
        changeForm({ text, title: form.title || fileName.replace(/\.[^.]+$/, "") });
      }
    } catch (error) {
      console.error("Failed to read PDF pages:", error);
      setFileProblems([errorText(error)]);
    } finally {
      setReadingPages(null);
    }
  };

  // Remove a file, and its text too if the tester hasn't edited that part
  const handleRemoveFile = (fileName: string) => {
    const attachment = attachments.find((item) => item.fileName === fileName);

    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }

    // Each block the tester hasn't edited
    const text = (attachment?.blocks ?? []).reduce(
      (current, block) => (current.includes(block) ? current.replace(block, "") : current),
      form.text
    );

    if (text !== form.text) {
      changeForm({ text: text.replace(/\n{3,}/g, "\n\n").trim() });
    }

    setAttachments((current) => current.filter((item) => item.fileName !== fileName));
  };

  const statusBadge =
    busy === "drafting" || busy === "suggesting" ? (
      <Badge tone="info">{t("requirementPage.working")}</Badge>
    ) : status ? (
      <Badge tone={STATUS_TONE[status]}>{t(`requirementStatus.${status}`)}</Badge>
    ) : null;

  const complete = form.title.trim() !== "" && form.text.trim() !== "";
  const locked = busy !== null || readingFiles.length > 0 || readingPages !== null;

  return (
    <main className="space-y-5">
      {/* The page's own navigation isn't printed: on paper the report stands alone */}
      <div className="print:hidden">
        <BackLink to={`/projects/${projectId}`}>{t("requirementPage.backToProject")}</BackLink>
      </div>

      {loading && <Spinner label={t("common.loading")} />}

      {notFound && <p className="text-danger">{t("requirementPage.notFound")}</p>}

      {!loading && !notFound && (
        <>
          <div className="space-y-5 print:hidden">
          <PageHeader
            eyebrow={detail ? formatRequirementCode(detail.number) : t("requirementPage.newEyebrow")}
            eyebrowMono={detail !== null}
            title={detail ? detail.title : t("requirementPage.newTitle")}
            description={step === "requirement" ? t("requirementPage.description") : undefined}
            actions={
              <>
                {statusBadge}

                {step === "requirement" &&
                  (hasTestCases ? (
                    <Button onClick={handleOpenScenarios} disabled={locked || !complete}>
                      {t("requirementStep.openScenarios")}
                      <span aria-hidden="true">→</span>
                    </Button>
                  ) : (
                    <Button onClick={handleDraft} disabled={locked || !complete || running !== null}>
                      {hasScenarios ? t("requirementStep.redraft") : t("requirementStep.draft")}
                      <span aria-hidden="true">→</span>
                    </Button>
                  ))}
              </>
            }
          />

          <StepTabs active={step} status={status} onChange={goToStep} />

          {detail && running && (
            <GenerationRunning
              projectId={projectId}
              requirementNumber={detail.number}
              generating={running}
              onFinished={handleGenerationFinished}
            />
          )}

          {finishedNotice && !running && (
            <p role="status" className="rounded-2xl bg-success/10 px-4 py-3 text-sm text-success">
              {t("generationRunning.finished")}
            </p>
          )}
          </div>

          {step === "requirement" && (
            <RequirementStep
              form={form}
              onChange={changeForm}
              attachments={attachments}
              readingFiles={readingFiles}
              readingPages={readingPages}
              fileProblems={fileProblems}
              onFiles={handleFiles}
              onRemoveFile={handleRemoveFile}
              onReadPages={handleReadPages}
              suggestions={suggestions}
              onSuggest={handleSuggest}
              busy={busy ?? (readingFiles.length > 0 || readingPages ? "reading" : null)}
              error={error}
              isSaved={detail !== null}
              isDirty={isDirty}
              hasScenarios={hasScenarios}
              hasTestCases={hasTestCases}
              textChanged={hasScenarios && detail !== null && form.text.trim() !== detail.text}
              onSave={handleSave}
              onDraft={hasTestCases ? handleOpenScenarios : handleDraft}
              generationRunning={running !== null}
              onDelete={() => setConfirmDelete(true)}
            />
          )}

          {step === "scenarios" && detail && (
            <ScenariosStep
              projectId={projectId}
              requirementNumber={detail.number}
              scenarios={detail.scenarios}
              testCases={detail.testCases}
              latestRun={detail.latestScenarioRun}
              onChange={changeDetail}
              onGoToTestCases={() => goToStep("testCases")}
              generationRunning={running !== null}
              onConflict={showRunningGeneration}
            />
          )}

          {step === "testCases" && detail && (
            <TestCasesStep
              projectId={projectId}
              requirementNumber={detail.number}
              scenarios={detail.scenarios}
              testCases={detail.testCases}
              caseRuns={detail.caseRuns}
              onChange={changeDetail}
              onBack={() => goToStep("scenarios")}
              onNext={() => goToStep("testScripts")}
            />
          )}

          {step === "testScripts" && (
            <StepPlaceholder onBack={() => goToStep("testCases")} onSkip={() => goToStep("report")} />
          )}

          {step === "report" && detail && (
            <ReportStep
              projectId={projectId}
              requirementNumber={detail.number}
              requirementTitle={detail.title}
              scenarios={detail.scenarios}
              testCases={detail.testCases}
              onGoToStep={goToStep}
              onChange={changeDetail}
              onConflict={showRunningGeneration}
            />
          )}
        </>
      )}

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={t("requirementPage.deleteTitle")}
        description={t("requirementPage.deleteDescription", {
          code: detail ? formatRequirementCode(detail.number) : "",
        })}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" onClick={handleDelete} disabled={busy !== null}>
              {busy === "deleting" ? t("requirementPage.deleting") : t("requirementPage.delete")}
            </Button>
          </>
        }
      />
    </main>
  );
}

export default RequirementPage;
