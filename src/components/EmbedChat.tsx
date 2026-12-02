"use client";

import { useEffect, useState } from "react";
import { Chat } from "./Chat";

/** The chat as it appears inside the website widget's iframe. */
export function EmbedChat({ slug, name, suggestions }: { slug: string; name: string; suggestions: string[] }) {
  // only known in the browser: are we inside the widget's iframe?
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading a browser-only fact after mount
    setFramed(window.parent !== window);
  }, []);

  useEffect(() => {
    // the widget asks us to focus the input when it opens
    const onMessage = (e: MessageEvent) => {
      if (e.source === window.parent && e.data?.type === "pramaan:focus") document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <div className="embed">
      <Chat
        slug={slug}
        name={name}
        mode="customer"
        suggestions={suggestions}
        persistKey={`pramaan:${slug}:conversation`}
        onClose={framed ? () => window.parent.postMessage({ type: "pramaan:close" }, "*") : undefined}
      />
    </div>
  );
}
