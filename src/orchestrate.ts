#!/usr/bin/env tsx
// Entry point. Usage:
//   tsx src/orchestrate.ts <spec-file> [output-dir]
//
// Flow: plan -> build units in dependency waves (parallel within a wave) ->
//       each unit runs implement -> review -> test with a feedback retry loop ->
//       integrate the whole app.

import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { plan, implement, review, test, integrate } from "./agents.js";
import type { Config, Plan, UnitResult, WorkUnit } from "./types.js";

function loadConfig(projectDir: string): Config {
  return {
    projectDir,
    models: {
      planner: process.env.PLANNER_MODEL ?? "opus",
      impl: process.env.IMPL_MODEL ?? "sonnet",
      review: process.env.REVIEW_MODEL ?? "sonnet",
      test: process.env.TEST_MODEL ?? "sonnet",
      integrator: process.env.INTEGRATOR_MODEL ?? "sonnet",
    },
    maxRetries: Number(process.env.MAX_RETRIES ?? 3),
    concurrency: Number(process.env.CONCURRENCY ?? 4),
  };
}

/** The per-unit feedback loop: implement -> review -> test, retrying with notes. */
async function buildUnit(unit: WorkUnit, cfg: Config): Promise<UnitResult> {
  let feedback = "";
  for (let attempt = 1; attempt <= cfg.maxRetries; attempt++) {
    console.log(`▶ [${unit.id}] attempt ${attempt}/${cfg.maxRetries}`);
    await implement(unit, feedback, cfg);

    const r = await review(unit, cfg);
    if (!r.approved) {
      feedback = `Review rejected:\n${r.issues.map((i) => `- (${i.severity}) ${i.description}`).join("\n")}`;
      console.log(`  ✗ [${unit.id}] review rejected — looping back`);
      continue;
    }

    const t = await test(unit, cfg);
    if (!t.passed) {
      feedback = `Tests failed for \`${t.command}\`:\n${t.details}`;
      console.log(`  ✗ [${unit.id}] tests failed — looping back`);
      continue;
    }

    console.log(`  ✓ [${unit.id}] passed on attempt ${attempt}`);
    return { unit, status: "passed", attempts: attempt, note: r.summary };
  }
  console.log(`  ✗ [${unit.id}] gave up after ${cfg.maxRetries} attempts`);
  return { unit, status: "failed", attempts: cfg.maxRetries, note: feedback };
}

/** Run an array of async thunks with a concurrency cap. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Schedule units in dependency-topological waves; build each wave in parallel. */
async function buildAll(plan: Plan, cfg: Config): Promise<UnitResult[]> {
  const done = new Map<string, UnitResult>();
  const remaining = [...plan.units];

  while (remaining.length > 0) {
    const ready = remaining.filter((u) => u.dependsOn.every((d) => done.has(d)));
    if (ready.length === 0) {
      // Dependency cycle or a dep that failed/skipped — mark the rest skipped.
      for (const u of remaining) {
        done.set(u.id, { unit: u, status: "skipped", attempts: 0, note: "blocked by failed/missing dependency" });
      }
      break;
    }

    console.log(`\n=== Building wave: ${ready.map((u) => u.id).join(", ")} ===`);
    const waveResults = await mapLimit(ready, cfg.concurrency, (u) => buildUnit(u, cfg));

    for (const res of waveResults) {
      done.set(res.unit.id, res);
      remaining.splice(remaining.indexOf(res.unit), 1);
    }

    // If a unit failed, its dependents can't proceed — skip them now.
    for (const u of [...remaining]) {
      if (u.dependsOn.some((d) => done.get(d)?.status !== "passed")) {
        done.set(u.id, { unit: u, status: "skipped", attempts: 0, note: "dependency did not pass" });
        remaining.splice(remaining.indexOf(u), 1);
      }
    }
  }

  return plan.units.map((u) => done.get(u.id)!);
}

async function main() {
  const [, , specPath, outDir = "./output"] = process.argv;
  if (!specPath) {
    console.error("Usage: tsx src/orchestrate.ts <spec-file> [output-dir]");
    process.exit(1);
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("Set ANTHROPIC_API_KEY (see .env.example).");
    process.exit(1);
  }

  const spec = readFileSync(resolve(specPath), "utf8");
  const projectDir = resolve(outDir);
  mkdirSync(projectDir, { recursive: true });
  const cfg = loadConfig(projectDir);

  console.log(`\n📋 Planning from ${specPath} ...`);
  const thePlan = await plan(spec, cfg);
  console.log(`Plan: ${thePlan.projectName} — ${thePlan.summary}`);
  console.log(`Units (${thePlan.units.length}): ${thePlan.units.map((u) => u.id).join(", ")}`);

  const results = await buildAll(thePlan, cfg);

  console.log(`\n🔗 Integrating ...`);
  const report = await integrate(thePlan, cfg);

  console.log(`\n========== SUMMARY ==========`);
  for (const r of results) {
    const mark = r.status === "passed" ? "✓" : r.status === "failed" ? "✗" : "–";
    console.log(`${mark} ${r.unit.id} (${r.status}, ${r.attempts} attempt(s))`);
  }
  console.log(`\nProject written to: ${projectDir}`);
  console.log(`\nIntegrator report:\n${report}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
