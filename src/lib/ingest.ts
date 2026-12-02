import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { pool } from "./db";

/**
 * Turning a business's files into citable sections.
 *
 * A section is one PDF page or one heading-section of a Word/text file. Inside it, text is split into
 * short paragraphs (each becomes one citable block), so when Claude cites "the refund rule" the customer
 * sees that exact paragraph, not the whole page.
 */
export type ParsedSection = { page: number | null; heading: string; paragraphs: string[] };
export type ParsedDocument = { title: string; kind: "pdf" | "docx" | "text"; pages: number; sections: ParsedSection[] };

const MAX_BLOCK = 520; // characters per citable block

export async function parseFile(filename: string, bytes: Uint8Array): Promise<ParsedDocument> {
  const title = filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim() || "Untitled";
  const ext = filename.toLowerCase().split(".").pop();

  if (ext === "pdf") {
    const pdf = await getDocumentProxy(bytes);
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((t) => t.split("\n").map(clean).filter(Boolean));
    // running headers/footers repeat on most pages: drop them
    const counts = new Map<string, number>();
    for (const lines of pages) for (const l of new Set(lines)) counts.set(l, (counts.get(l) ?? 0) + 1);
    const repeated = (l: string) => pages.length > 1 && (counts.get(l) ?? 0) >= Math.max(2, pages.length * 0.6);
    const sections = pages
      .map((lines, i) => ({ page: i + 1, heading: "", paragraphs: pdfBlocks(lines.filter((l) => !repeated(l))) }))
      .filter((s) => s.paragraphs.length > 0);
    if (!sections.length) throw new Error("This PDF has no selectable text (it may be a scan). Upload a text PDF or a Word file.");
    return { title, kind: "pdf", pages: totalPages, sections };
  }

  if (ext === "docx") {
    const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    return { title, kind: "docx", pages: 1, sections: sectionsFromHtml(html) };
  }

  if (ext === "txt" || ext === "md" || ext === "markdown") {
    return { title, kind: "text", pages: 1, sections: sectionsFromMarkdown(new TextDecoder().decode(bytes)) };
  }

  throw new Error("Unsupported file type. Upload a PDF, Word (.docx), text or Markdown file.");
}

/** Text written directly by the owner (e.g. an answer to a question the bot couldn't answer). */
export function parseText(text: string): ParsedSection[] {
  return sectionsFromMarkdown(text);
}

export async function saveDocument(
  businessId: string,
  doc: { title: string; filename: string; kind: string; pages: number; sections: ParsedSection[] },
) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const chars = doc.sections.reduce((n, s) => n + s.paragraphs.join("").length, 0);
    const {
      rows: [row],
    } = await client.query<{ id: string }>(
      "insert into documents (business_id, title, filename, kind, pages, chars) values ($1,$2,$3,$4,$5,$6) returning id",
      [businessId, doc.title, doc.filename, doc.kind, doc.pages, chars],
    );
    for (const [ord, s] of doc.sections.entries()) {
      await client.query(
        "insert into sections (business_id, document_id, ord, page, heading, paragraphs) values ($1,$2,$3,$4,$5,$6)",
        [businessId, row.id, ord, s.page, s.heading, s.paragraphs],
      );
    }
    await client.query("commit");
    return row.id;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------------------------

function clean(s: string) {
  return s.replace(/ /g, " ").replace(/[ \t]+/g, " ").trim();
}

/** Split free text into short, self-contained blocks: blank-line paragraphs, then lines, then sentences. */
export function toBlocks(text: string): string[] {
  const paras = text
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.split("\n").map(clean).filter(Boolean))
    .filter((lines) => lines.length);

  // each line of a typed document is a logical unit (a rule, a table row, a list item), so each is its
  // own citable block; very short lines (labels) are kept with the line after them
  const blocks: string[] = [];
  for (const lines of paras) {
    let carry = "";
    for (const line of lines) {
      for (const piece of splitLong(line)) {
        const unit = carry ? `${carry}\n${piece}` : piece;
        if (unit.length < 40) carry = unit;
        else {
          blocks.push(unit);
          carry = "";
        }
      }
    }
    if (carry) blocks.push(carry);
  }
  return blocks;
}

/**
 * PDF text arrives as visual lines with no paragraph breaks. Re-join wrapped lines into sentences-level
 * units (a line that ends in punctuation ends a unit), and keep short unpunctuated lines as headings
 * attached to the unit that follows them.
 */
function pdfBlocks(lines: string[]): string[] {
  const units: string[] = [];
  let cur = "";
  let heading = "";
  for (const line of lines) {
    const isHeading = !cur && line.length < 60 && !/[.,;:!?%]$/.test(line) && !/[.:]\s/.test(line) && !/\d$/.test(line);
    if (isHeading) {
      // a title line followed by a longer version of itself (e.g. "Policy" then "Policy (2027–28)") keeps only the longer one
      heading = !heading || line.startsWith(heading) ? line : `${heading} · ${line}`;
      continue;
    }
    cur = cur ? `${cur} ${line}` : line;
    if (/[.:!?)]$/.test(line)) {
      units.push(heading ? `${heading}\n${cur}` : cur);
      cur = "";
      heading = "";
    }
  }
  if (cur || heading) units.push([heading, cur].filter(Boolean).join("\n"));
  return units.flatMap(splitLong);
}

function splitLong(line: string): string[] {
  if (line.length <= MAX_BLOCK) return [line];
  const sentences = line.match(/[^.!?।]+[.!?।]+["')\]]*\s*|[^.!?।]+$/g) ?? [line];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (cur && cur.length + s.length > MAX_BLOCK) {
      out.push(cur.trim());
      cur = s;
    } else cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function sectionsFromMarkdown(md: string): ParsedSection[] {
  const sections: ParsedSection[] = [];
  let heading = "";
  let body: string[] = [];
  const flush = () => {
    const paragraphs = toBlocks(body.join("\n"));
    if (paragraphs.length) sections.push({ page: null, heading, paragraphs });
    body = [];
  };
  for (const raw of md.replace(/\r/g, "").split("\n")) {
    const h = raw.match(/^#{1,3}\s+(.*)$/);
    if (h) {
      flush();
      heading = clean(h[1]);
    } else body.push(raw.replace(/^\s*[-*]\s+/, "• "));
  }
  flush();
  if (!sections.length) throw new Error("This file has no text.");
  return sections;
}

function sectionsFromHtml(html: string): ParsedSection[] {
  const md = html
    .replace(/<h[1-3][^>]*>(.*?)<\/h[1-3]>/gi, (_, t) => `\n# ${t}\n`)
    .replace(/<li[^>]*>(.*?)<\/li>/gi, (_, t) => `\n- ${t}`)
    .replace(/<\/(p|tr|table|ul|ol)>/gi, "\n\n")
    .replace(/<\/t[dh]>/gi, " | ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
  return sectionsFromMarkdown(md);
}
