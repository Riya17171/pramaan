"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Chat } from "./Chat";
import { ConversationsPanel } from "./ConversationsPanel";
import { InboxPanel } from "./InboxPanel";
import { KnowledgePanel } from "./KnowledgePanel";
import { OverviewPanel } from "./OverviewPanel";
import { WebsitePanel } from "./WebsitePanel";
import { WhatsAppPanel } from "./WhatsAppPanel";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "inbox", label: "Unanswered" },
  { id: "conversations", label: "Conversations" },
  { id: "knowledge", label: "Knowledge" },
  { id: "website", label: "Website" },
  { id: "whatsapp", label: "WhatsApp" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function Dashboard({ slug, name, suggestions }: { slug: string; name: string; suggestions: string[] }) {
  const [tab, setTab] = useState<Tab>("overview");
  // bumped whenever something changes (a test question, an inbox answer) so every panel reloads
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  // the tab lives in the URL hash so a refresh or a shared link keeps it
  useEffect(() => {
    const fromHash = () => {
      const h = location.hash.slice(1) as Tab;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const go = (t: Tab) => {
    history.replaceState(null, "", `#${t}`);
    setTab(t);
  };

  useEffect(() => {
    fetch(`/api/b/${slug}/stats`, { cache: "no-store" })
      .then((r) => r.json())
      .then((s) => setOpen(s.open ?? 0))
      .catch(() => {});
  }, [slug, version]);

  return (
    <div className="dash">
      <aside className="dash__nav">
        <Link href="/" className="logo">
          <span className="logo__mark">P</span> Pramaan
        </Link>
        <div className="dash__biz">
          <b>{name}</b>
          <span>Demo workspace</span>
        </div>
        <nav className="navlist" aria-label="Dashboard">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "is-active" : ""} onClick={() => go(t.id)} aria-current={tab === t.id ? "page" : undefined}>
              {t.label}
              {t.id === "inbox" && open ? <em className="count">{open}</em> : null}
            </button>
          ))}
        </nav>
        <div style={{ marginTop: "auto", fontSize: 12.5, color: "var(--muted)" }}>
          Customer link:
          <br />
          <Link href={`/demo/${slug}`} style={{ color: "var(--accent)" }}>
            /demo/{slug} ↗
          </Link>
        </div>
      </aside>

      <nav className="dash__tabs" aria-label="Dashboard">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? "is-active" : ""} onClick={() => go(t.id)}>
            {t.label}
            {t.id === "inbox" && open ? <em className="count">{open}</em> : null}
          </button>
        ))}
      </nav>

      <main className="dash__main">
        {tab === "overview" && <OverviewPanel slug={slug} name={name} version={version} goInbox={() => go("inbox")} />}
        {tab === "inbox" && <InboxPanel slug={slug} version={version} onChange={bump} />}
        {tab === "conversations" && <ConversationsPanel slug={slug} name={name} version={version} />}
        {tab === "knowledge" && <KnowledgePanel slug={slug} version={version} />}
        {tab === "website" && <WebsitePanel slug={slug} />}
        {tab === "whatsapp" && <WhatsAppPanel slug={slug} name={name} onChange={bump} />}
      </main>

      <section className="dash__test">
        <div className="dash__test-head">
          <b>Test your assistant</b>
          <Link href={`/demo/${slug}`} target="_blank">
            Open customer view ↗
          </Link>
        </div>
        <Chat slug={slug} name={name} mode="owner" suggestions={suggestions} compact onReply={bump} />
      </section>
    </div>
  );
}
