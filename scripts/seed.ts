/**
 * Creates the demo business "Arya Academy" (a fictional coaching institute) with its documents.
 * The .txt sources are typeset into real PDFs first, so the demo exercises PDF parsing and page citations.
 *
 *   npx tsx scripts/seed.ts
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { pool, q } from "../src/lib/db";
import { parseFile, saveDocument } from "../src/lib/ingest";

const DIR = path.resolve("demo/arya");

async function typeset(src: string) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 56, LINE = 15;
  let title = "";
  let page = pdf.addPage([W, H]);
  let y = H - M;
  let first = true;

  const wrap = (text: string, size: number, font = regular) => {
    const words = text.split(" ");
    const lines: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > W - 2 * M) {
        lines.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  };

  for (const raw of src.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("@title")) {
      title = line.slice(6).trim();
      continue;
    }
    if (line === "@page") {
      if (!first) {
        page = pdf.addPage([W, H]);
        y = H - M;
      }
      first = false;
      page.drawText(title, { x: M, y: H - 34, size: 8, font: regular, color: rgb(0.45, 0.45, 0.45) });
      continue;
    }
    if (!line) {
      y -= 6;
      continue;
    }
    const heading = line.startsWith("# ");
    const text = heading ? line.slice(2) : line;
    const size = heading ? 13 : 10.5;
    if (heading) y -= 8;
    for (const l of wrap(text, size, heading ? bold : regular)) {
      page.drawText(l, { x: M, y, size, font: heading ? bold : regular, color: rgb(0.1, 0.1, 0.1) });
      y -= heading ? LINE + 3 : LINE;
    }
    y -= heading ? 2 : 5;
  }
  return pdf.save();
}

async function main() {
  const slug = "arya";
  await q("delete from businesses where slug = $1", [slug]);
  const [b] = await q<{ id: string }>(
    "insert into businesses (slug, name, about, handoff) values ($1,$2,$3,$4) returning id",
    [
      slug,
      "Arya Academy",
      "a JEE and NEET coaching institute in Jaipur",
      "You can also call or WhatsApp +91 90000 00000 (9 AM–7 PM).",
    ],
  );

  for (const file of (await readdir(DIR)).sort()) {
    let name = file;
    let bytes: Uint8Array = await readFile(path.join(DIR, file));
    if (file.endsWith(".txt")) {
      bytes = await typeset(new TextDecoder().decode(bytes));
      name = file.replace(/\.txt$/, ".pdf");
      await writeFile(path.join(DIR, "..", name), bytes); // keep a copy to upload by hand in the dashboard
    }
    const parsed = await parseFile(name, bytes);
    const title = (
      {
        "fee-structure.pdf": "Fee Structure 2027–28",
        "refund-policy.pdf": "Refund and Withdrawal Policy",
        "batches-and-centres.md": "Batches, Timings and Centres",
        "parents-faq.md": "Parents' FAQ",
      } as Record<string, string>
    )[name] ?? parsed.title;
    await saveDocument(b.id, { ...parsed, title, filename: name });
    console.log(`  ${name}: ${parsed.sections.length} sections, ${parsed.sections.reduce((n, s) => n + s.paragraphs.length, 0)} paragraphs`);
  }
  console.log("Seeded Arya Academy → /demo/arya and /dashboard/arya");
  await pool.end();
}

main().catch(async (e) => {
  console.error(e);
  await pool.end();
  process.exit(1);
});
