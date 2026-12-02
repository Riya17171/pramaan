import { q, type Business } from "./db";
import { claude } from "./providers/claude";
import { local, localCheck } from "./providers/local";
import { sourceTitle, type Provider, type SupportCheck, type Turn, type Usage } from "./providers/types";
import { verify, type Segment, type SentSource, type ShownSource, type Verdict } from "./verify";

/**
 * Answering one customer question: load the business's documents, ask the model, then run the proof
 * check (`verify`) before anyone sees the reply. The model is swappable:
 *   AI_PROVIDER=local   a free model on this computer (Ollama), the default without an API key
 *   AI_PROVIDER=claude  Claude through the Anthropic API, the default when ANTHROPIC_API_KEY is set
 */

/** Above this the whole knowledge base no longer fits comfortably in one request; retrieval takes over (later phase). */
const MAX_KB_CHARS = 600_000;
const HISTORY_TURNS = 6;

export type { Usage };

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
  /** owner-only: which model answered, tokens and time */
  usage?: Usage;
  createdAt: string;
};

export function activeProvider(): { name: "claude" | "local"; run: Provider; check?: SupportCheck } {
  const choice = process.env.AI_PROVIDER ?? (process.env.ANTHROPIC_API_KEY ? "claude" : "local");
  return choice === "claude" ? { name: "claude", run: claude } : { name: "local", run: local, check: localCheck };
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

export async function answer(opts: {
  business: Business;
  conversationId?: string;
  channel: "web" | "whatsapp" | "dashboard";
  customerRef?: string;
  question: string;
}): Promise<{ conversationId: string; message: ShownMessage }> {
  const { business: b, question } = opts;
  const provider = activeProvider();
  if (provider.name === "claude" && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    throw new Error("AI_PROVIDER is claude but the Anthropic API key is missing. Add ANTHROPIC_API_KEY to .env.local and restart the server.");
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
    await q<Turn>("select role, text from messages where conversation_id = $1 order by created_at desc limit $2", [conversationId, HISTORY_TURNS * 2])
  ).reverse();
  await q("insert into messages (conversation_id, role, text) values ($1, 'customer', $2)", [conversationId, question]);

  const sources = await loadSources(b.id);
  if (!sources.length) return save(conversationId, b, { status: "unanswered", reason: "No documents uploaded yet.", draft: "", segments: [], sources: [] }, null, question);
  if (sources.reduce((n, s) => n + s.paragraphs.join("").length, 0) > MAX_KB_CHARS) {
    throw new Error("This knowledge base is larger than the current limit; retrieval for large libraries is not built yet.");
  }

  // turns must alternate and start with the customer; merge repeats (e.g. a question re-asked after an error)
  const turns: Turn[] = [];
  for (const t of [...history, { role: "customer" as const, text: question }]) {
    if (!turns.length && t.role === "assistant") continue;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === t.role) prev.text += `\n${t.text}`;
    else turns.push({ ...t });
  }

  const gen = await provider.run({ business: b, sources, turns });
  if (gen.kind !== "reply") {
    const reason = gen.kind === "declined" ? "The model declined this request." : "The reply was cut off.";
    return save(conversationId, b, { status: "blocked", reason, draft: "", segments: [], sources: [] }, gen.usage, question);
  }
  let verdict = verify(gen.blocks, sources, question);

  // second pass: does the cited text really say this, for this customer's situation?
  if (verdict.status === "answered" && provider.check) {
    const answerText = verdict.segments.map((s) => s.text).join("").trim();
    const evidence = verdict.sources.map((s) => `## ${sourceTitle(s)}\n${s.paragraphs.join("\n")}`).join("\n\n");
    const check = await provider.check({ question, answer: answerText, evidence });
    gen.usage.ms += check.ms;
    if (!check.supported) {
      verdict = { status: "blocked", reason: `Support check: ${check.problem || "the answer is not backed by its sources."}`, draft: answerText, segments: [], sources: [] };
    }
  }
  return save(conversationId, b, verdict, gen.usage, question);
}

async function save(conversationId: string, b: Business, v: Verdict, usage: Usage | null, question: string) {
  const contact = b.handoff ? ` ${b.handoff}` : "";
  // When there is no proven answer, the customer gets a fixed message, never the model's own words:
  // even an "I don't know" sentence from a model can slip in a claim ("we don't have a hostel").
  let text: string;
  if (v.status === "answered" || v.status === "smalltalk") text = v.segments.map((s) => s.text).join("").trim();
  else text = `${handoffMessage(b.name, question, v.status === "unanswered")}${contact}`;

  const [row] = await q<{ id: string; created_at: Date }>(
    `insert into messages (conversation_id, role, text, status, reason, answer, usage)
     values ($1, 'assistant', $2, $3, $4, $5, $6) returning id, created_at`,
    [conversationId, text, v.status, "reason" in v ? v.reason : null, { segments: v.segments, sources: v.sources, draft: "draft" in v ? v.draft : undefined }, usage],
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

/** What a customer may see: no internal reasons, withheld drafts or usage. */
export function forCustomer(m: ShownMessage): ShownMessage {
  return { ...m, reason: undefined, draft: undefined, usage: undefined };
}

const HINGLISH = /\b(hai|hain|kya|kitni|kitna|kaise|kab|kahan|milega|milegi|mein|nahi|nahin|chahiye|karna|batao|bataiye|ke|ki|ka|ko|aap|hum)\b/i;

/** The language the customer wrote in, by a simple and predictable rule. */
export function languageOf(question: string): "hindi" | "hinglish" | "english" {
  if (/[\u0900-\u097F]/.test(question)) return "hindi";
  const hits = question.match(new RegExp(HINGLISH.source, "gi"))?.length ?? 0;
  return hits >= 1 ? "hinglish" : "english";
}

function handoffMessage(name: string, question: string, notInDocs: boolean) {
  const lang = languageOf(question);
  if (notInDocs) {
    if (lang === "hindi") return `यह जानकारी ${name} के documents में नहीं है। मैंने आपका सवाल team को भेज दिया है, वे जल्द जवाब देंगे।`;
    if (lang === "hinglish") return `Ye jaankari ${name} ke documents mein nahi hai. Maine aapka sawaal team ko bhej diya hai, woh jaldi jawab denge.`;
    return `That isn't covered in ${name}'s documents, so I've passed your question to the team. They'll reply soon.`;
  }
  if (lang === "hindi") return `मैं पक्का करना चाहता हूँ, इसलिए मैंने आपका सवाल ${name} की team को भेज दिया है।`;
  if (lang === "hinglish") return `Main pakka karna chahta hoon, isliye maine aapka sawaal ${name} ki team ko bhej diya hai.`;
  return `I want to be sure before I answer this, so I've passed your question to the ${name} team.`;
}
