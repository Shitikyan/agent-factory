// The agent team. Each function is one role; each wraps a `query()` agent loop
// with a focused system prompt and a scoped tool set.

import { runAgent, runJsonAgent } from "./sdk.js";
import type { Config, Plan, ReviewResult, TestResult, WorkUnit } from "./types.js";

// Read-only tools for agents that only inspect code.
const READ_ONLY = ["Read", "Grep", "Glob"];
// Full file + shell access for agents that change the project.
const READ_WRITE = ["Read", "Write", "Edit", "Bash", "Grep", "Glob"];

/**
 * PLANNER — "builds the prompts".
 * Reads the spec and decomposes it into independently-buildable units, each
 * with its own implementation prompt. Crucially, it keeps each unit's `files`
 * DISJOINT so parallel implementers never edit the same file.
 */
export async function plan(spec: string, cfg: Config): Promise<Plan> {
  const prompt = `You are the PLANNER for an autonomous engineering team building a TypeScript/Node app.

Read this specification and decompose the work into a build plan:

<spec>
${spec}
</spec>

Rules:
- Output 4-10 work units. Each unit is built by a separate agent IN PARALLEL.
- Each unit's "files" MUST be disjoint from every other unit's files — no two units may list the same file. This is what makes parallel building safe.
- Use "dependsOn" to order units. The first unit should be "scaffold": it creates package.json, tsconfig.json, the directory structure, and installs dependencies. Every other unit dependsOn ["scaffold"].
- Each unit needs a clear, self-contained "prompt" telling the implementer exactly what to build, which files to create/edit, and the interfaces/contracts to honor so units integrate cleanly.
- "testCommand" is the shell command that validates the unit (e.g. "npm test -- auth" or "npm run typecheck"). If no per-unit test exists, use "npm run typecheck".

Return JSON of shape:
{
  "projectName": string,
  "summary": string,
  "units": [
    { "id": string, "title": string, "prompt": string, "files": string[], "dependsOn": string[], "testCommand": string }
  ]
}`;

  return runJsonAgent<Plan>(prompt, {
    cwd: cfg.projectDir,
    model: cfg.models.planner,
    allowedTools: READ_ONLY,
    label: "planner",
  });
}

/**
 * IMPLEMENTER — "does it".
 * Writes/edits the files for one unit. On retries it also receives the reviewer
 * and tester feedback from the previous attempt.
 */
export async function implement(unit: WorkUnit, feedback: string, cfg: Config): Promise<void> {
  const prompt = `You are the IMPLEMENTER. Build this unit of the app in the current directory.

Unit: ${unit.title}
Files you own (create or edit only these): ${unit.files.join(", ")}

Instructions:
${unit.prompt}
${feedback ? `\nThis is a RETRY. Fix the following feedback from the last attempt:\n${feedback}` : ""}

Write clean, working, idiomatic TypeScript. Create every file listed. Do not edit files outside your owned list. When done, briefly summarize what you wrote.`;

  await runAgent(prompt, {
    cwd: cfg.projectDir,
    model: cfg.models.impl,
    allowedTools: READ_WRITE,
    label: `impl:${unit.id}`,
  });
}

/**
 * REVIEWER — "reviews code".
 * Read-only. Approves or returns concrete issues that loop back to the implementer.
 */
export async function review(unit: WorkUnit, cfg: Config): Promise<ReviewResult> {
  const prompt = `You are the CODE REVIEWER. Review the implementation of this unit.

Unit: ${unit.title}
Files: ${unit.files.join(", ")}
What it should do:
${unit.prompt}

Read the files and judge correctness, completeness vs the instructions, error handling, and obvious bugs. Be strict but only flag real problems. If it is acceptable, approve it.

Return JSON:
{ "approved": boolean, "issues": [{ "severity": "blocker"|"major"|"minor", "description": string }], "summary": string }

Set approved=false only if there is at least one blocker or major issue.`;

  return runJsonAgent<ReviewResult>(prompt, {
    cwd: cfg.projectDir,
    model: cfg.models.review,
    allowedTools: READ_ONLY,
    label: `review:${unit.id}`,
  });
}

/**
 * TESTER — "tests it".
 * Runs the unit's test command via Bash and reports pass/fail with output.
 */
export async function test(unit: WorkUnit, cfg: Config): Promise<TestResult> {
  const prompt = `You are the TESTER. Validate this unit by running its test command.

Unit: ${unit.title}
Command: ${unit.testCommand}

Run exactly that command with Bash in the current directory. If it fails, read the output and explain the failure concisely (which file, which error). Do not fix anything — only report.

Return JSON:
{ "passed": boolean, "command": ${JSON.stringify(unit.testCommand)}, "details": string }`;

  return runJsonAgent<TestResult>(prompt, {
    cwd: cfg.projectDir,
    model: cfg.models.test,
    allowedTools: ["Bash", "Read", "Grep", "Glob"],
    label: `test:${unit.id}`,
  });
}

/**
 * INTEGRATOR — final pass. Installs, builds, runs the whole suite, and fixes
 * cross-unit integration breaks.
 */
export async function integrate(plan: Plan, cfg: Config): Promise<string> {
  const prompt = `You are the INTEGRATOR. All units of "${plan.projectName}" have been built individually. Now make the whole app build and pass end-to-end.

Steps:
1. Run "npm install" (in case any unit added deps).
2. Run the type checker / build.
3. Run the full test suite.
4. If anything fails because units don't fit together (mismatched imports, types, wiring), fix it. You may edit any file.
5. Repeat until the build and tests pass, or you are confident the remaining failures need human input.

Finish with a short report: what passes, what (if anything) still fails, and how to run the app.`;

  return runAgent(prompt, {
    cwd: cfg.projectDir,
    model: cfg.models.integrator,
    allowedTools: ["Read", "Write", "Edit", "Bash", "Grep", "Glob"],
    label: "integrator",
  });
}
