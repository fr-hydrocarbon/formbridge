import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { modelName, MODELS, type Role } from "@/lib/ai/models";

/** The documents say which model does which job. These tests fail when the code moves on and they do not. */
const JOBS: [role: Role, readme: string, devpost: string, diagram: string][] = [
  ["first_reader", "| **A. First reader**", "- **First reader, ", "picture in, strict JSON out"],
  ["second_reader", "| **B. Second reader**", "- **Second reader, ", "reads it again"],
  ["interviewer", "| **C. Interview agent**", "- **Interview agent, ", "tool use"],
  ["explainer", "| **D. Explainer**", "- **Explainer, ", "parallel calls"],
  ["risk_scanner", "| **E. Risk scan**", "- **Risk scan, ", "reads the fine print"],
];
const lineOf = (file: string, start: string) => readFileSync(file, "utf8").split("\n").find((line) => line.startsWith(start)) ?? "";

it("writes model names the way Google does", () => {
  expect(modelName("gemini-3.1-flash-lite")).toBe("Gemini 3.1 Flash-Lite");
  expect(modelName("gemini-4-hydrogen")).toBe("Gemini 4 Hydrogen");
});

it.each(JOBS)("README, Devpost text and diagram agree with the code about the %s", (role, readme, devpost, diagram) => {
  const model = modelName(MODELS[role][0]!);
  expect(lineOf("README.md", readme)).toContain(`| ${model}`);
  expect(lineOf("docs/DEVPOST.md", devpost).startsWith(devpost + model)).toBe(true);
  expect(readFileSync("docs/architecture.svg", "utf8")).toContain(`>${model} · ${diagram}<`);
});

it("README names every stand-by", () => {
  const list = lineOf("README.md", "Next.js, React and TypeScript");
  for (const model of new Set(Object.values(MODELS).flat())) expect(list).toContain(modelName(model).replace("Gemini ", ""));
});