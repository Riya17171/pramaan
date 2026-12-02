-- Pramaan schema. Multi-tenant: every row belongs to a business.
create extension if not exists pgcrypto;

create table if not exists businesses (
  id          uuid primary key default gen_random_uuid(),
  slug        text unique not null,
  name        text not null,
  about       text not null default '',          -- one line shown to the model and in the chat header
  handoff     text not null default '',          -- how a human can be reached, e.g. "Call 98xxxxxx10, 9am–7pm"
  created_at  timestamptz not null default now()
);

-- An uploaded file (or an owner-written answer, kind = 'answer').
create table if not exists documents (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  title       text not null,
  filename    text not null default '',
  kind        text not null,                      -- pdf | docx | text | answer
  pages       int  not null default 1,
  chars       int  not null default 0,
  created_at  timestamptz not null default now()
);

-- A citable unit: one PDF page or one heading section. Each becomes one search_result block,
-- and each paragraph one text block inside it, so a citation points at exact paragraphs.
create table if not exists sections (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  document_id uuid not null references documents(id) on delete cascade,
  ord         int  not null,
  page        int,                                -- PDF page number (1-based), null for non-paged sources
  heading     text not null default '',
  paragraphs  text[] not null
);
create index if not exists sections_business on sections(business_id, document_id, ord);

create table if not exists conversations (
  id           uuid primary key default gen_random_uuid(),
  business_id  uuid not null references businesses(id) on delete cascade,
  channel      text not null default 'web',       -- web | whatsapp | dashboard
  customer_ref text not null default '',
  created_at   timestamptz not null default now()
);

create table if not exists messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  role            text not null,                  -- customer | assistant
  text            text not null,
  status          text,                           -- assistant only: answered | smalltalk | unanswered | blocked | error
  reason          text,                           -- why an answer was withheld
  answer          jsonb,                          -- assistant only: segments + sources shown to the customer
  usage           jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists messages_conversation on messages(conversation_id, created_at);

-- Phase 2: the owner's inbox. An assistant message that was withheld stays open until the owner answers or dismisses it.
alter table messages add column if not exists resolution text;          -- answered | dismissed
alter table messages add column if not exists resolved_at timestamptz;
alter table messages add column if not exists answer_section uuid references sections(id) on delete set null;
create index if not exists messages_open on messages(status) where resolution is null;

-- Phase 4: WhatsApp. A business is linked by the phone number ID Meta gives it.
alter table businesses add column if not exists whatsapp_phone_id text unique;
alter table conversations add column if not exists customer_name text not null default '';
-- every incoming WhatsApp message id we have handled: Meta re-sends until it gets a 200, so never answer twice
create table if not exists wa_inbound (
  wamid       text primary key,
  business_id uuid references businesses(id) on delete cascade,
  received_at timestamptz not null default now()
);
