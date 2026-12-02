# Pramaan — answers with proof

An AI assistant for small businesses that answers customer questions **only from the business's own documents**, links every answer to the exact line it came from, and says "I don't know" (passing the question to the owner) instead of guessing.

## How it works

1. **Ingest** (`src/lib/ingest.ts`): PDFs, Word files, text and Markdown are split into *sections* (a PDF page or a heading section) and each section into short *passages*: one fee, one rule, one timing. A passage is the smallest thing an answer can cite.
2. **Answer** (`src/lib/answer.ts`): the whole knowledge base goes to Claude as `search_result` blocks with citations enabled, cached so follow-up questions are cheap. Claude replies in the customer's language (English, Hindi or Hinglish), with citations pointing at passages.
3. **Proof check** (`src/lib/verify.ts`): before anything is shown, code checks, without trusting the model:
   - every citation points at a passage that was sent, and quotes it exactly;
   - the reply has at least one citation (greetings excepted, and those may not contain facts);
   - **every number** in the reply (fees, dates, percentages, phone numbers) appears in the passage it cites;
   - most of the reply is cited text.
   Anything that fails is withheld and goes to the owner instead.

## Run locally

```bash
createdb pramaan && psql -d pramaan -f db/schema.sql
cp .env.local.example .env.local      # then add ANTHROPIC_API_KEY
npx tsx scripts/seed.ts               # demo business: Arya Academy (fictional)
npm run dev                           # http://localhost:3000
npx tsx --test src/lib/*.test.ts      # proof-check tests
```

- Customer chat: `/demo/arya`
- Owner dashboard: `/dashboard/arya`

## Roadmap

1. ✅ Core: upload, cited answers, proof check, "I don't know"
   - Runs free on a local model (Ollama, `qwen3:14b`) with a second-pass support check, or on Claude with `ANTHROPIC_API_KEY`
2. ✅ Owner dashboard: unanswered inbox (answer once → it becomes a citable "Team answers" passage), conversations, 7-day stats
3. ✅ Website widget: one script tag (`public/widget.js`), iframe chat that remembers returning visitors, sample client site at `/sample`
4. ✅ WhatsApp: signed webhook (`/api/whatsapp/webhook`), duplicate-safe, replies with sources + a public `/proof/<id>` page, inbox answers reach WhatsApp customers (24 h window), dashboard simulator
5. Evaluation: 100 real questions, measured accuracy and zero made-up answers

The demo institute and its documents are fictional.
