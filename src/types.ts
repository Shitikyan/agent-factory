// Shared data shapes for the orchestrator.

/** A single, independently-buildable slice of the app, produced by the planner. */
export interface WorkUnit {
  /** Stable id, e.g. "scaffold", "auth-routes". */
  id: string;
  /** Human-readable title. */
  title: string;
  /** Full instruction prompt the implementer agent receives. */
  prompt: string;
  /** Files this unit owns. The planner MUST keep these disjoint across parallel units. */
  files: string[];
  /** Ids of units that must complete before this one starts (e.g. scaffold first). */
  dependsOn: string[];
  /** Shell command the tester should run to validate this unit (e.g. "npm test -- auth"). */
  testCommand: string;
}

export interface Plan {
  projectName: string;
  /** One-line summary of the app being built. */
  summary: string;
  units: WorkUnit[];
}

export interface ReviewResult {
  approved: boolean;
  issues: { severity: "blocker" | "major" | "minor"; description: string }[];
  summary: string;
}

export interface TestResult {
  passed: boolean;
  command: string;
  /** Trimmed test output or failure explanation. */
  details: string;
}

export type UnitStatus = "passed" | "failed" | "skipped";

export interface UnitResult {
  unit: WorkUnit;
  status: UnitStatus;
  attempts: number;
  note: string;
}

export interface Config {
  projectDir: string;
  models: {
    planner: string;
    impl: string;
    review: string;
    test: string;
    integrator: string;
  };
  maxRetries: number;
  concurrency: number;
}
