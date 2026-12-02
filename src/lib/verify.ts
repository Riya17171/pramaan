/**
 * The proof check. Claude's reply arrives as text blocks, some carrying citations that point at
 * paragraphs of the sources we sent. Before anything reaches a customer, this code checks, without
 * trusting the model:
 *
 *  1. every citation points at a source we actually sent, and its quoted text matches that source exactly;
 *  2. the reply is backed by at least one citation (unless it is a greeting with no facts in it);
 *  3. every number in the reply (fees, dates, phone numbers, percentages) appears in the cited text,
 *     so a wrong figure can never be sent even inside an otherwise cited sentence;
 *  4. most of the reply is cited text, not free-standing claims.
 *
 * Anything that fails is withheld and goes to the owner's "unanswered" inbox instead.
 */

export type SentSource = {
  sectionId: string;
  documentId: string;
  documentTitle: string;
  page: number | null;
  heading: string;
  paragraphs: string[];
};

/** The subset of a Claude text block this check reads. */
export type ReplyBlock =
  | {
      type: "text";
      text: string;
      citations?:
        | Array<
            | { type: "search_result_location"; search_result_index: number; start_block_index: number; end_block_index: number; cited_text: string }
            | { type: string }
          >
        | null;
    }
  | { type: string };

export type Segment = { text: string; cites: number[] };
export type ShownSource = {
  n: number;
  sectionId: string;
  documentTitle: string;
  page: number | null;
  heading: string;
  paragraphs: string[];
  /** paragraph index ranges [start, end) that were cited */
  highlight: Array<[number, number]>;
};

export type Verdict =
  | { status: "answered"; segments: Segment[]; sources: ShownSource[] }
  | { status: "smalltalk"; segments: Segment[]; sources: [] }
  | { status: "unanswered" | "blocked"; reason: string; draft: string; segments: []; sources: [] };

import { NOT_FOUND, SMALLTALK } from "./providers/types";

const squash = (s: string) => s.replace(/\s+/g, "");

/** Numbers as written in a reply: 1,20,000 · 15 · 9:30 · 3.5 · 2027. List markers ("1." at a line start) are skipped. */
export function numbersIn(text: string): string[] {
  const out: string[] = [];
  const re = /\d[\d,]*(?:\.\d+)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 1), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 1);
    const atLineStart = m.index === 0 || before === "\n";
    if (atLineStart && m[0].length <= 2 && (after === "." || after === ")")) continue; // "1. " list marker
    out.push(m[0].replace(/,/g, "").replace(/\.$/, ""));
  }
  return out;
}

function containsNumber(haystack: string, n: string) {
  const digits = haystack.replace(/(\d),(?=\d)/g, "$1");
  return new RegExp(`(^|[^\\d.])${n.replace(".", "\\.")}(?![\\d])`).test(digits);
}

export function verify(blocks: ReplyBlock[], sent: SentSource[], question: string): Verdict {
  const texts = blocks.filter((b): b is Extract<ReplyBlock, { type: "text" }> => b.type === "text" && "text" in b);
  const full = texts.map((b) => b.text).join("");
  const trimmed = full.trim();

  if (!trimmed) return { status: "blocked", reason: "The model returned no text.", draft: "", segments: [], sources: [] };

  if (trimmed.startsWith(NOT_FOUND)) {
    return { status: "unanswered", reason: "Not covered by the documents.", draft: trimmed.slice(NOT_FOUND.length).trim(), segments: [], sources: [] };
  }

  if (trimmed.startsWith(SMALLTALK)) {
    const reply = trimmed.slice(SMALLTALK.length).trim();
    // a greeting must not smuggle in facts
    if (numbersIn(reply).length || reply.length > 240) {
      return { status: "blocked", reason: "A reply marked as small talk contained facts without a source.", draft: reply, segments: [], sources: [] };
    }
    return { status: "smalltalk", segments: [{ text: reply, cites: [] }], sources: [] };
  }

  if (!texts.some((b) => b.citations?.length)) {
    return { status: "unanswered", reason: "The reply had no source behind it.", draft: full, segments: [], sources: [] };
  }

  // --- citations: must point at what we sent, quoting it exactly ---
  const shown = new Map<number, ShownSource>(); // search_result_index -> numbered source
  const segments: Segment[] = [];
  let citedChars = 0;
  let uncitedChars = 0;

  for (const b of texts) {
    const cites: number[] = [];
    const segCited: string[] = [];
    for (const c of b.citations ?? []) {
      if (c.type !== "search_result_location" || !("search_result_index" in c)) {
        return { status: "blocked", reason: `Unexpected citation type "${c.type}".`, draft: full, segments: [], sources: [] };
      }
      const src = sent[c.search_result_index];
      if (!src) return { status: "blocked", reason: "A citation pointed at a source that was never provided.", draft: full, segments: [], sources: [] };
      const { start_block_index: s, end_block_index: e } = c;
      if (s < 0 || e > src.paragraphs.length || s >= e) {
        return { status: "blocked", reason: "A citation pointed outside its source.", draft: full, segments: [], sources: [] };
      }
      // the API returns the cited blocks concatenated; compare ignoring whitespace only
      if (squash(src.paragraphs.slice(s, e).join("")) !== squash(c.cited_text)) {
        return { status: "blocked", reason: "A quoted passage did not match the document.", draft: full, segments: [], sources: [] };
      }
      let entry = shown.get(c.search_result_index);
      if (!entry) {
        entry = { n: shown.size + 1, ...src, highlight: [] };
        shown.set(c.search_result_index, entry);
      }
      if (!entry.highlight.some(([a, z]) => a === s && z === e)) entry.highlight.push([s, e]);
      if (!cites.includes(entry.n)) cites.push(entry.n);
      segCited.push(c.cited_text);
    }

    // --- numbers: each must appear in what this sentence cites (or, for connecting text, anywhere cited) ---
    const evidence = (cites.length ? segCited : allCitedText(texts)).join("\n") + "\n" + question;
    for (const n of numbersIn(b.text)) {
      if (!containsNumber(evidence, n)) {
        return { status: "blocked", reason: `The figure "${n}" does not appear in the cited source.`, draft: full, segments: [], sources: [] };
      }
    }

    const visible = b.text.replace(/\s/g, "").length;
    if (cites.length) citedChars += visible;
    else uncitedChars += visible;
    segments.push({ text: b.text, cites });
  }

  if (shown.size === 0) {
    return { status: "unanswered", reason: "The reply had no source behind it.", draft: full, segments: [], sources: [] };
  }
  if (uncitedChars > Math.max(160, citedChars)) {
    return { status: "blocked", reason: "Most of the reply was not backed by a source.", draft: full, segments: [], sources: [] };
  }

  return { status: "answered", segments: tidy(segments), sources: [...shown.values()].sort((a, b) => a.n - b.n) };
}

function allCitedText(texts: Array<Extract<ReplyBlock, { type: "text" }>>) {
  const out: string[] = [];
  for (const b of texts) for (const c of b.citations ?? []) if ("cited_text" in c) out.push(c.cited_text);
  return out;
}

/** Merge neighbouring segments with identical citations so the reply reads naturally. */
function tidy(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    const last = out[out.length - 1];
    if (last && last.cites.join() === s.cites.join()) last.text += s.text;
    else out.push({ text: s.text, cites: [...s.cites] });
  }
  return out.filter((s) => s.text.length > 0);
}
