// Thin wrappers around the Claude Agent SDK's `query()`.
//
// `query()` runs a FULL agent loop internally: model call -> tool calls ->
// feed results back -> repeat, until the agent emits a final result. We just
// drain the message stream and hand back the final text (or parsed JSON).

import { query, type Options } from "@anthropic-ai/claude-agent-sdk";

export interface RunOpts {
  cwd: string;
  model?: string;
  allowedTools?: string[];
  /** Label used in console logs so you can tell agents apart. */
  label: string;
}

/** Run one agent to completion and return its final text. */
export async function runAgent(prompt: string, opts: RunOpts): Promise<string> {
  const options: Options = {
    cwd: opts.cwd,
    model: opts.model,
    allowedTools: opts.allowedTools,
    // Headless automation: don't block on permission prompts. The agents only
    // ever touch files inside the project dir (cwd).
    permissionMode: "bypassPermissions",
  };

  let finalText = "";
  for await (const message of query({ prompt, options })) {
    // Surface tool activity so you can watch the agent work.
    if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (block.type === "tool_use") {
          console.log(`  · [${opts.label}] ${block.name}`);
        }
      }
    }
    if (message.type === "result") {
      if (message.subtype === "success") {
        finalText = message.result;
      } else {
        throw new Error(`[${opts.label}] agent did not finish: ${message.subtype}`);
      }
    }
  }
  return finalText;
}

/**
 * Run an agent that is expected to return JSON, and parse it.
 * The Agent SDK has no schema-forced output, so we ask for raw JSON and
 * defensively extract it (handles ```json fences and surrounding prose).
 */
export async function runJsonAgent<T>(prompt: string, opts: RunOpts): Promise<T> {
  const text = await runAgent(
    prompt +
      "\n\nIMPORTANT: Respond with ONLY a single valid JSON object. " +
      "No markdown, no prose, no code fences.",
    opts,
  );
  return extractJson<T>(text, opts.label);
}

function extractJson<T>(text: string, label: string): T {
  // Strip code fences if the model added them anyway.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  // Grab the outermost {...} or [...] block.
  const start = candidate.search(/[{[]/);
  const end = Math.max(candidate.lastIndexOf("}"), candidate.lastIndexOf("]"));
  if (start === -1 || end === -1) {
    throw new Error(`[${label}] expected JSON but got:\n${text.slice(0, 400)}`);
  }
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch (e) {
    throw new Error(`[${label}] JSON parse failed: ${(e as Error).message}\n${candidate.slice(0, 400)}`);
  }
}
