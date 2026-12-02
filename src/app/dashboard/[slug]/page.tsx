import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Dashboard } from "@/components/Dashboard";
import { businessBySlug } from "@/lib/db";
import { suggestionsFor } from "@/lib/suggestions";

export const metadata: Metadata = { title: "Dashboard · Pramaan" };

export default function DashboardPage({ params }: PageProps<"/dashboard/[slug]">) {
  return (
    <Suspense fallback={<div className="dash" />}>
      <Owner params={params} />
    </Suspense>
  );
}

async function Owner({ params }: { params: PageProps<"/dashboard/[slug]">["params"] }) {
  const { slug } = await params;
  const b = await businessBySlug(slug);
  if (!b) notFound();
  return <Dashboard slug={b.slug} name={b.name} suggestions={suggestionsFor(b.slug)} />;
}
