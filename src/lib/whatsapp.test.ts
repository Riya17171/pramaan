import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import type { ShownMessage } from "./answer";
import { formatForWhatsApp, parseIncoming, signatureValid } from "./whatsapp";

const secret = "test-app-secret";
const sign = (body: string) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

const payload = {
  object: "whatsapp_business_account",
  entry: [
    {
      id: "WABA",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550001111", phone_number_id: "106540352242922" },
            contacts: [{ profile: { name: "Priya" }, wa_id: "919812345678" }],
            messages: [{ from: "919812345678", id: "wamid.A1", timestamp: "1749416383", type: "text", text: { body: " JEE fees kitni hai? " } }],
          },
        },
      ],
    },
  ],
};

test("a correctly signed body is accepted", () => {
  const body = JSON.stringify(payload);
  assert.equal(signatureValid(body, sign(body), secret), true);
});

test("a tampered body, a wrong secret or a missing header is rejected", () => {
  const body = JSON.stringify(payload);
  assert.equal(signatureValid(body.replace("JEE", "NEET"), sign(body), secret), false);
  assert.equal(signatureValid(body, sign(body), "other-secret"), false);
  assert.equal(signatureValid(body, null, secret), false);
  assert.equal(signatureValid(body, "sha256=zz", secret), false);
  assert.equal(signatureValid(body, sign(body), ""), false); // no secret configured: never trust
});

test("text messages are read with the business number, sender and name", () => {
  const [m] = parseIncoming(payload);
  assert.deepEqual(m, { phoneNumberId: "106540352242922", wamid: "wamid.A1", from: "919812345678", canReply: true, name: "Priya", type: "text", text: "JEE fees kitni hai?" });
});

test("delivery statuses are not treated as messages", () => {
  const statuses = structuredClone(payload) as unknown as { entry: { changes: { value: Record<string, unknown> }[] }[] };
  delete statuses.entry[0].changes[0].value.messages;
  statuses.entry[0].changes[0].value.statuses = [{ id: "wamid.X", status: "delivered" }];
  assert.equal(parseIncoming(statuses).length, 0);
});

test("a customer who hides their number behind a username can't be replied to", () => {
  const p = structuredClone(payload);
  const msg = p.entry[0].changes[0].value.messages[0] as Record<string, unknown>;
  delete msg.from;
  msg.from_user_id = "IN.1234";
  const [m] = parseIncoming(p);
  assert.equal(m.canReply, false);
  assert.equal(m.from, "IN.1234");
});

test("a proven answer lists its sources and links to the proof page", () => {
  const m: ShownMessage = {
    id: "0b3a6a2e-0000-4000-8000-000000000001",
    role: "assistant",
    text: "JEE 2-year fees **Rs. 1,20,000** hai.",
    status: "answered",
    sources: [{ n: 1, sectionId: "s", documentTitle: "Fee Structure 2027–28", page: 1, heading: "", paragraphs: [], highlight: [] }],
    createdAt: "",
  };
  const text = formatForWhatsApp(m, "https://pramaan.example");
  assert.match(text, /\*Rs\. 1,20,000\*/); // WhatsApp bold
  assert.match(text, /1\. Fee Structure 2027–28, page 1/);
  assert.match(text, /https:\/\/pramaan\.example\/proof\/0b3a6a2e-0000-4000-8000-000000000001/);
});

test("a hand-off message is sent as is, with no sources or link", () => {
  const m: ShownMessage = { id: "x", role: "assistant", text: "Ye jaankari documents mein nahi hai.", status: "unanswered", createdAt: "" };
  assert.equal(formatForWhatsApp(m, "https://pramaan.example"), "Ye jaankari documents mein nahi hai.");
});
