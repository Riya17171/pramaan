# Pramaan: answers with proof

[![CI](https://github.com/Riya17171/pramaan/actions/workflows/ci.yml/badge.svg)](https://github.com/Riya17171/pramaan/actions/workflows/ci.yml)

An AI assistant for small businesses that answers customer questions **only from the business's own documents**, links every answer to the exact line it came from, and says "I don't know" (passing the question to the owner) instead of guessing.

*Pramaan* is Hindi for "proof". The demo business, Arya Academy, a JEE/NEET coaching institute in Jaipur, and all its documents are fictional.

<img src="docs/handoff.png" alt="A customer asks about a refund and gets a cited answer; a question the documents don't cover is passed to the team instead of guessed" width="380">

## Why

A chatbot that is wrong about a fee or a refund rule costs a business money and trust, and a model's own "I'm sure" is not evidence. Pramaan treats the model as a drafter, not an authority: whatever it writes has to pass a check written in plain code before a customer sees it. If it can't be proven from the documents, the customer gets a fixed hand-off message and the owner gets the question.

## How it works

1. **Ingest** (`src/lib/ingest.ts`): PDFs, Word files, text and Markdown are split into *sections* (a PDF page or a heading section) and each section into short *passages*: one fee, one rule, one timing. A passage is the smallest thing an answer can cite.
2. **Answer** (`src/lib/answer.ts`): the whole knowledge base goes to the model as numbered passages. With Claude it uses `search_result` blocks with citations enabled and prompt caching, so follow-up questions are cheap. The model replies in the customer's language (English, Hindi or Hinglish), with citations pointing at passages.
3. **Proof check** (`src/lib/verify.ts`): before anything is shown, code checks, without trusting the model:
   - every citation points at a passage that was sent, and quotes it exactly;
   - the reply has at least one citation (greetings excepted, and those may not contain facts);
   - **every number** in the reply (fees, dates, percentages, phone numbers) appears in the passage it cites, so a wrong figure can't slip into an otherwise cited sentence;
   - most of the reply is cited text.

   Anything that fails is withheld and goes to the owner instead. When nothing is proven, the customer never sees the model's own words, only a fixed message: even an "I don't know" sentence from a model can slip in a claim.
4. **Support check** (local model only, `src/lib/providers/local.ts`): a second, independent pass asks whether the cited text really says what the answer says for this customer's situation. This catches reasoning errors that quote-matching and number-matching can't, such as "left after 10 days, so no refund" when the policy gives 80%.

Tapping a citation opens the source with the exact lines highlighted:

<img src="docs/proof.png" alt="The refund policy opens with the cited lines highlighted in yellow" width="520">

The owner dashboard turns each withheld question into something useful: answer it once and the reply becomes a citable "Team answers" passage, so the next customer who asks gets a proven answer with the owner's words as the source.

## What's built

- **Customer chat** with tap-to-see-proof: every cited number opens the exact passage and highlights the line (`/demo/arya`)
- **Hinglish and Hindi**: replies come back in the language and script the customer wrote in
- **Owner dashboard** (`/dashboard/arya`): overview and 7-day stats, an inbox of unanswered questions, full conversation history, document upload
- **Website widget**: one script tag (`public/widget.js`) adds a chat bubble that remembers returning visitors; sample client site at `/sample`
- **WhatsApp** (Meta Cloud API): signed webhook (`/api/whatsapp/webhook`) with signature verification, duplicate-safe, replies with sources and a public `/proof/<id>` page; owner answers from the inbox reach WhatsApp customers; a dashboard simulator lets you try it without a phone number
- **Two interchangeable models**: Claude (`claude-opus-5-5`) through the Anthropic API, or a free local model (Ollama, `qwen3:14b`) with no API key

## Run it locally

You need Node 22+, PostgreSQL, and either an Anthropic API key or [Ollama](https://ollama.com) with `ollama pull qwen3:14b`.

```bash
npm install
createdb pramaan && psql -d pramaan -f db/schema.sql
cp .env.local.example .env.local      # add ANTHROPIC_API_KEY, or leave it empty to use Ollama
npx tsx scripts/seed.ts               # demo business: Arya Academy (fictional)
npm run dev                           # http://localhost:3000
```

- Customer chat: `/demo/arya`. Try "I want to leave after 20 days, how much refund do I get?" (a ranged rule: 50%), then "Do you have a hostel?" (not in the documents, so it won't guess). The first answer takes a minute or two on the local model.
- Owner dashboard: `/dashboard/arya`
- Choose the model with `AI_PROVIDER=claude|local`. Without it, the app uses Claude if `ANTHROPIC_API_KEY` is set and the local model otherwise.

```bash
npm test            # proof check, WhatsApp signature + parsing, local-model citation parsing
npm run typecheck
npm run lint
```

CI runs the same three on every push. None of them needs a database or a model.

## Limitations

Honest list, so nobody has to find these out the hard way:

- **No accuracy evaluation yet.** The proof check is deterministic and unit-tested, but I haven't measured how often the assistant answers correctly over a large question set. Don't read the demo as a benchmark.
- **The small local model is slow and weaker than Claude.** On my laptop it takes one to two minutes per answer, and it sometimes misapplies ranged rules (refund windows, for example). The proof check and the support check catch most of this, not provably all of it. Claude is the model to use for real customers.
- **The proof check is strict, so it sometimes withholds a correct answer.** A number has to appear in the passage cited for the sentence that contains it. If the model cites the refund-percentage passage for a sentence that also mentions the Rs. 2,000 registration fee (which sits in a different passage), the reply is blocked and goes to the owner's inbox even though it was right. I chose a few false hand-offs over a single wrong figure shown to a customer. In my own runs of the demo's refund question on the local model, it was answered with proof 3 times out of 5; the other 2 were withheld, and none was wrong. That is five runs, not a benchmark.
- **The dashboard has no login.** Anyone who knows a business's slug can open its dashboard and owner API. That's acceptable for a fictional demo, not for real customer data: add owner authentication before deploying anywhere public.
- **The whole knowledge base is sent with every question.** It stops at about 600,000 characters (a few hundred pages); retrieval for larger libraries isn't built.
- **WhatsApp is not tested against a live number.** The webhook, signature check, parsing and reply formatting are unit-tested and the dashboard simulator exercises the full path, but it needs a Meta app and a verified number to run for real.
- **One language rule is simple on purpose.** Hinglish detection is a word list, not a classifier, so a Hinglish question with no common marker word is treated as English.

## Stack

Next.js 16 (App Router, Cache Components), React 19, TypeScript, PostgreSQL (`pg`), the Anthropic SDK, Ollama for the local model, `unpdf` and `mammoth` for document parsing.

## Roadmap

- [x] Core: upload, cited answers, proof check, "I don't know"
- [x] Owner dashboard: unanswered inbox that teaches the assistant, conversations, stats
- [x] Website widget
- [x] WhatsApp via the Meta Cloud API
- [ ] Evaluation set with measured accuracy and a count of wrong answers shown
- [ ] Owner login
- [ ] Retrieval for knowledge bases too large to send whole

## License

MIT. See [LICENSE](LICENSE).
