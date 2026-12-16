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
  suggestTechniques,
  TECHNIQUE_KEYS,
  updateRequirement,
  type TechniqueKey,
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
import type { Attachment } from "../components/requirement/SpecificationFiles";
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
import {
  clearDraft,
  loadDraft,
  saveDraft,
  type RequirementDraft,
} from "../utils/requirementDrafts";
import DraftRestoredNote from "../components/requirement/DraftRestoredNote";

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
    .map((fileName) => ({ fileName, size: null, block: null, readByAi: isImageFileName(fileName) }));

// A browser draft (D-044) as the form it holds. Techniques are checked against
// today's list, in case one was renamed since.
const formFromDraft = (draft: RequirementDraft): RequirementForm => ({
  title: draft.form.title,
  text: draft.form.text,
  techniques: draft.form.techniques.filter((key): key is TechniqueKey =>
    TECHNIQUE_KEYS.includes(key as TechniqueKey)
  ),
});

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
  const [fileProblems, setFileProblems] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<TechniqueSuggestion[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(number !== null);
  const [notFound, setNotFound] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // "The generation has finished", after a "Still generating…" wait
  const [finishedNotice, setFinishedNotice] = useState(false);
  // A browser draft was put back into the form (D-044)
  const [restoredDraft, setRestoredDraft] = useState<{ savedAt: string; changedSince: boolean } | null>(
    null
  );
  // A link inside the app was clicked with unsaved changes: where it leads
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  // Drafts are only written once the restore check has run, so an empty form
  // never overwrites the draft it's about to restore
  const [draftChecked, setDraftChecked] = useState(false);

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
        setSuggestions([]);

        // Unsaved changes kept in this browser come back (D-044)
        const draft = loadDraft(projectId, data.number);

        if (draft) {
          setForm(formFromDraft(draft));
          setAttachments(draft.attachments);
          setRestoredDraft({
            savedAt: draft.savedAt,
            changedSince: draft.baseUpdatedAt !== data.updatedAt,
          });
        } else {
          setForm({ title: data.title, text: data.text, techniques: data.techniques });
          setAttachments(splitFileNames(data.sourceFileName));
        }

        setDraftChecked(true);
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

  // A new requirement: its draft, if any, comes back at once (D-044)
  useEffect(() => {
    if (number !== null) {
      return;
    }

    const draft = loadDraft(projectId, null);

    if (draft) {
      setForm(formFromDraft(draft));
      setAttachments(draft.attachments);
      setRestoredDraft({ savedAt: draft.savedAt, changedSince: false });
    }

    setDraftChecked(true);
    // Only when the page opens on "new"; the first save changes the URL itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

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
  const hasContent =
    form.title.trim() !== "" ||
    form.text.trim() !== "" ||
    form.techniques.length > 0 ||
    attachments.length > 0;
  const draftNumber = detail?.number ?? null;
  const baseUpdatedAt = detail?.updatedAt ?? null;

  // Keep unsaved Step 1 changes in this browser, half a second after the last
  // change; remove the draft once there's nothing unsaved (D-044)
  useEffect(() => {
    if (!draftChecked) {
      return;
    }

    if (!isDirty || !hasContent) {
      clearDraft(projectId, draftNumber);
      return;
    }

    const timer = setTimeout(() => {
      saveDraft(projectId, draftNumber, {
        baseUpdatedAt,
        form,
        // Files themselves can't be kept: their names and text blocks only
        attachments: attachments.map(({ fileName, size, block, readByAi }) => ({
          fileName,
          size,
          block,
          readByAi,
        })),
      });
    }, 500);

    return () => clearTimeout(timer);
  }, [draftChecked, isDirty, hasContent, projectId, draftNumber, baseUpdatedAt, form, attachments]);

  // The browser's own "Leave site?" while there are unsaved changes or files are
  // still being read (an AI read's answer would be lost)
  const warnOnLeave = (isDirty && hasContent) || readingFiles.length > 0;

  useEffect(() => {
    if (!warnOnLeave) {
      return;
    }

    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers need this to show the dialog
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [warnOnLeave]);

  // Inside the app (e.g. "Back to project"), "Leave site?" doesn't apply: the page
  // isn't unloaded. Clicks on links to other pages are caught first, so the
  // tester can save, stay or leave (D-044). Buttons that navigate after saving
  // (Draft scenarios, Delete) aren't links and aren't affected.
  useEffect(() => {
    if (!warnOnLeave) {
      return;
    }

    const catchLeavingClick = (event: MouseEvent) => {
      // A new tab or window (Ctrl/⌘/Shift-click, middle click) leaves this page as it is
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;

      if (!link || link.target === "_blank" || link.hasAttribute("download")) {
        return;
      }

      const url = new URL(link.href, window.location.href);

      // Other sites are covered by "Leave site?"; the same page (e.g. a step tab) isn't leaving
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) {
        return;
      }

      // Before React Router's own click handler sees it
      event.preventDefault();
      event.stopPropagation();
      setLeaveTo(`${url.pathname}${url.search}${url.hash}`);
    };

    document.addEventListener("click", catchLeavingClick, true);
    return () => document.removeEventListener("click", catchLeavingClick, true);
  }, [warnOnLeave]);

  const leaveWithoutSaving = () => {
    const target = leaveTo;
    setLeaveTo(null);

    if (target) {
      navigate(target);
    }
  };

  const saveAndLeave = () => {
    const target = leaveTo;
    setLeaveTo(null);

    run("saving", async () => {
      await save();

      if (target) {
        navigate(target);
      }
    });
  };

  // Back to the saved version (or an empty form) and forget the draft
  const discardDraft = () => {
    clearDraft(projectId, draftNumber);
    setRestoredDraft(null);
    setFileProblems([]);

    if (detail) {
      setForm({ title: detail.title, text: detail.text, techniques: detail.techniques });
      setAttachments(splitFileNames(detail.sourceFileName));
    } else {
      setForm(EMPTY_FORM);
      setAttachments([]);
    }
  };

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

      // Saved: the "new" draft has done its job (D-044)
      clearDraft(projectId, null);
      setRestoredDraft(null);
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
      setRestoredDraft(null);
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

        if (document.error) {
          problems.push(
            t("specificationFiles.aiFailed", { name: document.fileName, message: document.error })
          );
          continue;
        }

        if (!document.text) {
          problems.push(
            t(readByAi ? "specificationFiles.noTextImage" : "specificationFiles.noText", {
              name: document.fileName,
            })
          );
          continue;
        }

        // AI-read text is marked in the details too, so it's still visible after saving
        const header = readByAi
          ? `--- from ${document.fileName} (read by AI, please check) ---`
          : `--- from ${document.fileName} ---`;
        const block = `${header}\n${document.text}`;
        const file = newFiles.find((item) => item.name === document.fileName);

        text = text ? `${text}\n\n${block}` : block;
        added.push({
          fileName: document.fileName,
          size: document.size,
          block,
          readByAi,
          previewUrl: readByAi && file ? URL.createObjectURL(file) : null,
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

  // Remove a file, and its text too if the tester hasn't edited that part
  const handleRemoveFile = (fileName: string) => {
    const attachment = attachments.find((item) => item.fileName === fileName);

    if (attachment?.previewUrl) {
      URL.revokeObjectURL(attachment.previewUrl);
    }

    if (attachment?.block && form.text.includes(attachment.block)) {
      changeForm({
        text: form.text.replace(attachment.block, "").replace(/\n{3,}/g, "\n\n").trim(),
      });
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
  const locked = busy !== null || readingFiles.length > 0;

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

          {step === "requirement" && restoredDraft && (
            <DraftRestoredNote
              savedAt={restoredDraft.savedAt}
              changedSince={restoredDraft.changedSince}
              onDiscard={discardDraft}
              disabled={busy !== null || readingFiles.length > 0}
            />
          )}

          {step === "requirement" && (
            <RequirementStep
              form={form}
              onChange={changeForm}
              attachments={attachments}
              readingFiles={readingFiles}
              fileProblems={fileProblems}
              onFiles={handleFiles}
              onRemoveFile={handleRemoveFile}
              suggestions={suggestions}
              onSuggest={handleSuggest}
              busy={busy ?? (readingFiles.length > 0 ? "reading" : null)}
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
        open={leaveTo !== null}
        onClose={() => setLeaveTo(null)}
        title={t("requirementDraft.leaveTitle")}
        description={t("requirementDraft.leaveDescription")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setLeaveTo(null)}>
              {t("requirementDraft.stay")}
            </Button>
            <Button variant="secondary" onClick={leaveWithoutSaving}>
              {t("requirementDraft.leave")}
            </Button>
            {complete && !readingFiles.length && busy === null && (
              <Button onClick={saveAndLeave}>{t("requirementDraft.saveAndLeave")}</Button>
            )}
          </>
        }
      />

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
