// Diagrams in the requirement details are kept as fenced ```mermaid blocks (D-042),
// usually written by the image reader under a "Diagram: <title>" line.
export type MermaidBlock = {
  // From the "Diagram: …" line right above the fence; null if there isn't one
  title: string | null;
  code: string;
};

const FENCE = /^[ \t]*```mermaid[ \t]*\n([\s\S]*?)\n[ \t]*```[ \t]*$/gim;
const TITLE_LINE = /^[ \t]*Diagram:[ \t]*(.+?)[ \t]*$/i;

export function findMermaidBlocks(text: string): MermaidBlock[] {
  const blocks: MermaidBlock[] = [];

  for (const match of text.matchAll(FENCE)) {
    const before = text.slice(0, match.index).replace(/\s+$/, "");
    const lastLine = before.slice(before.lastIndexOf("\n") + 1);
    const title = TITLE_LINE.exec(lastLine)?.[1] ?? null;
    const code = match[1].trim();

    if (code !== "") {
      blocks.push({ title, code });
    }
  }

  return blocks;
}

export const hasMermaidBlock = (text: string) => /```mermaid\b/i.test(text);

// Mermaid's HTML sanitiser treats "<amount]" as the start of a tag and drops it, so a
// guard like "[balance<amount]" was drawn as "[balance" (seen with the ATM chart).
// For drawing only, "<" and ">" inside labels become Mermaid's entity codes. Labels
// are quoted text and the part after the first ":" (state transitions, sequence
// messages, class members); arrows such as -->, ->> and <|-- are left alone.
// The details text itself is never changed.
const escapeAngles = (label: string) => label.replace(/</g, "#lt;").replace(/>/g, "#gt;");

function drawableLine(line: string): string {
  let result = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index++) {
    const char = line[index];

    if (char === '"') {
      inQuotes = !inQuotes;
      result += char;
    } else if (inQuotes) {
      result += escapeAngles(char);
    } else if (char === ":" && /\s|$/.test(line[index + 1] ?? "")) {
      // The rest of the line is a label: "S1 --> S2 : label", "A->>B: message"
      return result + char + escapeAngles(line.slice(index + 1));
    } else {
      result += char;
    }
  }

  return result;
}

// Mermaid rejects an empty label, e.g. an unlabelled end circle A7(("")) read from
// the Thai swimlane; a single space draws the same empty shape.
const emptyLabels = (line: string) => line.replace(/(?<=[[({>])""(?=[\])}])/g, '" "');

export function toDrawableMermaid(code: string): string {
  return code
    .split("\n")
    .map((line) => drawableLine(emptyLabels(line)))
    .join("\n");
}
