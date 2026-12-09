import { fromIssues, pass } from "./result.js";
import { MERMAID_DIAGRAM_TYPES } from "../schemas.js";

// Checks that need the input as well as the output (part of the "format" check).
export function checkStructure(kind, output, input) {
  if (kind === "SCENARIOS") {
    const allowed = input.techniques ?? [];

    // If the tester picked techniques, scenarios must use only those
    if (allowed.length === 0) {
      return pass();
    }

    const failures = output.scenarios
      .filter((scenario) => !allowed.includes(scenario.technique))
      .map(
        (scenario) =>
          `Scenario "${scenario.title}" uses technique "${scenario.technique}", which wasn't requested (allowed: ${allowed.join(", ")})`
      );

    return fromIssues({ failures });
  }

  if (kind === "TEST_CASES") {
    const keys = input.scenarios.map((scenario) => scenario.key);
    const failures = [];

    for (const testCase of output.testCases) {
      if (!keys.includes(testCase.scenarioKey)) {
        failures.push(
          `Test case "${testCase.title}" refers to unknown scenario "${testCase.scenarioKey}" (valid: ${keys.join(", ")})`
        );
      }
    }

    for (const scenario of input.scenarios) {
      if (!output.testCases.some((testCase) => testCase.scenarioKey === scenario.key)) {
        failures.push(`Scenario ${scenario.key} "${scenario.title}" has no test cases`);
      }
    }

    return fromIssues({ failures });
  }

  // Diagrams read from an image (D-042): each must be Mermaid code of an allowed
  // type. Mermaid itself only runs in a browser, so the page does the full check
  // when it draws the diagram; this catches answers that aren't Mermaid at all.
  if (kind === "IMAGE_TEXT") {
    const failures = output.diagrams.flatMap((diagram, index) => {
      const lines = diagram.mermaid
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const name = `Diagram ${index + 1} "${diagram.title}"`;

      if (!MERMAID_DIAGRAM_TYPES.some((type) => lines[0] === type || lines[0].startsWith(`${type} `))) {
        return [
          `${name} doesn't start with a Mermaid diagram type (first line must be one of: ${MERMAID_DIAGRAM_TYPES.join(", ")})`,
        ];
      }

      if (lines.length < 2) {
        return [`${name} has no nodes, states or arrows after its first line`];
      }

      return [];
    });

    return fromIssues({ failures });
  }

  if (kind === "TEST_DATA_PLAN") {
    const seen = new Set();
    const failures = [];

    for (const record of output.records) {
      const id = record.id.toLowerCase();

      if (seen.has(id)) {
        failures.push(`Test-data record "${record.id}" is listed twice; every record needs its own id`);
      }

      seen.add(id);
    }

    return fromIssues({ failures });
  }

  return pass();
}
