import { connection } from "next/server";
import { businessBySlug, q } from "@/lib/db";

/** Public business profile for the chat header. */
export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]">) {
  await connection();
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const [{ docs }] = await q<{ docs: number }>("select count(*)::int as docs from documents where business_id = $1", [b.id]);
  return Response.json({ slug: b.slug, name: b.name, about: b.about, documents: docs });
}
