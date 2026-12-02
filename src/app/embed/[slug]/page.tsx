import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmbedChat } from "@/components/EmbedChat";
import { businessBySlug } from "@/lib/db";
import { suggestionsFor } from "@/lib/suggestions";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };

export default function EmbedPage({ params }: PageProps<"/embed/[slug]">) {
  return (
    <Suspense fallback={<div className="embed" />}>
      <Embed params={params} />
    </Suspense>
  );
}

async function Embed({ params }: { params: PageProps<"/embed/[slug]">["params"] }) {
  const { slug } = await params;
  const b = await businessBySlug(slug);
  if (!b) notFound();
  return <EmbedChat slug={b.slug} name={b.name} suggestions={suggestionsFor(b.slug)} />;
}
