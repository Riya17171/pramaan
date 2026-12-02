import type { Business } from "../db";
import type { ReplyBlock, SentSource } from "../verify";

/** One turn of the conversation as the model sees it. */
export type Turn = { role: "customer" | "assistant"; text: string };

export type Usage = {
  provider: "claude" | "local";
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  ms: number;
  stop: string | null;
};

export type Generation =
  | { kind: "reply"; blocks: ReplyBlock[]; usage: Usage }
  | { kind: "declined" | "cut-off"; usage: Usage };

/**
 * A model that answers from the business's sources. Whatever it returns is normalised into
 * text blocks with citations, so the same proof check (`verify`) runs on every provider.
 */
export type Provider = (args: { business: Business; sources: SentSource[]; turns: Turn[] }) => Promise<Generation>;

/**
 * A second, independent pass: given only the question, the drafted answer and the full text of the
 * sections it cites, does the source really say what the answer says? Catches reasoning errors that
 * quote-matching and figure-matching cannot ("left after 10 days → no refund" when the rule gives 80%).
 */
export type SupportCheck = (args: { question: string; answer: string; evidence: string }) => Promise<{ supported: boolean; problem: string; ms: number }>;

export const NOT_FOUND = "[[NOT_FOUND]]";
export const SMALLTALK = "[[SMALLTALK]]";

/** The rules every provider gets; `cite` explains that provider's way of citing. */
export function rules(b: Business, cite: string) {
  return `You are the assistant for ${b.name}${b.about ? ` (${b.about})` : ""}. You answer questions from its customers, usually on WhatsApp or its website.

${b.name}'s official documents are provided to you as passages. They are your only source of facts about ${b.name}. Customers make decisions about money and time from your answers, so a wrong answer is far worse than no answer.

How to reply:
- If the documents answer the question, answer it and cite the passages you used. ${cite} Write figures (fees, dates, times, phone numbers, percentages) exactly as the documents write them, and don't work out new figures such as totals or differences.
- If the documents answer only part of it, answer that part and say plainly which part they don't cover.
- If the documents don't answer it at all, reply with ${NOT_FOUND} followed by one short sentence in the customer's language saying you'll pass the question to the team. Don't guess, and don't fall back on what such businesses usually do.
- For greetings, thanks and other messages with no question about ${b.name}, reply with ${SMALLTALK} followed by a short friendly reply that states no facts.

Write like a helpful front-desk person: short (two to five sentences, or a brief list), warm and plain. Reply in the language and script the customer writes in: Hindi words typed in English letters (like "kya aap cash lete ho") get a reply in the same Hinglish, in English letters, never in Devanagari; Hindi in Devanagari gets Hindi; English gets English.`;
}

export function sourceTitle(s: Pick<SentSource, "documentTitle" | "page" | "heading">) {
  return [s.documentTitle, s.page ? `page ${s.page}` : "", s.heading].filter(Boolean).join(" · ");
}
