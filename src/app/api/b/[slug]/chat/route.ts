import { answer, forCustomer } from "@/lib/answer";
import { businessBySlug } from "@/lib/db";

export const maxDuration = 60;

export async function POST(req: Request, ctx: RouteContext<"/api/b/[slug]/chat">) {
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });

  const body = (await req.json().catch(() => null)) as { question?: unknown; conversationId?: unknown; channel?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (!question) return Response.json({ error: "Ask a question." }, { status: 400 });
  if (question.length > 1000) return Response.json({ error: "Please keep the question under 1000 characters." }, { status: 400 });
  const channel = body?.channel === "dashboard" ? "dashboard" : "web";
  const conversationId = typeof body?.conversationId === "string" && /^[0-9a-f-]{36}$/.test(body.conversationId) ? body.conversationId : undefined;

  try {
    const res = await answer({ business: b, conversationId, channel, question });
    return Response.json(channel === "dashboard" ? res : { ...res, message: forCustomer(res.message) });
  } catch (e) {
    console.error(e);
    const message = e instanceof Error && /API key|limit/.test(e.message) ? e.message : "Something went wrong. Please try again.";
    return Response.json({ error: message }, { status: 500 });
  }
}
