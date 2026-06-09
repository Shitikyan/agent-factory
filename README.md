# agent-factory

Give it a spec document. A team of Claude agents plans the work, then builds,
reviews, and tests the app — looping on feedback until it passes.

Built on the [Claude Agent SDK](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk).
Runs anywhere Node runs: your laptop, CI, a server.

## The team

| Role | What it does | Tools |
|------|--------------|-------|
| **Planner** | Reads the spec, splits it into independent work units, writes each unit's build prompt | read-only |
| **Implementer** | Writes the code for one unit | read/write + shell |
| **Reviewer** | Reads the code, approves or returns concrete issues | read-only |
| **Tester** | Runs the unit's test command, reports pass/fail | shell + read |
| **Integrator** | Installs, builds, runs the full suite, fixes cross-unit breaks | read/write + shell |

## How it works

```
spec.md ─▶ Planner ─▶ units (disjoint files, dependency-ordered)
                         │
        dependency waves; units in a wave run in parallel
                         │
        per unit:  Implement ─▶ Review ─▶ Test ──┐
                       ▲                          │ pass ─▶ done
                       └──── fail: feedback ──────┘ (retry up to MAX_RETRIES)
                         │
                    Integrator ─▶ build + full test suite
```

Two design choices make parallel building safe and effective:
1. The planner gives each unit a **disjoint file set**, so parallel implementers never collide.
2. Reviewer/tester feedback **loops back** into the implementer, so units self-correct instead of failing once.

## Setup

```bash
cd ~/agent-factory
npm install
cp .env.example .env   # then put your ANTHROPIC_API_KEY in .env
```

## Run

```bash
# build the example URL-shortener spec into ./output
npm start -- specs/example-spec.md ./output

# or your own spec, your own output dir
npm start -- path/to/your-spec.md ./my-app
```

Watch the agents work in the console. The finished app lands in the output dir.

## Tuning (env vars)

| Var | Default | Meaning |
|-----|---------|---------|
| `PLANNER_MODEL` | `opus` | strongest model for decomposition |
| `IMPL_MODEL` / `REVIEW_MODEL` / `TEST_MODEL` / `INTEGRATOR_MODEL` | `sonnet` | per-role models |
| `MAX_RETRIES` | `3` | implement→review→test attempts per unit |
| `CONCURRENCY` | `4` | units built in parallel per wave |

## Where to extend it

- **Stronger isolation:** give each unit its own `git worktree` (pass a per-unit `cwd`) if you ever let units touch overlapping files.
- **More reviewers:** in `buildUnit`, run several reviewers with different lenses (security/perf/correctness) and require a majority to approve — adversarial verification.
- **Structured output:** swap `runJsonAgent` for the SDK's tool-call output if you want schema-guaranteed JSON instead of best-effort parsing.
