import Anthropic from "@anthropic-ai/sdk";
import { rules, sourceTitle, type Provider } from "./types";

/**
 * Claude, with the API's own citations: the documents go in as `search_result` blocks and every claim in
 * the reply comes back tied to the exact passages it was drawn from. The documents are the first thing in
 * the conversation and are cached, so follow-up questions (from any customer) reuse them cheaply.
 */
const MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;

export const claude: Provider = async ({ business, sources, turns }) => {
  client ??= new Anthropic();
  const kb: Anthropic.Beta.Messages.BetaSearchResultBlockParam[] = sources.map((s, i) => ({
    type: "search_result",
    source: `pramaan://section/${s.sectionId}`,
    title: sourceTitle(s),
    content: s.paragraphs.map((text) => ({ type: "text" as const, text })),
    citations: { enabled: true },
    ...(i === sources.length - 1 ? { cache_control: { type: "ephemeral" as const } } : {}),
  }));

  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  turns.forEach((t, i) => {
    const role = t.role === "customer" ? ("user" as const) : ("assistant" as const);
    if (i === 0) messages.push({ role: "user", content: [...kb, { type: "text", text: t.text }] });
    else messages.push({ role, content: t.text });
  });

  const started = Date.now();
  let response: Anthropic.Beta.Messages.BetaMessage;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      system: rules(business, "The citation system attaches your sources automatically."),
      messages,
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error("The Anthropic API key is invalid. Check ANTHROPIC_API_KEY in .env.local.");
    throw e;
  }

  const usage = {
    provider: "claude" as const,
    model: response.model,
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
    cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    ms: Date.now() - started,
    stop: response.stop_reason,
  };
  if (response.stop_reason === "refusal") return { kind: "declined", usage };
  if (response.stop_reason === "max_tokens") return { kind: "cut-off", usage };
  return { kind: "reply", blocks: response.content, usage };
};
