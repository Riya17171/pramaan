import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Chat } from "@/components/Chat";
import { businessBySlug } from "@/lib/db";
import { suggestionsFor } from "@/lib/suggestions";

export const metadata: Metadata = { title: "Ask us · Pramaan" };

export default function DemoPage({ params }: PageProps<"/demo/[slug]">) {
  return (
    <Suspense fallback={<div className="demo" />}>
      <Demo params={params} />
    </Suspense>
  );
}

async function Demo({ params }: { params: PageProps<"/demo/[slug]">["params"] }) {
  const { slug } = await params;
  const b = await businessBySlug(slug);
  if (!b) notFound();
  return (
    <div className="demo">
      <aside className="demo__side">
        <Link href="/" className="logo">
          <span className="logo__mark">P</span> Pramaan
        </Link>
        <div className="demo__note">
          <div className="eyebrow">Live demo · fictional institute</div>
          <h1>Ask {b.name} anything.</h1>
          <p>
            This is what a customer sees on the website or WhatsApp. Tap a number in any answer to see the exact line in the institute&apos;s documents it came from.
          </p>
          <p>Ask something the documents don&apos;t cover, like hostel fees, and watch it refuse to guess.</p>
        </div>
      </aside>
      <div className="demo__phone">
        <Chat slug={b.slug} name={b.name} mode="customer" suggestions={suggestionsFor(b.slug)} />
      </div>
      <aside className="demo__side demo__side--right">
        <div className="demo__note">
          <Link href={`/dashboard/${b.slug}`} className="btn btn--ghost">
            Owner&apos;s dashboard →
          </Link>
        </div>
      </aside>
    </div>
  );
}
