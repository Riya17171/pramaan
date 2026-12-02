"use client";

import { useCallback, useEffect, useState } from "react";
import type { ShownMessage } from "@/lib/answer";
import type { ShownSource } from "@/lib/verify";
import { BotMessage, ProofSheet } from "./Chat";
import { ago } from "./InboxPanel";

type Conv = { id: string; channel: string; started: string; last: string; questions: number; held: number; first: string };
type Row = {
  id: string;
  role: "customer" | "assistant";
  text: string;
  status: ShownMessage["status"] | null;
  reason: string | null;
  answer: { segments?: ShownMessage["segments"]; sources?: ShownSource[]; draft?: string } | null;
  usage: ShownMessage["usage"] | null;
  created_at: string;
  resolution: string | null;
};

const CHANNEL: Record<string, string> = { web: "Website", whatsapp: "WhatsApp", dashboard: "Test" };

export function ConversationsPanel({ slug, name, version }: { slug: string; name: string; version: number }) {
  const [list, setList] = useState<Conv[] | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [proof, setProof] = useState<ShownSource | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/b/${slug}/conversations`, { cache: "no-store" });
    setList((await res.json()).conversations ?? []);
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount and after changes elsewhere
    load();
  }, [load, version]);

  async function openConv(id: string) {
    setActive(id);
    setRows(null);
    const res = await fetch(`/api/b/${slug}/conversations/${id}`, { cache: "no-store" });
    setRows((await res.json()).messages ?? []);
  }

  return (
    <>
      <div className="eyebrow">Conversations</div>
      <h1 className="dash__title">Every chat, with its proof</h1>
      <p className="dash__sub">Read what customers asked and exactly what they were told. Tap a number in any answer to see the line it came from.</p>

      <div className="convs">
        <div className="convs__list">
          {list === null && <div className="empty">Loading…</div>}
          {list?.length === 0 && <div className="empty">No conversations yet.</div>}
          {list?.map((c) => (
            <button key={c.id} className={`conv ${active === c.id ? "is-active" : ""}`} onClick={() => openConv(c.id)}>
              <span className="conv__first">{c.first}</span>
              <span className="conv__meta">
                <span className="conv__ch">{CHANNEL[c.channel] ?? c.channel}</span>
                {c.questions} question{c.questions === 1 ? "" : "s"}
                {c.held > 0 && <span className="conv__held"> · {c.held} handed to team</span>} · {ago(c.last)}
              </span>
            </button>
          ))}
        </div>

        <div className="convs__view">
          {!active && <div className="empty">Choose a conversation to read it.</div>}
          {active && rows === null && <div className="empty">Loading…</div>}
          {rows && (
            <div className="transcript">
              {rows.map((r) =>
                r.role === "customer" ? (
                  <div key={r.id} className="msg msg--me">
                    {r.text}
                  </div>
                ) : (
                  <div key={r.id} className="transcript__bot">
                    <BotMessage
                      owner
                      onProof={setProof}
                      m={{
                        id: r.id,
                        role: "assistant",
                        text: r.text,
                        status: r.status ?? undefined,
                        segments: r.answer?.segments,
                        sources: r.answer?.sources,
                        reason: r.reason ?? undefined,
                        draft: r.answer?.draft,
                        usage: r.usage ?? undefined,
                        createdAt: r.created_at,
                      }}
                    />
                    {r.resolution && <div className="resolved">{r.resolution === "answered" ? "✓ You answered this from the inbox" : "Dismissed"}</div>}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      </div>
      {proof && <ProofSheet source={proof} name={name} onClose={() => setProof(null)} />}
    </>
  );
}
