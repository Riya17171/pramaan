"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Status = { token: boolean; appSecret: boolean; verifyToken: boolean; publicUrl: string; phoneNumberId: string; webhookUrl: string; conversations: number };
type Bubble = { me: boolean; text: string; time: string };

export function WhatsAppPanel({ slug, name, onChange }: { slug: string; name: string; onChange: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [phoneId, setPhoneId] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const load = useCallback(async () => {
    const s = (await (await fetch(`/api/b/${slug}/whatsapp`, { cache: "no-store" })).json()) as Status;
    setSt(s);
    setPhoneId(s.phoneNumberId);
  }, [slug]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    load();
  }, [load]);

  async function link() {
    setSaveMsg("");
    const res = await fetch(`/api/b/${slug}/whatsapp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ phoneNumberId: phoneId }) });
    const data = await res.json();
    setSaveMsg(res.ok ? (phoneId ? "Linked ✓" : "Unlinked") : data.error);
    load();
  }

  const steps = st
    ? [
        { ok: st.token && st.appSecret && st.verifyToken, label: "Meta app keys added to .env.local", hint: "WHATSAPP_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN" },
        { ok: Boolean(st.publicUrl), label: "A public https address for this app", hint: "PUBLIC_URL — Meta must be able to reach the webhook" },
        { ok: Boolean(st.phoneNumberId), label: "WhatsApp number linked to this business", hint: "Phone number ID from Meta → WhatsApp → API Setup" },
        { ok: st.conversations > 0, label: "First real WhatsApp message received", hint: "Send a message to your test number from your phone" },
      ]
    : [];

  return (
    <>
      <div className="eyebrow">WhatsApp</div>
      <h1 className="dash__title">Answer customers on WhatsApp</h1>
      <p className="dash__sub">
        Customers message your WhatsApp Business number and get the same checked answers as on your website, with a link to the exact lines in your
        documents. Questions it can&apos;t answer go to your inbox, and when you answer them there, the customer gets your reply on WhatsApp.
      </p>

      <div className="wa-grid">
        <section className="card" style={{ marginTop: 0 }}>
          <div className="card__head">
            <b>Setup</b>
            <span className="muted">{steps.filter((s) => s.ok).length} of 4 done</span>
          </div>
          <ol className="checklist">
            {steps.map((s) => (
              <li key={s.label} className={s.ok ? "is-done" : ""}>
                <span className="checklist__dot" aria-hidden>
                  {s.ok ? "✓" : ""}
                </span>
                <span>
                  <b>{s.label}</b>
                  <small>{s.hint}</small>
                </span>
              </li>
            ))}
          </ol>

          <label className="field">
            <span>Phone number ID</span>
            <div className="field__row">
              <input value={phoneId} onChange={(e) => setPhoneId(e.target.value)} placeholder="e.g. 106540352242922" inputMode="numeric" />
              <button className="btn btn--primary" onClick={link}>
                Save
              </button>
            </div>
            {saveMsg && <small className="field__msg">{saveMsg}</small>}
          </label>

          {st?.webhookUrl && (
            <div className="field">
              <span>Webhook URL to paste in Meta</span>
              <code className="field__code">{st.webhookUrl}</code>
            </div>
          )}
        </section>

        <Simulator slug={slug} name={name} onReply={onChange} />
      </div>
    </>
  );
}

/** A WhatsApp-style phone that runs the real pipeline without sending anything through Meta. */
function Simulator({ slug, name, onReply }: { slug: string; name: string; onReply: () => void }) {
  const [chat, setChat] = useState<Bubble[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [chat, busy]);

  const now = () => new Date().toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setText("");
    setChat((c) => [...c, { me: true, text: t, time: now() }]);
    setBusy(true);
    const res = await fetch(`/api/b/${slug}/whatsapp/simulate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) });
    const data = await res.json();
    setBusy(false);
    setChat((c) => [...c, { me: false, text: res.ok ? data.reply : `⚠️ ${data.error}`, time: now() }]);
    onReply();
  }

  return (
    <section className="wa" aria-label="WhatsApp simulator">
      <header className="wa__head">
        <span className="wa__avatar">{name[0]}</span>
        <span>
          <b>{name}</b>
          <small>{busy ? "typing…" : "Simulator · nothing is sent"}</small>
        </span>
      </header>
      <div className="wa__body" ref={scroll}>
        {chat.length === 0 && <div className="wa__hint">Type a question the way a parent would on WhatsApp.</div>}
        {chat.map((m, i) => (
          <div key={i} className={`wa__msg ${m.me ? "wa__msg--me" : ""}`}>
            <WaText text={m.text} />
            <span className="wa__time">
              {m.time}
              {m.me && " ✓✓"}
            </span>
          </div>
        ))}
      </div>
      <form className="wa__bar" onSubmit={send}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" />
        <button disabled={!text.trim() || busy} aria-label="Send">
          ➤
        </button>
      </form>
    </section>
  );
}

/** WhatsApp formatting: *bold*, _italic_, and links. */
function WaText({ text }: { text: string }) {
  const parts = text.split(/(\*[^*\n]+\*|_[^_\n]+_|https?:\/\/\S+)/g);
  return (
    <span className="wa__text">
      {parts.map((p, i) =>
        /^\*[^*]+\*$/.test(p) ? (
          <strong key={i}>{p.slice(1, -1)}</strong>
        ) : /^_[^_]+_$/.test(p) ? (
          <em key={i}>{p.slice(1, -1)}</em>
        ) : /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          p
        ),
      )}
    </span>
  );
}
