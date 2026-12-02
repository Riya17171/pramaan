import { after } from "next/server";
import { handleIncoming, parseIncoming, signatureValid } from "@/lib/whatsapp";

// answering can take a while (especially on a local model); Meta only waits for our 200
export const maxDuration = 300;

/** Meta's one-time check when the webhook is saved: echo the challenge if our verify token matches. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (expected && p.get("hub.mode") === "subscribe" && p.get("hub.verify_token") === expected) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text(); // the signature covers the exact bytes, so read before parsing
  if (!signatureValid(raw, req.headers.get("x-hub-signature-256"))) return new Response("Invalid signature", { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  // reply 200 straight away, then do the slow part
  for (const msg of parseIncoming(payload)) {
    after(() => handleIncoming(msg).catch((e) => console.error("WhatsApp message failed:", e)));
  }
  return new Response("OK", { status: 200 });
}
