import { connection } from "next/server";
import { businessBySlug, q } from "@/lib/db";
import { whatsappConfig } from "@/lib/whatsapp";

/** Setup status for the dashboard: which settings exist (never their values) and the linked number. */
export async function GET(_req: Request, ctx: RouteContext<"/api/b/[slug]/whatsapp">) {
  await connection();
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const [row] = await q<{ whatsapp_phone_id: string | null }>("select whatsapp_phone_id from businesses where id = $1", [b.id]);
  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from conversations where business_id = $1 and channel = 'whatsapp' and customer_ref <> 'simulator'", [b.id]);
  const cfg = whatsappConfig();
  return Response.json({ ...cfg, phoneNumberId: row?.whatsapp_phone_id ?? "", conversations: n, webhookUrl: cfg.publicUrl ? `${cfg.publicUrl}/api/whatsapp/webhook` : "" });
}

/** Link this business to a WhatsApp phone number ID (from Meta → WhatsApp → API Setup). */
export async function POST(req: Request, ctx: RouteContext<"/api/b/[slug]/whatsapp">) {
  const { slug } = await ctx.params;
  const b = await businessBySlug(slug);
  if (!b) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as { phoneNumberId?: unknown } | null;
  const id = typeof body?.phoneNumberId === "string" ? body.phoneNumberId.trim() : "";
  if (id && !/^\d{6,25}$/.test(id)) return Response.json({ error: "The phone number ID is the long number shown under your test number in Meta, digits only." }, { status: 400 });
  try {
    await q("update businesses set whatsapp_phone_id = $2 where id = $1", [b.id, id || null]);
  } catch {
    return Response.json({ error: "That phone number ID is already linked to another business." }, { status: 409 });
  }
  return Response.json({ ok: true });
}
