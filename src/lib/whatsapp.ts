import { createHmac, timingSafeEqual } from "node:crypto";
import { answer, languageOf, type ShownMessage } from "./answer";
import { q, type Business } from "./db";

/**
 * WhatsApp through Meta's Cloud API.
 *
 * Meta posts every incoming message to one webhook. We check the signature (only Meta knows the app
 * secret), ignore anything we've already handled (Meta re-sends until it gets a 200), find the business
 * by the phone number the customer wrote to, run the same answer + proof pipeline as the website, and
 * reply. WhatsApp can't show tappable source numbers, so each proven answer names its sources and links
 * to a public proof page with the exact lines highlighted.
 *
 * Settings (.env.local):
 *   WHATSAPP_TOKEN          access token from the Meta app (WhatsApp → API Setup)
 *   WHATSAPP_APP_SECRET     App settings → Basic → App secret (verifies webhook signatures)
 *   WHATSAPP_VERIFY_TOKEN   any string you choose; paste the same in Meta's webhook settings
 *   PUBLIC_URL              the https address Meta reaches this app on (for proof links)
 */

const VERSION = process.env.WHATSAPP_API_VERSION ?? "v27.0";
const GRAPH = `https://graph.facebook.com/${VERSION}`;

export function whatsappConfig() {
  return {
    token: Boolean(process.env.WHATSAPP_TOKEN),
    appSecret: Boolean(process.env.WHATSAPP_APP_SECRET),
    verifyToken: Boolean(process.env.WHATSAPP_VERIFY_TOKEN),
    publicUrl: process.env.PUBLIC_URL?.replace(/\/$/, "") ?? "",
  };
}

// ------------------------------------------------------------------------------- webhook security

/** X-Hub-Signature-256 is "sha256=" + HMAC-SHA256(raw body, app secret). Compared in constant time. */
export function signatureValid(rawBody: string, header: string | null, appSecret = process.env.WHATSAPP_APP_SECRET ?? "") {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ------------------------------------------------------------------------------- incoming

export type Incoming = {
  phoneNumberId: string;
  wamid: string;
  from: string; // the customer's WhatsApp number (or user id when they hide it behind a username)
  canReply: boolean; // false when Meta gave no phone number
  name: string;
  type: string;
  text: string;
};

type Payload = {
  entry?: Array<{
    changes?: Array<{
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: Array<{ profile?: { name?: string }; wa_id?: string; user_id?: string }>;
        messages?: Array<{ from?: string; from_user_id?: string; id?: string; type?: string; text?: { body?: string } }>;
      };
    }>;
  }>;
};

/** Customer messages in a webhook (delivery/read statuses are ignored). */
export function parseIncoming(payload: unknown): Incoming[] {
  const out: Incoming[] = [];
  for (const entry of (payload as Payload)?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change.value;
      if (change.field !== "messages" || !v?.metadata?.phone_number_id) continue;
      for (const m of v.messages ?? []) {
        if (!m.id) continue;
        const contact = v.contacts?.find((c) => c.wa_id === m.from || c.user_id === m.from_user_id) ?? v.contacts?.[0];
        out.push({
          phoneNumberId: v.metadata.phone_number_id,
          wamid: m.id,
          from: m.from ?? m.from_user_id ?? "",
          canReply: Boolean(m.from),
          name: contact?.profile?.name ?? "",
          type: m.type ?? "unknown",
          text: m.type === "text" ? (m.text?.body ?? "").trim() : "",
        });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------- outgoing

async function graph(phoneNumberId: string, body: object) {
  const res = await fetch(`${GRAPH}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export function sendText(phoneNumberId: string, to: string, body: string, replyTo?: string) {
  return graph(phoneNumberId, {
    recipient_type: "individual",
    to,
    ...(replyTo ? { context: { message_id: replyTo } } : {}),
    type: "text",
    text: { preview_url: false, body: body.slice(0, 4096) },
  });
}

/** Blue ticks plus "typing…" while the answer is prepared. */
export function markReadAndTyping(phoneNumberId: string, wamid: string) {
  return graph(phoneNumberId, { status: "read", message_id: wamid, typing_indicator: { type: "text" } });
}

/** A proven answer as WhatsApp text: WhatsApp bold is *single* stars, sources listed, proof link last. */
export function formatForWhatsApp(m: ShownMessage, publicUrl: string) {
  const body = m.text.replace(/\*\*([^*\n]+)\*\*/g, "*$1*").trim();
  if (m.status !== "answered" || !m.sources?.length) return body;
  const sources = m.sources.map((s) => `${s.n}. ${s.documentTitle}${s.page ? `, page ${s.page}` : s.heading ? ` (${s.heading})` : ""}`).join("\n");
  const proof = publicUrl ? `\n🔎 See the exact lines: ${publicUrl}/proof/${m.id}` : "";
  return `${body}\n\n📄 _From ${m.sources.length === 1 ? "this document" : "these documents"}:_\n${sources}${proof}`;
}

function onlyText(question: string) {
  const lang = languageOf(question);
  if (lang === "hinglish") return "Abhi main sirf text messages padh sakta hoon. Kripya apna sawaal type karke bhejiye.";
  return "I can only read text messages for now. Please type your question.";
}

// ------------------------------------------------------------------------------- the pipeline

/** Find (or open) this customer's WhatsApp conversation; a gap of 24 h starts a new one. */
async function conversationFor(b: Business, msg: Incoming) {
  const [c] = await q<{ id: string }>(
    `select cv.id from conversations cv
      where cv.business_id = $1 and cv.channel = 'whatsapp' and cv.customer_ref = $2
        and exists (select 1 from messages m where m.conversation_id = cv.id and m.created_at > now() - interval '24 hours')
      order by cv.created_at desc limit 1`,
    [b.id, msg.from],
  );
  if (c) return c.id;
  const [n] = await q<{ id: string }>(
    "insert into conversations (business_id, channel, customer_ref, customer_name) values ($1, 'whatsapp', $2, $3) returning id",
    [b.id, msg.from, msg.name],
  );
  return n.id;
}

/**
 * Handle one incoming message end to end. With `dryRun` nothing is sent to Meta and the reply text is
 * returned instead (the dashboard's simulator uses this).
 */
export async function handleIncoming(msg: Incoming, opts: { dryRun?: boolean; business?: Business } = {}) {
  const b =
    opts.business ??
    (await q<Business>("select id, slug, name, about, handoff from businesses where whatsapp_phone_id = $1", [msg.phoneNumberId]))[0];
  if (!b) return { skipped: "No business is linked to this WhatsApp number." };

  if (!opts.dryRun) {
    const fresh = await q("insert into wa_inbound (wamid, business_id) values ($1, $2) on conflict do nothing returning wamid", [msg.wamid, b.id]);
    if (!fresh.length) return { skipped: "Already handled." };
    await markReadAndTyping(msg.phoneNumberId, msg.wamid).catch((e) => console.error("typing indicator:", e.message));
  }

  let reply: string;
  let message: ShownMessage | undefined;
  if (msg.type !== "text" || !msg.text) {
    reply = onlyText(msg.text);
  } else {
    const conversationId = await conversationFor(b, msg);
    const res = await answer({ business: b, conversationId, channel: "whatsapp", customerRef: msg.from, question: msg.text.slice(0, 1000) });
    message = res.message;
    reply = formatForWhatsApp(res.message, whatsappConfig().publicUrl);
  }

  if (!opts.dryRun) {
    if (!msg.canReply) {
      console.warn("WhatsApp: customer hides their number behind a username; reply not sent.");
      return { reply, message, sent: false };
    }
    await sendText(msg.phoneNumberId, msg.from, reply, msg.wamid);
  }
  return { reply, message, sent: !opts.dryRun };
}

/**
 * The owner answered a question from the inbox: tell the WhatsApp customers who asked it, if they wrote
 * within the last 24 hours (after that WhatsApp only allows pre-approved templates).
 */
export async function notifyWhatsappCustomers(b: Business & { whatsapp_phone_id?: string | null }, messageIds: string[], question: string, answerText: string) {
  const [biz] = await q<{ whatsapp_phone_id: string | null }>("select whatsapp_phone_id from businesses where id = $1", [b.id]);
  if (!biz?.whatsapp_phone_id || !process.env.WHATSAPP_TOKEN) return { sent: 0, tooLate: 0 };
  const rows = await q<{ customer_ref: string; last: Date }>(
    `select cv.customer_ref, max(c.created_at) as last
       from messages m join conversations cv on cv.id = m.conversation_id
       join messages c on c.conversation_id = cv.id and c.role = 'customer'
      where cv.business_id = $1 and cv.channel = 'whatsapp' and m.id = any($2::uuid[]) and cv.customer_ref ~ '^[0-9]+$'
      group by cv.customer_ref`,
    [b.id, messageIds],
  );
  let sent = 0;
  let tooLate = 0;
  for (const r of rows) {
    if (Date.now() - r.last.getTime() > 24 * 3600 * 1000) {
      tooLate++;
      continue;
    }
    const lead = languageOf(question) === "hinglish" ? `Aapke sawaal “${question}” par ${b.name} team ka jawab:` : `${b.name} team's reply to your question “${question}”:`;
    await sendText(biz.whatsapp_phone_id, r.customer_ref, `${lead}\n\n${answerText}`)
      .then(() => sent++)
      .catch((e) => console.error("WhatsApp follow-up:", e.message));
  }
  return { sent, tooLate };
}
