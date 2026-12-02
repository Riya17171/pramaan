"use client";

import { useEffect, useRef, useState } from "react";
import type { ShownMessage } from "@/lib/answer";
import type { ShownSource } from "@/lib/verify";

type Props = {
  slug: string;
  name: string;
  /** owner mode shows why answers were withheld, the model's draft, and token usage */
  mode: "customer" | "owner";
  suggestions: string[];
  compact?: boolean;
  /** called after each reply (the dashboard refreshes its inbox and stats) */
  onReply?: () => void;
  /** shows a close button (the website widget) */
  onClose?: () => void;
  /** remember the conversation in this browser under this key, and restore it on return */
  persistKey?: string;
};

type Msg = ShownMessage & { local?: boolean };
type Usage = NonNullable<ShownMessage["usage"]>;

export function Chat({ slug, name, mode, suggestions, compact, onReply, onClose, persistKey }: Props) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [proof, setProof] = useState<ShownSource | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [messages, pending]);

  // a returning visitor sees their earlier conversation (storage can be blocked: then they just start fresh)
  useEffect(() => {
    if (!persistKey) return;
    let id: string | null = null;
    try {
      id = localStorage.getItem(persistKey);
    } catch {}
    if (!id) return;
    fetch(`/api/b/${slug}/chat?conversationId=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.messages?.length) return;
        setConversationId(id!);
        setMessages(data.messages);
      })
      .catch(() => {});
  }, [persistKey, slug]);

  async function ask(question: string) {
    question = question.trim();
    if (!question || pending) return;
    setError("");
    setDraft("");
    setPending(true);
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "customer", text: question, createdAt: new Date().toISOString(), local: true }]);
    try {
      const res = await fetch(`/api/b/${slug}/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question, conversationId, channel: mode === "owner" ? "dashboard" : "web" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
      setConversationId(data.conversationId);
      if (persistKey) {
        try {
          localStorage.setItem(persistKey, data.conversationId);
        } catch {}
      }
      setMessages((m) => [...m, data.message]);
      onReply?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setPending(false);
      input.current?.focus();
    }
  }

  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="chat">
      {!compact && (
        <header className="chat__head">
          <div className="avatar" aria-hidden>
            {initials}
          </div>
          <div>
            <div className="chat__name">{name}</div>
            <div className="chat__trust">
              <Check size={13} /> Answers only from {name}&apos;s official documents
            </div>
          </div>
          {onClose && (
            <button className="chat__close" onClick={onClose} aria-label="Close chat">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}
        </header>
      )}

      <div className="chat__scroll" ref={scroll}>
        {messages.length === 0 && (
          <div className="chat__intro">
            <div className="eyebrow">{mode === "owner" ? "Test your assistant" : "Ask anything"}</div>
            <h2>{mode === "owner" ? "Ask what your customers ask" : `Questions about ${name}?`}</h2>
            <p style={{ margin: 0 }}>
              Every answer links to the exact line in {name}&apos;s documents. If the answer isn&apos;t there, it says so instead of guessing.
            </p>
            <div className="suggest">
              {suggestions.map((s) => (
                <button key={s} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) =>
          m.role === "customer" ? (
            <div key={m.id} className="msg msg--me">
              {m.text}
            </div>
          ) : (
            <BotMessage key={m.id} m={m} owner={mode === "owner"} onProof={setProof} />
          ),
        )}

        {pending && (
          <div className="typing" role="status">
            <span className="typing__dots" aria-hidden>
              <i />
              <i />
              <i />
            </span>
            Checking {name}&apos;s documents…
          </div>
        )}
        {error && <div className="chat__error">{error}</div>}
      </div>

      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <textarea
          ref={input}
          rows={1}
          value={draft}
          placeholder="Type your question…"
          aria-label="Your question"
          onChange={(e) => {
            setDraft(e.target.value);
            e.target.style.height = "auto";
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(draft);
            }
          }}
        />
        <button className="send" disabled={!draft.trim() || pending} aria-label="Send">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>

      {proof && <ProofSheet source={proof} name={name} onClose={() => setProof(null)} />}
    </div>
  );
}

export function BotMessage({ m, owner, onProof }: { m: Msg; owner: boolean; onProof: (s: ShownSource) => void }) {
  const held = m.status === "unanswered" || m.status === "blocked" || m.status === "error";
  const sources = m.sources ?? [];

  if (held) {
    return (
      <div className="msg msg--bot msg--held">
        <div className="held">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M4 12h12M12 6l6 6-6 6" />
          </svg>
          <div className="msg__text">{m.text}</div>
        </div>
        {owner && (
          <div className="owner-note">
            <b>{m.status === "unanswered" ? "Not in your documents" : "Withheld by the proof check"}</b> — {m.reason}
            {m.status === "unanswered" && <> This question will appear in your Unanswered inbox.</>}
            {m.draft && m.status === "blocked" && (
              <details>
                <summary>What the AI drafted</summary>
                <pre>{m.draft}</pre>
              </details>
            )}
            {m.usage && <UsageLine u={m.usage} />}
          </div>
        )}
      </div>
    );
  }

  const byN = new Map(sources.map((s) => [s.n, s]));
  return (
    <div className="msg msg--bot">
      <div className="msg__text">
        {(m.segments ?? [{ text: m.text, cites: [] }]).map((seg, i) => (
          <span key={i}>
            <Rich text={seg.text} />
            {seg.cites.map((n) => (
              <button key={n} className="cite" onClick={() => byN.get(n) && onProof(byN.get(n)!)} aria-label={`Show source ${n}`}>
                {n}
              </button>
            ))}
          </span>
        ))}
      </div>
      {sources.length > 0 && (
        <>
          <div className="sources">
            {sources.map((s) => (
              <button key={s.n} className="source" onClick={() => onProof(s)}>
                <span className="source__n">{s.n}</span>
                <span className="source__title">
                  {s.documentTitle}
                  {s.page ? ` · page ${s.page}` : s.heading ? ` · ${s.heading}` : ""}
                </span>
                <span className="source__go">See proof →</span>
              </button>
            ))}
          </div>
          <div className="verified">
            <Check size={13} /> Every figure checked against the {sources.length === 1 ? "source" : `${sources.length} sources`}
          </div>
        </>
      )}
      {owner && m.usage && <UsageLine u={m.usage} />}
    </div>
  );
}

/** Light formatting models use in chat: **bold** and "- " list lines. Everything else stays plain text. */
function Rich({ text }: { text: string }) {
  const lines = text.replace(/^(\s*)[-*]\s+/gm, "$1• ").split(/(\*\*[^*\n]+\*\*)/g);
  return (
    <>
      {lines.map((part, i) => (part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part))}
    </>
  );
}

function UsageLine({ u }: { u: Usage }) {
  const secs = (u.ms / 1000).toFixed(1);
  return (
    <div className="usage">
      {u.provider === "local"
        ? `${u.model} on this computer · ${secs} s · ₹0`
        : `${u.model} · ${secs} s · ${u.input.toLocaleString()} in · ${u.output.toLocaleString()} out · ${u.cacheRead.toLocaleString()} from cache`}
    </div>
  );
}

export function ProofSheet({ source, name, onClose }: { source: ShownSource; name: string; onClose: () => void }) {
  const cited = new Set(source.highlight.flatMap(([a, z]) => Array.from({ length: z - a }, (_, i) => a + i)));
  const first = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    first.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const firstCited = Math.min(...cited);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Source" onClick={(e) => e.stopPropagation()}>
        <div className="sheet__grip" />
        <div className="sheet__head">
          <div>
            <div className="eyebrow">Source {source.n}</div>
            <div className="sheet__title">{source.documentTitle}</div>
            <div className="sheet__where">{[source.page ? `Page ${source.page}` : "", source.heading].filter(Boolean).join(" · ") || "From the document"}</div>
          </div>
          <button className="sheet__close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="page">
          {source.paragraphs.map((p, i) => {
            const isCited = cited.has(i);
            const ref = i === firstCited ? first : undefined;
            return (
              <p key={i} ref={ref} className={isCited ? "is-cited" : undefined}>
                {isCited ? <mark>{p}</mark> : p}
              </p>
            );
          })}
        </div>
        <div className="sheet__foot">
          <Check size={14} /> Highlighted text is quoted word for word from {name}&apos;s document.
        </div>
      </div>
    </div>
  );
}

function Check({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}
