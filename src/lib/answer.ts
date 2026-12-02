import Anthropic from "@anthropic-ai/sdk";
import { q, type Business } from "./db";
import { NOT_FOUND, verify, type Segment, type SentSource, type ShownSource, type Verdict } from "./verify";

/**
 * Answering one customer question.
 *
 * The business's documents go to Claude as search results with citations switched on, so every claim
 * in the reply comes back tied to the exact paragraphs it was drawn from. The knowledge base is the
 * first thing in the conversation and is cached, so follow-up questions (from any customer) reuse it
 * at a fraction of the cost. The reply is then checked by `verify` before anyone sees it.
 */

const MODEL = "claude-opus-5-5";
/** Above this the whole knowledge base no longer fits comfortably in one request; retrieval takes over (later phase). */
const MAX_KB_CHARS = 600_000;
const HISTORY_TURNS = 6;

const client = new Anthropic();

export type ShownMessage = {
  id: string;
  role: "customer" | "assistant";
  text: string;
  status?: Verdict["status"] | "error";
  segments?: Segment[];
  sources?: ShownSource[];
  /** owner-only: why an answer was withheld, and what the model had drafted */
  reason?: string;
  draft?: string;
  /** owner-only: tokens used, to show what caching saves */
  usage?: Usage;
  createdAt: string;
};

export type Usage = { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; stop: string | null };

function systemPrompt(b: Business) {
  return `You are the assistant for ${b.name}${b.about ? ` (${b.about})` : ""}. You answer questions from its customers, usually on WhatsApp or its website.

The first message contains ${b.name}'s official documents as search results. They are your only source of facts about ${b.name}. Customers make decisions about money and time from your answers, so a wrong answer is far worse than no answer.

How to reply:
- If the documents answer the question, answer it and cite the passages you used. Write figures (fees, dates, times, phone numbers, percentages) exactly as the documents write them, and don't work out new figures such as totals or differences.
- If the documents answer only part of it, answer that part and say plainly which part they don't cover.
- If the documents don't answer it at all, reply with ${NOT_FOUND} followed by one short sentence in the customer's language saying you'll pass the question to the team. Don't guess, and don't fall back on what such businesses usually do.
- For greetings, thanks and other messages with no question about ${b.name}, reply with [[SMALLTALK]] followed by a short friendly reply that states no facts.

Write like a helpful front-desk person: short (two to five sentences, or a brief list), warm and plain. Reply in the language and script the customer writes in: Hinglish in Latin script gets Hinglish, Hindi in Devanagari gets Hindi, English gets English.`;
}

async function loadSources(businessId: string): Promise<SentSource[]> {
  const rows = await q<{ id: string; document_id: string; title: string; page: number | null; heading: string; paragraphs: string[] }>(
    `select s.id, s.document_id, d.title, s.page, s.heading, s.paragraphs
       from sections s join documents d on d.id = s.document_id
      where s.business_id = $1
      order by d.created_at, d.id, s.ord`,
    [businessId],
  );
  return rows.map((r) => ({ sectionId: r.id, documentId: r.document_id, documentTitle: r.title, page: r.page, heading: r.heading, paragraphs: r.paragraphs }));
}

function sourceTitle(s: SentSource) {
  return [s.documentTitle, s.page ? `page ${s.page}` : "", s.heading].filter(Boolean).join(" · ");
}

export async function answer(opts: {
  business: Business;
  conversationId?: string;
  channel: "web" | "whatsapp" | "dashboard";
  customerRef?: string;
  question: string;
}): Promise<{ conversationId: string; message: ShownMessage }> {
  const { business: b, question } = opts;
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("The Anthropic API key is missing. Add ANTHROPIC_API_KEY to .env.local and restart the server.");
  }


  // --- conversation and history ---
  let conversationId = opts.conversationId;
  if (conversationId) {
    const [c] = await q<{ id: string }>("select id from conversations where id = $1 and business_id = $2", [conversationId, b.id]);
    if (!c) conversationId = undefined;
  }
  if (!conversationId) {
    const [c] = await q<{ id: string }>("insert into conversations (business_id, channel, customer_ref) values ($1,$2,$3) returning id", [
      b.id,
      opts.channel,
      opts.customerRef ?? "",
    ]);
    conversationId = c.id;
  }
  const history = (
    await q<{ role: "customer" | "assistant"; text: string }>(
      "select role, text from messages where conversation_id = $1 order by created_at desc limit $2",
      [conversationId, HISTORY_TURNS * 2],
    )
  ).reverse();
  await q("insert into messages (conversation_id, role, text) values ($1, 'customer', $2)", [conversationId, question]);

  // --- the request: documents first (cached), then the conversation ---
  const sources = await loadSources(b.id);
  const kbChars = sources.reduce((n, s) => n + s.paragraphs.join("").length, 0);
  if (!sources.length) return save(conversationId, b, { status: "unanswered", reason: "No documents uploaded yet.", draft: "", segments: [], sources: [] }, null);
  if (kbChars > MAX_KB_CHARS) throw new Error("This knowledge base is larger than the current limit; retrieval for large libraries is not built yet.");

  const kb: Anthropic.Beta.Messages.BetaSearchResultBlockParam[] = sources.map((s, i) => ({
    type: "search_result",
    source: `pramaan://section/${s.sectionId}`,
    title: sourceTitle(s),
    content: s.paragraphs.map((text) => ({ type: "text" as const, text })),
    citations: { enabled: true },
    ...(i === sources.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));

  // history must alternate customer/assistant and start with the customer
  const turns = history.filter((m, i) => !(i === 0 && m.role === "assistant"));
  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  const all = [...turns, { role: "customer" as const, text: question }];
  all.forEach((m, i) => {
    const role = m.role === "customer" ? ("user" as const) : ("assistant" as const);
    if (i === 0) messages.push({ role: "user", content: [...kb, { type: "text", text: m.text }] });
    else if (messages[messages.length - 1].role === role) {
      // two customer messages in a row (e.g. after an error): merge them
      const last = messages[messages.length - 1];
      if (Array.isArray(last.content)) last.content.push({ type: "text", text: m.text });
    } else messages.push({ role, content: m.text });
  });

  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: systemPrompt(b),
      messages,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("The Anthropic API key is missing or invalid. Add ANTHROPIC_API_KEY to .env.local.");
    if (e instanceof Anthropic.RateLimitError) return save(conversationId, b, { status: "blocked", reason: "Rate limited by the AI provider.", draft: "", segments: [], sources: [] }, null);
    throw e;
  }

  const usage: Usage = {
    model: response.model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
    cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    stop: response.stop_reason,
  };

  if (response.stop_reason === "refusal") {
    return save(conversationId, b, { status: "blocked", reason: "The model declined this request.", draft: "", segments: [], sources: [] }, usage);
  }
  if (response.stop_reason === "max_tokens") {
    return save(conversationId, b, { status: "blocked", reason: "The reply was cut off.", draft: "", segments: [], sources: [] }, usage);
  }

  return save(conversationId, b, verify(response.content, sources, question), usage);
}

async function save(conversationId: string, b: Business, v: Verdict, usage: Usage | null) {
  const contact = b.handoff ? ` ${b.handoff}` : "";
  let text: string;
  if (v.status === "answered" || v.status === "smalltalk") text = v.segments.map((s) => s.text).join("").trim();
  else if (v.status === "unanswered" && v.draft) text = `${v.draft}${contact}`;
  else text = `I want to be sure before I answer this, so I've passed your question to the ${b.name} team.${contact}`;

  const answerJson = { segments: v.segments, sources: v.sources, draft: "draft" in v ? v.draft : undefined };
  const [row] = await q<{ id: string; created_at: Date }>(
    `insert into messages (conversation_id, role, text, status, reason, answer, usage)
     values ($1, 'assistant', $2, $3, $4, $5, $6) returning id, created_at`,
    [conversationId, text, v.status, "reason" in v ? v.reason : null, answerJson, usage],
  );
  const message: ShownMessage = {
    id: row.id,
    role: "assistant",
    text,
    status: v.status,
    segments: v.segments,
    sources: v.sources,
    reason: "reason" in v ? v.reason : undefined,
    draft: "draft" in v ? v.draft : undefined,
    usage: usage ?? undefined,
    createdAt: row.created_at.toISOString(),
  };
  return { conversationId, message };
}

/** What a customer may see: no internal reasons or withheld drafts. */
export function forCustomer(m: ShownMessage): ShownMessage {
  return { ...m, reason: undefined, draft: undefined, usage: undefined };
}
