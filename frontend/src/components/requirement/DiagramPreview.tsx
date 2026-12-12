import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Mermaid } from "mermaid";
import { findMermaidBlocks, toDrawableMermaid } from "../../utils/mermaidBlocks";
import Spinner from "../ui/Spinner";

// Draws the ```mermaid blocks in the requirement details (D-042), so the tester can
// compare each diagram with the original file and fix it by editing the code.
// Mermaid is large, so it's only loaded once a details text contains a diagram.

let mermaidLoading: Promise<Mermaid> | null = null;

function loadMermaid() {
  mermaidLoading ??= import("mermaid").then(({ default: mermaid }) => {
    const css = getComputedStyle(document.documentElement);
    const color = (name: string, fallback: string) =>
      css.getPropertyValue(name).trim() || fallback;

    mermaid.initialize({
      startOnLoad: false,
      // AI-written labels are data: no HTML, scripts or click handlers
      securityLevel: "strict",
      // Labels as SVG text, not HTML boxes: HTML labels were measured too small in
      // the browser and came out clipped ("Alph" for "Alpha"); SVG text is sized
      // the same way everywhere
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      theme: "base",
      fontFamily: getComputedStyle(document.body).fontFamily,
      themeVariables: {
        primaryColor: color("--color-brand-soft", "#d9ece8"),
        primaryBorderColor: color("--color-brand-strong", "#3f8f80"),
        primaryTextColor: color("--color-ink", "#1f232b"),
        lineColor: color("--color-ink-soft", "#3a3f4a"),
        secondaryColor: "#f3f4f6",
        tertiaryColor: "#ffffff",
      },
    });

    return mermaid;
  });

  return mermaidLoading;
}

type Drawing = { title: string | null; svg: string | null; error: string | null };

let renderCount = 0;

// Mermaid's parse errors start with a short summary line
const shortError = (error: unknown) =>
  String(error instanceof Error ? error.message : error)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(" ");

async function draw(mermaid: Mermaid, code: string): Promise<Pick<Drawing, "svg" | "error">> {
  const id = `requirement-diagram-${++renderCount}`;

  try {
    const drawable = toDrawableMermaid(code);
    await mermaid.parse(drawable);
    const { svg } = await mermaid.render(id, drawable);
    return { svg, error: null };
  } catch (error) {
    return { svg: null, error: shortError(error) };
  } finally {
    // On an error Mermaid can leave its temporary element in the page
    document.getElementById(`d${id}`)?.remove();
    document.getElementById(id)?.remove();
  }
}

function DiagramPreview({ text }: { text: string }) {
  const { t } = useTranslation();
  const blocks = useMemo(() => findMermaidBlocks(text), [text]);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    if (blocks.length === 0) {
      return;
    }

    let cancelled = false;

    // Redraw half a second after the tester stops typing
    const timer = setTimeout(async () => {
      setDrawing(true);
      const mermaid = await loadMermaid();
      const next: Drawing[] = [];

      for (const block of blocks) {
        next.push({ title: block.title, ...(await draw(mermaid, block.code)) });
      }

      if (!cancelled) {
        setDrawings(next);
        setDrawing(false);
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [blocks]);

  if (blocks.length === 0) {
    return null;
  }

  // The last finished drawing; a spinner until the first one is ready
  const shown = drawings;

  return (
    <div className="mt-4 space-y-3">
      <div>
        <h3 className="text-sm font-medium text-gray-700">
          {t("diagramPreview.title", { count: blocks.length })}
        </h3>
        <p className="mt-0.5 text-xs text-gray-500">{t("diagramPreview.hint")}</p>
      </div>

      {shown.length === 0 && <Spinner className="px-1" label={t("diagramPreview.loading")} />}

      {shown.map((item, index) => {
        const title = item.title ?? t("diagramPreview.untitled", { n: index + 1 });

        return (
          <figure
            key={index}
            className="rounded-xl border border-gray-200 bg-white/80 px-3.5 py-3"
          >
            <figcaption className="flex items-center justify-between gap-3 text-sm font-medium text-ink">
              <span className="truncate">{title}</span>
              {drawing && index === 0 && <Spinner />}
            </figcaption>

            {item.svg ? (
              <div
                role="img"
                aria-label={t("diagramPreview.drawingLabel", { title })}
                className="mt-2 overflow-x-auto [&_svg]:mx-auto [&_svg]:h-auto"
                // Mermaid's own output, sanitised by securityLevel "strict"
                dangerouslySetInnerHTML={{ __html: item.svg }}
              />
            ) : (
              <div className="mt-2 rounded-lg bg-danger/10 px-3 py-2 text-xs text-gray-700">
                <p className="font-medium text-danger">
                  {t("diagramPreview.error", { message: item.error ?? "" })}
                </p>
                <p className="mt-0.5">{t("diagramPreview.errorHint")}</p>
              </div>
            )}
          </figure>
        );
      })}
    </div>
  );
}

export default DiagramPreview;
