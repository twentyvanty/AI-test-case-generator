import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_AI_PAGES, suggestedPages, type PdfPage } from "../../utils/pdfPages";
import Badge from "../ui/Badge";
import Button from "../ui/Button";

// Lets the tester choose PDF pages to read with the vision AI (D-043): pages code
// couldn't read (scans) or that may hold a picture or diagram. Suggested pages are
// listed first but never pre-ticked — each page is a paid AI request.

type PdfPageChooserProps = {
  fileName: string;
  pages: PdfPage[];
  onRead: (numbers: number[]) => void;
  onClose: () => void;
  disabled: boolean;
};

const TAG_TONE = { empty: "danger", picture: "info", drawing: "info" } as const;

function PdfPageChooser({ fileName, pages, onRead, onClose, disabled }: PdfPageChooserProps) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<number[]>([]);

  const suggested = suggestedPages(pages);
  const ordered = [...suggested, ...pages.filter((page) => !suggested.includes(page))];
  const full = chosen.length >= MAX_AI_PAGES;
  // Chosen pages the AI has read already: reading them again is another paid request
  const again = pages
    .filter((page) => page.readBy === "ai" && chosen.includes(page.number))
    .map((page) => page.number);
  const headingId = `pdf-pages-${fileName}`;

  const toggle = (number: number) =>
    setChosen((current) =>
      current.includes(number) ? current.filter((item) => item !== number) : [...current, number]
    );

  return (
    <section
      aria-labelledby={headingId}
      className="space-y-3 border-t border-gray-200/80 bg-white/60 px-3.5 py-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id={headingId} className="text-sm font-medium text-ink">
          {t("pdfPages.chooserTitle", { name: fileName })}
        </h3>
        {suggested.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setChosen(suggested.slice(0, MAX_AI_PAGES).map((page) => page.number))}
            className="text-xs font-medium text-brand-strong underline-offset-2 hover:underline disabled:opacity-50"
          >
            {t("pdfPages.selectSuggested", { count: Math.min(suggested.length, MAX_AI_PAGES) })}
          </button>
        )}
      </div>

      <p className="text-xs text-gray-500">{t("pdfPages.chooserHint", { max: MAX_AI_PAGES })}</p>

      <ul className="max-h-64 divide-y divide-gray-200/70 overflow-y-auto rounded-lg border border-gray-200 bg-white/80">
        {ordered.map((page) => {
          const checked = chosen.includes(page.number);
          const inputId = `${headingId}-${page.number}`;

          return (
            <li key={page.number}>
              <label
                htmlFor={inputId}
                className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50"
              >
                <input
                  id={inputId}
                  type="checkbox"
                  checked={checked}
                  disabled={disabled || (full && !checked)}
                  onChange={() => toggle(page.number)}
                  className="h-4 w-4 shrink-0 accent-brand-strong"
                />
                <span className="w-14 shrink-0 font-mono text-xs text-gray-600">
                  {t("pdfPages.page", { number: page.number })}
                </span>
                <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                  {page.preview || t("pdfPages.noPreview")}
                </span>
                {page.readBy === "ai" ? (
                  <Badge tone="warning" className="shrink-0">
                    {t("pdfPages.readByAi")}
                  </Badge>
                ) : (
                  page.tag && (
                    <Badge tone={TAG_TONE[page.tag]} className="shrink-0">
                      {t(`pdfPages.tag.${page.tag}`)}
                    </Badge>
                  )
                )}
              </label>
            </li>
          );
        })}
      </ul>

      {full && <p className="text-xs text-gray-500">{t("pdfPages.limit", { max: MAX_AI_PAGES })}</p>}

      {again.length > 0 && (
        <p role="status" className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-gray-700">
          {t("pdfPages.readAgain", { count: again.length, pages: again.join(", ") })}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={disabled}>
          {t("pdfPages.cancel")}
        </Button>
        <Button
          variant="brand"
          size="sm"
          disabled={disabled || chosen.length === 0}
          onClick={() => onRead([...chosen].sort((a, b) => a - b))}
        >
          {chosen.length === 0 ? t("pdfPages.readNone") : t("pdfPages.read", { count: chosen.length })}
        </Button>
      </div>
    </section>
  );
}

export default PdfPageChooser;
