import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { q } from "@/lib/db";
import type { ShownSource } from "@/lib/verify";

export const metadata: Metadata = { title: "Proof · Pramaan", robots: { index: false } };

/**
 * The page a WhatsApp answer links to: the question, the answer, and the exact lines from the business's
 * documents it was drawn from, highlighted. The link carries a random id, so only the person who got the
 * answer (or someone they share it with) can open it.
 */
export default function ProofPage({ params }: PageProps<"/proof/[id]">) {
  return (
    <Suspense fallback={<div className="proof" />}>
      <Proof params={params} />
    </Suspense>
  );
}

async function Proof({ params }: { params: PageProps<"/proof/[id]">["params"] }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [m] = await q<{ text: string; answer: { sources?: ShownSource[] } | null; created_at: Date; name: string; question: string | null }>(
    `select m.text, m.answer, m.created_at, b.name,
            (select c.text from messages c where c.conversation_id = m.conversation_id and c.role = 'customer' and c.created_at <= m.created_at
              order by c.created_at desc limit 1) as question
       from messages m join conversations cv on cv.id = m.conversation_id join businesses b on b.id = cv.business_id
      where m.id = $1 and m.role = 'assistant' and m.status = 'answered'`,
    [id],
  );
  if (!m) notFound();
  const sources = m.answer?.sources ?? [];

  return (
    <main className="proof">
      <div className="eyebrow">{m.name} · checked answer</div>
      <h1 className="proof__title">Where this answer comes from</h1>
      {m.question && <div className="msg msg--me proof__q">{m.question}</div>}
      <div className="msg msg--bot proof__a">
        <div className="msg__text">{m.text}</div>
      </div>

      {sources.map((s) => {
        const cited = new Set(s.highlight.flatMap(([a, z]) => Array.from({ length: z - a }, (_, i) => a + i)));
        return (
          <section key={s.n} className="proof__src">
            <div className="eyebrow">Source {s.n}</div>
            <h2 className="sheet__title">{s.documentTitle}</h2>
            <div className="sheet__where">{[s.page ? `Page ${s.page}` : "", s.heading].filter(Boolean).join(" · ") || "From the document"}</div>
            <div className="page">
              {s.paragraphs.map((p, i) => (
                <p key={i} className={cited.has(i) ? "is-cited" : undefined}>
                  {cited.has(i) ? <mark>{p}</mark> : p}
                </p>
              ))}
            </div>
          </section>
        );
      })}

      <p className="proof__foot">
        Highlighted text is quoted word for word from {m.name}&apos;s documents. Every figure in the answer was checked against it before it was sent ·{" "}
        {m.created_at.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
      </p>
    </main>
  );
}
