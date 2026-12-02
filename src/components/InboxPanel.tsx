"use client";

import { useCallback, useEffect, useState } from "react";

type Item = { key: string; question: string; asked: number; lastAsked: string; status: "unanswered" | "blocked"; reason: string; messageIds: string[] };

export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function InboxPanel({ slug, version, onChange }: { slug: string; version: number; onChange: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/b/${slug}/inbox`, { cache: "no-store" });
    setItems((await res.json()).items ?? []);
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount and after changes elsewhere
    load();
  }, [load, version]);

  async function act(item: Item, action: "answer" | "dismiss") {
    setBusy(true);
    const res = await fetch(`/api/b/${slug}/inbox`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, messageIds: item.messageIds, question: item.question, answer: text }),
    });
    setBusy(false);
    if (!res.ok) {
      alert((await res.json()).error ?? "Couldn't save.");
      return;
    }
    setWriting(null);
    setText("");
    setDone(action === "answer" ? `Saved. The next time someone asks “${item.question}”, the assistant answers from what you wrote.` : "Dismissed.");
    onChange();
  }

  return (
    <>
      <div className="eyebrow">Unanswered</div>
      <h1 className="dash__title">Questions waiting for you</h1>
      <p className="dash__sub">
        When your documents don&apos;t answer a question, or an answer fails the proof check, the customer is told the team will reply, and the question lands
        here. Answer it once and the assistant can use your answer for everyone who asks next.
      </p>

      {done && (
        <div className="toast" role="status">
          {done}
          <button onClick={() => setDone("")} aria-label="Close">
            ×
          </button>
        </div>
      )}

      <div className="inbox">
        {items === null && <div className="empty">Loading…</div>}
        {items?.length === 0 && (
          <div className="empty">
            <b style={{ display: "block", color: "var(--ink)", marginBottom: 4 }}>All clear</b>
            Every question so far was answered from your documents.
          </div>
        )}
        {items?.map((it) => (
          <article key={it.key} className="ask">
            <div className="ask__top">
              <span className={`badge ${it.status === "blocked" ? "badge--warn" : ""}`}>{it.status === "blocked" ? "Held by proof check" : "Not in your documents"}</span>
              <span className="ask__when">
                {it.asked > 1 ? <b>Asked {it.asked} times</b> : "Asked once"} · {ago(it.lastAsked)}
              </span>
            </div>
            <h3 className="ask__q">“{it.question}”</h3>
            {it.status === "blocked" && it.reason && <p className="ask__reason">{it.reason}</p>}

            {writing === it.key ? (
              <div className="ask__write">
                <textarea
                  autoFocus
                  rows={4}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Write the answer as you'd tell a customer. Include the exact figures, dates or conditions."
                />
                <div className="ask__hint">This becomes a source the assistant quotes word for word, so write only what is true for everyone who asks.</div>
                <div className="ask__actions">
                  <button className="btn btn--primary" disabled={!text.trim() || busy} onClick={() => act(it, "answer")}>
                    {busy ? "Saving…" : "Save answer"}
                  </button>
                  <button
                    className="btn btn--ghost"
                    onClick={() => {
                      setWriting(null);
                      setText("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="ask__actions">
                <button
                  className="btn btn--primary"
                  onClick={() => {
                    setWriting(it.key);
                    setText("");
                    setDone("");
                  }}
                >
                  Answer
                </button>
                <button className="btn btn--ghost" disabled={busy} onClick={() => act(it, "dismiss")}>
                  Dismiss
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
