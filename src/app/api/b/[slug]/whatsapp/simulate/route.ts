import { businessBySlug } from "@/lib/db";
import { handleIncoming } from "@/lib/whatsapp";

export const maxDuration = 120;

/** Run a message through the real WhatsApp pipeline without sending anything, and return the reply text. */
export async function POST(req: Request, ctx: RouteContext<"/api/b/[slug]/whatsapp/simulate">) {
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 1000) : "";
  if (!text) return Response.json({ error: "Type a message." }, { status: 400 });
  try {
    const res = await handleIncoming(
      { phoneNumberId: "simulator", wamid: `sim-${Date.now()}`, from: "simulator", canReply: true, name: "Simulator", type: "text", text },
      { dryRun: true, business: b },
    );
    return Response.json({ reply: res.reply, status: res.message?.status ?? null });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
