import { connection } from "next/server";
import { businessBySlug } from "@/lib/db";
import { conversations } from "@/lib/owner";

export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]/conversations">) {
  await connection();
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ conversations: await conversations(b.id) });
}
