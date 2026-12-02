import { connection } from "next/server";
import { businessBySlug } from "@/lib/db";
import { answerFromInbox, dismissFromInbox, inbox } from "@/lib/owner";
import { notifyWhatsappCustomers } from "@/lib/whatsapp";

export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]/inbox">) {
  await connection();
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ items: await inbox(b.id) });
}

/** { action: "answer", messageIds, question, answer } or { action: "dismiss", messageIds } */
export async function POST(req: Request, ctx: RouteContext<"/api/b/[slug]/inbox">) {
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { action?: unknown; messageIds?: unknown; question?: unknown; answer?: unknown } | null;
  const ids = Array.isArray(body?.messageIds) ? body.messageIds.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)) : [];
  if (!ids.length) return Response.json({ error: "Nothing selected." }, { status: 400 });

  if (body?.action === "dismiss") {
    await dismissFromInbox(b.id, ids);
    return Response.json({ ok: true });
  }
  if (body?.action === "answer") {
    const question = typeof body.question === "string" ? body.question.trim() : "";
    const answer = typeof body.answer === "string" ? body.answer.trim() : "";
    if (!answer) return Response.json({ error: "Write the answer first." }, { status: 400 });
    if (answer.length > 4000) return Response.json({ error: "Please keep the answer under 4000 characters." }, { status: 400 });
    const sectionId = await answerFromInbox(b.id, ids, question || "Question", answer);
    // customers who asked on WhatsApp get the answer there too (within WhatsApp's 24-hour window)
    const whatsapp = await notifyWhatsappCustomers(b, ids, question, answer).catch(() => ({ sent: 0, tooLate: 0 }));
    return Response.json({ ok: true, sectionId, whatsapp });
  }
  return Response.json({ error: "Unknown action." }, { status: 400 });
}
