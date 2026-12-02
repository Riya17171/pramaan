import type { ReplyBlock, SentSource } from "../verify";
import { rules, sourceTitle, type Provider, type SupportCheck } from "./types";

/**
 * A free model running on this computer through Ollama. Local models have no citation API, so each
 * passage gets a number ([P12]) and the model writes those numbers after the sentences that use them.
 * `toBlocks` turns that back into the same text-plus-citations shape Claude returns, with the quoted text
 * taken from our own database, never from the model, so the proof check treats both providers alike.
 */
const HOST = process.env.OLLAMA_HOST ?? "http://localhost:11434";
export const LOCAL_MODEL = process.env.LOCAL_MODEL ?? "qwen3:14b";

type Passage = { id: number; source: number; paragraph: number };

export function numberPassages(sources: SentSource[]) {
  const passages: Passage[] = [];
  const lines: string[] = [];
  sources.forEach((s, si) => {
    lines.push(`\n## ${sourceTitle(s)}`);
    s.paragraphs.forEach((p, pi) => {
      const id = passages.length + 1;
      passages.push({ id, source: si, paragraph: pi });
      lines.push(`[P${id}] ${p}`);
    });
  });
  return { passages, text: lines.join("\n").trim() };
}

const MARKERS = /\s*\[(P?\d+(?:\s*[,;]\s*P?\d+)*)\]/g;

/** "Fee is Rs. 72,000 [P4]. Pay in 3 parts [P14][P15]." → text blocks, each carrying its citations. */
export function toBlocks(reply: string, sources: SentSource[], passages: Passage[]): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  let last = 0;
  for (const m of reply.matchAll(MARKERS)) {
    const before = reply.slice(last, m.index);
    last = m.index + m[0].length;
    const ids = m[1].split(/[,;]/).map((x) => Number(x.trim().replace(/^P/, "")));
    const citations = ids.map((id) => {
      const p = passages[id - 1];
      if (!p) return { type: "search_result_location" as const, search_result_index: -1, start_block_index: 0, end_block_index: 1, cited_text: "" };
      return {
        type: "search_result_location" as const,
        search_result_index: p.source,
        start_block_index: p.paragraph,
        end_block_index: p.paragraph + 1,
        cited_text: sources[p.source].paragraphs[p.paragraph],
      };
    });
    // punctuation right after the markers belongs to the cited sentence
    const punct = reply.slice(last).match(/^[.,!?।;:]+/)?.[0] ?? "";
    last += punct.length;
    const prev = blocks[blocks.length - 1];
    if (!before.trim() && prev && prev.type === "text" && "citations" in prev && prev.citations) {
      // markers in a row ("[P3] [P4]") extend the previous sentence's citations
      prev.citations.push(...citations);
      if ("text" in prev) prev.text += punct;
    } else blocks.push({ type: "text", text: before + punct, citations });
  }
  const rest = reply.slice(last);
  if (rest) blocks.push({ type: "text", text: rest, citations: null });
  return blocks;
}

export const local: Provider = async ({ business, sources, turns }) => {
  const { passages, text } = numberPassages(sources);
  const system = `${rules(
    business,
    "After each sentence that uses a passage, write the passage number in square brackets, like [P12], or [P12][P13] for two. Use only numbers from the list below.",
  )}

# ${business.name}'s documents
${text}`;

  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${HOST}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: LOCAL_MODEL,
        stream: false,
        // thinking on: without it the model misapplied ranged rules ("16–30 days → 50%") in testing
        think: true,
        keep_alive: "30m",
        options: { temperature: 0.1, num_ctx: 16384 },
        messages: [{ role: "system", content: system }, ...turns.map((t) => ({ role: t.role === "customer" ? "user" : "assistant", content: t.text }))],
      }),
    });
  } catch {
    throw new Error(`The local AI isn't running. Start it with "brew services start ollama".`);
  }
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 404) throw new Error(`The local model "${LOCAL_MODEL}" isn't downloaded yet. Run "ollama pull ${LOCAL_MODEL}".`);
    throw new Error(`Local AI error ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number; done_reason?: string };
  // some models still emit a <think> block even with thinking off
  const reply = (data.message?.content ?? "")
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/\s*\[\s*\]/g, "") // empty markers the model sometimes leaves
    .trim();

  const usage = {
    provider: "local" as const,
    model: LOCAL_MODEL,
    input: data.prompt_eval_count ?? 0,
    output: data.eval_count ?? 0,
    cacheRead: 0,
    cacheWrite: 0,
    ms: Date.now() - started,
    stop: data.done_reason ?? null,
  };
  if (data.done_reason === "length") return { kind: "cut-off", usage };
  return { kind: "reply", blocks: toBlocks(reply, sources, passages), usage };
};

export const localCheck: SupportCheck = async ({ question, answer, evidence }) => {
  const started = Date.now();
  const res = await fetch(`${HOST}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: LOCAL_MODEL,
      stream: false,
      // thinking on: without it the checker missed a wrong refund rule in testing
      think: true,
      keep_alive: "30m",
      options: { temperature: 0, num_ctx: 16384 }, // same context size as answering, or Ollama reloads the model between the two calls
      format: {
        type: "object",
        properties: {
          check: { type: "string", description: "One or two sentences: the customer's situation, the rule in the source that applies to it, and what that rule gives." },
          supported: { type: "boolean" },
          problem: { type: "string" },
        },
        required: ["check", "supported", "problem"],
      },
      messages: [
        {
          role: "system",
          content:
            "You are a strict fact-checker for a customer-service assistant. You get a customer's question, the assistant's answer, and the source text the answer relies on. Decide whether every statement in the answer is directly supported by the source text when applied to this customer's situation. Work through the customer's specifics (numbers of days, which course, amounts) against the rules in the source. Mark supported false if any statement is not stated in the source, contradicts it, or applies the wrong rule to the customer's situation. In problem, name the unsupported statement in one short English sentence, or leave it empty.",
        },
        { role: "user", content: `Question: ${question}\n\nAnswer: ${answer}\n\nSource text:\n${evidence}` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Local AI error ${res.status} during the support check.`);
  const data = (await res.json()) as { message?: { content?: string } };
  try {
    const out = JSON.parse(data.message?.content ?? "{}") as { supported?: unknown; problem?: unknown };
    return { supported: out.supported === true, problem: typeof out.problem === "string" ? out.problem : "", ms: Date.now() - started };
  } catch {
    return { supported: false, problem: "The support check gave an unreadable result.", ms: Date.now() - started };
  }
};
