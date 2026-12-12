import { useState } from "react";
import { useTranslation } from "react-i18next";
import { isImageFileName } from "../../utils/files";
import { formatFileSize } from "../../utils/format";
import { aiPageNumbers, isPdfFileName, suggestedPages, type PdfPage } from "../../utils/pdfPages";
import Badge from "../ui/Badge";
import Dropzone from "../ui/Dropzone";
import Spinner from "../ui/Spinner";
import PdfPageChooser from "./PdfPageChooser";

export type Attachment = {
  fileName: string;
  // Unknown for files attached in an earlier visit (only the name is saved)
  size: number | null;
  // The exact text blocks this file added to the details, so removing the file
  // can take its text out again (empty if unknown). Usually one; a PDF gets a
  // second one when pages are read by AI after its block was edited (D-043).
  blocks: string[];
  // Images: a local preview (only in this visit) and "read by AI — please check"
  previewUrl?: string | null;
  readByAi?: boolean;
  // PDFs (D-043): the file itself (only in this visit, to read pages with AI
  // later) and its pages
  file?: File;
  pages?: PdfPage[];
};

// Pages of a PDF being read with the AI right now
export type ReadingPages = { fileName: string; count: number };

type SpecificationFilesProps = {
  attachments: Attachment[];
  // File names being read right now
  reading: string[];
  readingPages: ReadingPages | null;
  // Files whose text couldn't be read, with the reason
  problems: string[];
  onFiles: (files: File[]) => void;
  onRemove: (fileName: string) => void;
  onReadPages: (fileName: string, pages: number[]) => void;
  disabled: boolean;
};

function SpecificationFiles({
  attachments,
  reading,
  readingPages,
  problems,
  onFiles,
  onRemove,
  onReadPages,
  disabled,
}: SpecificationFilesProps) {
  const { t } = useTranslation();
  // The PDF whose page chooser is open
  const [choosing, setChoosing] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <Dropzone onFiles={onFiles} disabled={disabled} />

      {reading.map((fileName) => (
        <Spinner
          key={fileName}
          className="px-1"
          label={t(
            isImageFileName(fileName)
              ? "specificationFiles.readingImage"
              : isPdfFileName(fileName)
                ? "pdfPages.readingPdf"
                : "specificationFiles.reading",
            { name: fileName }
          )}
        />
      ))}

      {readingPages && (
        <Spinner
          className="px-1"
          label={t("pdfPages.readingPages", { count: readingPages.count, name: readingPages.fileName })}
        />
      )}

      {problems.map((problem) => (
        <p key={problem} className="text-xs text-danger">
          {problem}
        </p>
      ))}

      {attachments.length > 0 && (
        <ul className="divide-y divide-gray-200/80 overflow-hidden rounded-xl border border-gray-200 bg-white/70">
          {attachments.map((attachment) => {
            const isPdf = isPdfFileName(attachment.fileName);
            const aiPages = attachment.pages ? aiPageNumbers(attachment.pages) : [];
            const suggested = attachment.pages ? suggestedPages(attachment.pages).length : 0;
            const canChoose = isPdf && attachment.file && attachment.pages;
            const open = choosing === attachment.fileName && canChoose;

            return (
              <li key={attachment.fileName}>
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2.5">
                    {attachment.previewUrl && (
                      <img
                        src={attachment.previewUrl}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-md border border-gray-200 object-cover"
                      />
                    )}
                    <span className="truncate text-ink">{attachment.fileName}</span>
                    {attachment.readByAi && !isPdf && (
                      <Badge tone="warning" className="shrink-0">
                        {t("specificationFiles.readByAi")}
                      </Badge>
                    )}
                    {aiPages.length > 0 && (
                      <Badge tone="warning" className="shrink-0">
                        {t("pdfPages.aiBadge", { pages: aiPages.join(", ") })}
                      </Badge>
                    )}
                  </span>

                  <span className="flex shrink-0 items-center gap-3">
                    {attachment.size !== null && (
                      <span className="hidden font-mono text-xs text-gray-500 sm:inline">
                        {formatFileSize(attachment.size)}
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onRemove(attachment.fileName)}
                      aria-label={t("specificationFiles.remove", { name: attachment.fileName })}
                      className="rounded-full px-1.5 text-gray-500 transition hover:bg-gray-100 hover:text-ink disabled:opacity-50"
                    >
                      ×
                    </button>
                  </span>
                </div>

                {canChoose && !open && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 pb-2.5 text-xs">
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => setChoosing(attachment.fileName)}
                      aria-expanded={false}
                      className="font-medium text-brand-strong underline-offset-2 hover:underline disabled:opacity-50"
                    >
                      {t("pdfPages.open")}
                    </button>
                    <span className="text-gray-500">
                      {suggested > 0
                        ? t("pdfPages.suggestedHint", { count: suggested })
                        : aiPages.length > 0
                          ? t("pdfPages.allSuggestedRead", { pages: aiPages.join(", ") })
                          : t("pdfPages.noneSuggested")}
                    </span>
                  </div>
                )}

                {isPdf && !attachment.file && (
                  <p className="px-3.5 pb-2.5 text-xs text-gray-500">{t("pdfPages.attachAgain")}</p>
                )}

                {open && attachment.pages && (
                  <PdfPageChooser
                    fileName={attachment.fileName}
                    pages={attachment.pages}
                    disabled={disabled}
                    onClose={() => setChoosing(null)}
                    onRead={(numbers) => {
                      setChoosing(null);
                      onReadPages(attachment.fileName, numbers);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="text-xs text-gray-500">{t("specificationFiles.hint")}</p>
    </div>
  );
}

export default SpecificationFiles;
