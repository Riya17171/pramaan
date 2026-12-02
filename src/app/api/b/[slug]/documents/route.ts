import { connection } from "next/server";
import { businessBySlug, q } from "@/lib/db";
import { parseFile, saveDocument } from "@/lib/ingest";

export const maxDuration = 60;
const MAX_BYTES = 10 * 1024 * 1024;

/** The knowledge base: every document with its citable sections. */
export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]/documents">) {
  await connection();
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const docs = await q<{ id: string; title: string; filename: string; kind: string; pages: number; chars: number; created_at: Date; sections: unknown }>(
    `select d.id, d.title, d.filename, d.kind, d.pages, d.chars, d.created_at,
            coalesce(json_agg(json_build_object('id', s.id, 'page', s.page, 'heading', s.heading, 'paragraphs', s.paragraphs) order by s.ord)
                     filter (where s.id is not null), '[]') as sections
       from documents d left join sections s on s.document_id = d.id
      where d.business_id = $1
      group by d.id
      order by d.created_at desc`,
    [b.id],
  );
  return Response.json({ documents: docs });
}

export async function POST(req: Request, ctx: RouteContext<"/api/b/[slug]/documents">) {
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a file to upload." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "Files can be up to 10 MB." }, { status: 400 });

  try {
    const parsed = await parseFile(file.name, new Uint8Array(await file.arrayBuffer()));
    const id = await saveDocument(b.id, { ...parsed, filename: file.name });
    return Response.json({ id, sections: parsed.sections.length });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't read this file." }, { status: 400 });
  }
}
