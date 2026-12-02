import assert from "node:assert/strict";
import { test } from "node:test";
import { numbersIn, verify, type ReplyBlock, type SentSource } from "./verify";

const fees: SentSource = {
  sectionId: "s1",
  documentId: "d1",
  documentTitle: "Fee Structure 2027",
  page: 2,
  heading: "",
  paragraphs: ["JEE Two-Year Programme: ₹1,20,000 for the full course.", "Fees can be paid in 3 instalments: April, August and December."],
};
const refund: SentSource = {
  sectionId: "s2",
  documentId: "d2",
  documentTitle: "Refund Policy",
  page: null,
  heading: "Withdrawals",
  paragraphs: ["A student who withdraws within 15 days of joining gets 80% of the fee back.", "No refund is given after 15 days."],
};
const sent = [fees, refund];
const cite = (i: number, s: number, e: number) => ({
  type: "search_result_location" as const,
  search_result_index: i,
  start_block_index: s,
  end_block_index: e,
  cited_text: sent[i].paragraphs.slice(s, e).join(""),
});
const text = (t: string, citations: ReturnType<typeof cite>[] | null = null): ReplyBlock => ({ type: "text", text: t, citations });

test("a cited answer whose figures match the source is answered", () => {
  const v = verify(
    [text("The JEE two-year programme costs ₹1,20,000", [cite(0, 0, 1)]), text(", and you can pay it in 3 instalments.", [cite(0, 1, 2)])],
    sent,
    "JEE fees kitni hai?",
  );
  assert.equal(v.status, "answered");
  assert.equal(v.sources.length, 1);
  assert.deepEqual(v.sources[0].highlight, [
    [0, 1],
    [1, 2],
  ]);
});

test("a wrong figure inside a cited sentence is blocked", () => {
  const v = verify([text("The JEE programme costs ₹1,10,000.", [cite(0, 0, 1)])], sent, "JEE fees?");
  assert.equal(v.status, "blocked");
  assert.match((v as { reason: string }).reason, /110000/);
});

test("Indian and western digit grouping are the same number", () => {
  const v = verify([text("It costs ₹120,000.", [cite(0, 0, 1)])], sent, "fees?");
  assert.equal(v.status, "answered");
});

test("a reply with no citations is not sent", () => {
  const v = verify([text("Yes, we have a hostel for outstation students.")], sent, "hostel hai?");
  assert.equal(v.status, "unanswered");
});

test("a citation whose quote does not match the document is blocked", () => {
  const forged = { ...cite(1, 0, 1), cited_text: "A student who withdraws within 30 days gets a full refund." };
  const v = verify([text("You get a full refund within 30 days.", [forged])], sent, "refund?");
  assert.equal(v.status, "blocked");
});

test("a citation to a source that was never sent is blocked", () => {
  const v = verify([text("Something.", [{ ...cite(0, 0, 1), search_result_index: 7 }])], sent, "?");
  assert.equal(v.status, "blocked");
});

test("NOT_FOUND goes to the unanswered inbox with the model's sentence", () => {
  const v = verify([text("[[NOT_FOUND]] Main ye sawaal team ko bhej deta hoon.")], sent, "Hostel ka kharcha?");
  assert.equal(v.status, "unanswered");
  assert.equal((v as { draft: string }).draft, "Main ye sawaal team ko bhej deta hoon.");
});

test("small talk is allowed but may not carry figures", () => {
  assert.equal(verify([text("[[SMALLTALK]] Namaste! Kaise madad karun?")], sent, "hi").status, "smalltalk");
  assert.equal(verify([text("[[SMALLTALK]] Hi! Our fee is 50000 only.")], sent, "hi").status, "blocked");
});

test("mostly uncited text is blocked even if one part is cited", () => {
  const v = verify(
    [
      text("Refunds are possible", [cite(1, 0, 1)]),
      text(
        ". Also, we have excellent faculty from top IITs, a modern library, air-conditioned classrooms, weekly parent meetings, free study material for every subject and a dedicated doubt-solving team available all day.",
      ),
    ],
    sent,
    "refund?",
  );
  assert.equal(v.status, "blocked");
});

test("figures the customer mentioned may be repeated", () => {
  const v = verify([text("For class 11, the JEE programme costs ₹1,20,000.", [cite(0, 0, 1)])], sent, "class 11 ke liye JEE fees?");
  assert.equal(v.status, "answered");
});

test("list markers are not treated as figures", () => {
  assert.deepEqual(numbersIn("1. Pay online\n2) Or at the desk: ₹1,20,000"), ["120000"]);
});
