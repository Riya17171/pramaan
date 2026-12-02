"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Chat } from "./Chat";

type Section = { id: string; page: number | null; heading: string; paragraphs: string[] };
type Doc = { id: string; title: string; filename: string; kind: string; pages: number; chars: number; created_at: string; sections: Section[] };

export function Dashboard({ slug, name, suggestions }: { slug: string; name: string; suggestions: string[] }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [upload, setUpload] = useState<{ state: "idle" | "busy" | "done" | "error"; text: string }>({ state: "idle", text: "" });
  const [over, setOver] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/b/${slug}/documents`, { cache: "no-store" });
    const data = await res.json();
    setDocs(data.documents ?? []);
  }, [slug]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    load();
  }, [load]);

  async function send(files: FileList | null) {
    if (!files?.length) return;
    for (const file of Array.from(files)) {
      setUpload({ state: "busy", text: `Reading ${file.name}…` });
      const body = new FormData();
      body.append("file", file);
      const res = await fetch(`/api/b/${slug}/documents`, { method: "POST", body });
      const data = await res.json();
      if (!res.ok) {
        setUpload({ state: "error", text: `${file.name}: ${data.error}` });
        return;
      }
      setUpload({ state: "done", text: `Added ${file.name} · ${data.sections} section${data.sections === 1 ? "" : "s"}` });
      await load();
    }
  }

  async function remove(doc: Doc) {
    if (!confirm(`Remove “${doc.title}”? The assistant will stop using it straight away.`)) return;
    await fetch(`/api/b/${slug}/documents/${doc.id}`, { method: "DELETE" });
    await load();
  }

  const passages = docs?.reduce((n, d) => n + d.sections.reduce((m, s) => m + s.paragraphs.length, 0), 0) ?? 0;
  const pages = docs?.reduce((n, d) => n + d.pages, 0) ?? 0;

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
        <nav className="navlist">
          <span className="is-active">Knowledge</span>
          <span>
            Unanswered <em className="soon">next</em>
          </span>
          <span>
            Conversations <em className="soon">next</em>
          </span>
          <span>
            WhatsApp <em className="soon">soon</em>
          </span>
        </nav>
        <div style={{ marginTop: "auto", fontSize: 12.5, color: "var(--muted)" }}>
          Customer link:
          <br />
          <Link href={`/demo/${slug}`} style={{ color: "var(--accent)" }}>
            /demo/{slug} ↗
          </Link>
        </div>
      </aside>

      <main className="dash__main">
        <div className="eyebrow">Knowledge base</div>
        <h1 className="dash__title">What your assistant knows</h1>
        <p className="dash__sub">
          Upload your fee lists, policies and FAQs. The assistant answers only from these files and links every answer to the exact line it came from. If
          something isn&apos;t here, it says so.
        </p>

        <div className="stats">
          <div className="stat">
            <b>{docs?.length ?? "–"}</b>
            <span>documents</span>
          </div>
          <div className="stat">
            <b>{docs ? pages : "–"}</b>
            <span>pages</span>
          </div>
          <div className="stat">
            <b>{docs ? passages : "–"}</b>
            <span>citable passages</span>
          </div>
        </div>

        <label
          className={`drop ${over ? "is-over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            send(e.dataTransfer.files);
          }}
        >
          <input type="file" accept=".pdf,.docx,.txt,.md" multiple onChange={(e) => send(e.target.files)} />
          <span className="drop__icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
            </svg>
          </span>
          <span>
            <b>Add documents</b>
            <span>Drop PDF, Word, text or Markdown files here, or click to choose. Up to 10 MB each.</span>
          </span>
          {upload.state !== "idle" && <span className={`drop__status ${upload.state === "error" ? "is-error" : ""}`}>{upload.text}</span>}
        </label>

        <div className="docs">
          {docs === null && <div className="empty">Loading…</div>}
          {docs?.length === 0 && <div className="empty">No documents yet. Add your first one above.</div>}
          {docs?.map((d) => {
            const isOpen = open === d.id;
            const n = d.sections.reduce((m, s) => m + s.paragraphs.length, 0);
            return (
              <div key={d.id} className={`doc ${isOpen ? "is-open" : ""}`}>
                <div className="doc__row">
                  <span className="doc__type">{d.kind === "text" ? (d.filename.split(".").pop() ?? "txt") : d.kind}</span>
                  <span>
                    <div className="doc__name">{d.title}</div>
                    <div className="doc__meta">
                      {d.kind === "pdf" ? `${d.pages} page${d.pages === 1 ? "" : "s"} · ` : ""}
                      {n} passages · added {new Date(d.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                    </div>
                  </span>
                  <span className="doc__actions">
                    <button className="icon-btn" onClick={() => setOpen(isOpen ? null : d.id)} aria-label={isOpen ? "Hide passages" : "Show passages"} aria-expanded={isOpen}>
                      <svg className="doc__chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </button>
                    <button className="icon-btn is-danger" onClick={() => remove(d)} aria-label={`Remove ${d.title}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                        <path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />
                      </svg>
                    </button>
                  </span>
                </div>
                {isOpen && (
                  <div className="doc__body">
                    {d.sections.map((s) => (
                      <div className="sec" key={s.id}>
                        <div className="sec__where">{[s.page ? `Page ${s.page}` : "", s.heading].filter(Boolean).join(" · ") || "Section"}</div>
                        {s.paragraphs.map((p, i) => (
                          <p className="sec__p" key={i}>
                            {p}
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </main>

      <section className="dash__test">
        <div className="dash__test-head">
          <b>Test your assistant</b>
          <Link href={`/demo/${slug}`} target="_blank">
            Open customer view ↗
          </Link>
        </div>
        <Chat slug={slug} name={name} mode="owner" suggestions={suggestions} compact />
      </section>
    </div>
  );
}
