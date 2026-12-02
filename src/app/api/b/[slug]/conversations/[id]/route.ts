import { connection } from "next/server";
import { businessBySlug } from "@/lib/db";
import { transcript } from "@/lib/owner";

export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]/conversations/[id]">) {
  await connection();
  const { slug, id } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b || !/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ messages: await transcript(b.id, id) });
}
