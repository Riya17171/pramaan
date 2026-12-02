import { businessBySlug, q } from "@/lib/db";

export async function DELETE(_req: Request, ctx: RouteContext<"/api/b/[slug]/documents/[id]">) {
  const { slug, id } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b || !/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  await q("delete from documents where id = $1 and business_id = $2", [id, b.id]);
  return Response.json({ ok: true });
}
