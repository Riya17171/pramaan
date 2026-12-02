import { pool, q } from "./db";
import { parseText } from "./ingest";

/**
 * The owner's side: the inbox of questions the assistant could not answer, the conversations, and stats.
 *
 * Answering from the inbox turns the owner's reply into a citable passage in a "Team answers" document,
 * so the next customer who asks gets a proven answer, with the owner's words as the source.
 */

export const TEAM_ANSWERS = "Team answers";

const QUESTION_OF = `(select c.text from messages c
                      where c.conversation_id = m.conversation_id and c.role = 'customer' and c.created_at <= m.created_at
                      order by c.created_at desc limit 1)`;

export type InboxItem = {
  key: string;
  question: string;
  asked: number;
  lastAsked: string;
  status: "unanswered" | "blocked";
  reason: string;
  messageIds: string[];
};

/** Open withheld answers, grouped by question (case and spacing ignored), most asked first. */
export async function inbox(businessId: string): Promise<InboxItem[]> {
  const rows = await q<{ id: string; question: string; status: "unanswered" | "blocked"; reason: string | null; created_at: Date }>(
    `select m.id, ${QUESTION_OF} as question, m.status, m.reason, m.created_at
       from messages m join conversations cv on cv.id = m.conversation_id
      where cv.business_id = $1 and m.role = 'assistant' and m.status in ('unanswered','blocked') and m.resolution is null
      order by m.created_at desc`,
    [businessId],
  );
  const groups = new Map<string, InboxItem>();
  for (const r of rows) {
    const question = (r.question ?? "").trim();
    const key = normalise(question);
    const g = groups.get(key);
    if (g) {
      g.asked++;
      g.messageIds.push(r.id);
    } else {
      groups.set(key, { key, question, asked: 1, lastAsked: r.created_at.toISOString(), status: r.status, reason: r.reason ?? "", messageIds: [r.id] });
    }
  }
  return [...groups.values()].sort((a, b) => b.asked - a.asked || b.lastAsked.localeCompare(a.lastAsked));
}

export function normalise(question: string) {
  return question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Save the owner's answer as a citable passage and close every open copy of the question. */
export async function answerFromInbox(businessId: string, messageIds: string[], question: string, answer: string) {
  const client = await pool.connect();
  try {
    await client.query("begin");
    let {
      rows: [doc],
    } = await client.query<{ id: string }>("select id from documents where business_id = $1 and kind = 'answer' limit 1", [businessId]);
    if (!doc) {
      ({
        rows: [doc],
      } = await client.query<{ id: string }>("insert into documents (business_id, title, filename, kind) values ($1, $2, '', 'answer') returning id", [
        businessId,
        TEAM_ANSWERS,
      ]));
    }
    const paragraphs = parseText(answer).flatMap((s) => s.paragraphs);
    const {
      rows: [{ ord }],
    } = await client.query<{ ord: number }>("select coalesce(max(ord) + 1, 0) as ord from sections where document_id = $1", [doc.id]);
    const {
      rows: [section],
    } = await client.query<{ id: string }>(
      "insert into sections (business_id, document_id, ord, page, heading, paragraphs) values ($1,$2,$3,null,$4,$5) returning id",
      [businessId, doc.id, ord, question.slice(0, 200), paragraphs],
    );
    await client.query("update documents set chars = (select coalesce(sum(length(array_to_string(paragraphs, ''))), 0) from sections where document_id = $1) where id = $1", [
      doc.id,
    ]);
    await client.query(
      `update messages m set resolution = 'answered', resolved_at = now(), answer_section = $3
         from conversations cv
        where cv.id = m.conversation_id and cv.business_id = $1 and m.id = any($2::uuid[])`,
      [businessId, messageIds, section.id],
    );
    await client.query("commit");
    return section.id;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

export async function dismissFromInbox(businessId: string, messageIds: string[]) {
  await q(
    `update messages m set resolution = 'dismissed', resolved_at = now()
       from conversations cv
      where cv.id = m.conversation_id and cv.business_id = $1 and m.id = any($2::uuid[])`,
    [businessId, messageIds],
  );
}

export async function conversations(businessId: string) {
  return q<{ id: string; channel: string; started: Date; last: Date; questions: number; held: number; first: string }>(
    `select cv.id, cv.channel, cv.created_at as started,
            max(m.created_at) as last,
            count(*) filter (where m.role = 'customer')::int as questions,
            count(*) filter (where m.status in ('unanswered','blocked'))::int as held,
            (select text from messages f where f.conversation_id = cv.id and f.role = 'customer' order by f.created_at limit 1) as first
       from conversations cv join messages m on m.conversation_id = cv.id
      where cv.business_id = $1
      group by cv.id
      order by last desc
      limit 200`,
    [businessId],
  );
}

export async function transcript(businessId: string, conversationId: string) {
  return q<{ id: string; role: string; text: string; status: string | null; reason: string | null; answer: unknown; usage: unknown; created_at: Date; resolution: string | null }>(
    `select m.id, m.role, m.text, m.status, m.reason, m.answer, m.usage, m.created_at, m.resolution
       from messages m join conversations cv on cv.id = m.conversation_id
      where cv.business_id = $1 and cv.id = $2
      order by m.created_at`,
    [businessId, conversationId],
  );
}

export async function stats(businessId: string) {
  const [totals] = await q<{ questions: number; answered: number; smalltalk: number; held: number; open: number; conversations: number; avg_ms: number | null }>(
    `select count(*) filter (where m.role = 'assistant')::int as questions,
            count(*) filter (where m.status = 'answered')::int as answered,
            count(*) filter (where m.status = 'smalltalk')::int as smalltalk,
            count(*) filter (where m.status in ('unanswered','blocked'))::int as held,
            count(*) filter (where m.status in ('unanswered','blocked') and m.resolution is null)::int as open,
            count(distinct cv.id)::int as conversations,
            avg((m.usage->>'ms')::numeric) filter (where m.role = 'assistant')::int as avg_ms
       from messages m join conversations cv on cv.id = m.conversation_id
      where cv.business_id = $1`,
    [businessId],
  );
  const days = await q<{ day: string; answered: number; held: number }>(
    `select to_char(d, 'YYYY-MM-DD') as day,
            count(m.id) filter (where m.status in ('answered','smalltalk'))::int as answered,
            count(m.id) filter (where m.status in ('unanswered','blocked'))::int as held
       from generate_series(current_date - 6, current_date, interval '1 day') d
       left join (messages m join conversations cv on cv.id = m.conversation_id and cv.business_id = $1)
              on m.role = 'assistant' and m.created_at >= d and m.created_at < d + interval '1 day'
      group by d order by d`,
    [businessId],
  );
  const top = await q<{ title: string; uses: number }>(
    `select src->>'documentTitle' as title, count(*)::int as uses
       from messages m join conversations cv on cv.id = m.conversation_id,
            jsonb_array_elements(coalesce(m.answer->'sources', '[]'::jsonb)) src
      where cv.business_id = $1 and m.status = 'answered'
      group by 1 order by 2 desc limit 5`,
    [businessId],
  );
  return { ...totals, days, topSources: top };
}
