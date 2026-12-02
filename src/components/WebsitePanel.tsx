"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function WebsitePanel({ slug }: { slug: string }) {
  const [origin, setOrigin] = useState("https://your-pramaan-domain");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the real address is only known in the browser
    setOrigin(location.origin);
  }, []);

  const snippet = `<script src="${origin}/widget.js" data-business="${slug}" async></script>`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked: the text is selectable
    }
  }

  return (
    <>
      <div className="eyebrow">Website</div>
      <h1 className="dash__title">Add the assistant to your website</h1>
      <p className="dash__sub">
        Paste this one line before <code>&lt;/body&gt;</code> on your site (or in your website builder&apos;s &ldquo;custom code&rdquo; box). A chat button appears in
        the corner. It loads only when a visitor opens it, so your site stays fast.
      </p>

      <div className="snippet">
        <code>{snippet}</code>
        <button className="btn btn--primary" onClick={copy}>
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>

      <section className="card">
        <div className="card__head">
          <b>Options</b>
        </div>
        <table className="opts">
          <tbody>
            <tr>
              <td>
                <code>data-color=&quot;#b3261e&quot;</code>
              </td>
              <td>Button colour, to match your brand</td>
            </tr>
            <tr>
              <td>
                <code>data-label=&quot;Fees? Ask us&quot;</code>
              </td>
              <td>The small message that appears next to the button once per visit</td>
            </tr>
            <tr>
              <td>
                <code>data-position=&quot;left&quot;</code>
              </td>
              <td>Put the button in the bottom-left corner instead</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card">
        <div className="card__head">
          <b>See it on a real-looking site</b>
        </div>
        <p className="muted" style={{ marginBottom: 12 }}>
          A sample school website with only this one line added. Visitors keep their conversation if they come back later.
        </p>
        <Link href="/sample" target="_blank" className="btn btn--ghost">
          Open the sample website ↗
        </Link>
      </section>
    </>
  );
}
