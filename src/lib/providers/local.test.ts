import assert from "node:assert/strict";
import { test } from "node:test";
import { verify, type SentSource } from "../verify";
import { numberPassages, toBlocks } from "./local";

const sources: SentSource[] = [
  {
    sectionId: "s1",
    documentId: "d1",
    documentTitle: "Fee Structure",
    page: 1,
    heading: "",
    paragraphs: ["JEE One-Year Programme: Rs. 72,000.", "NEET One-Year Programme: Rs. 68,000."],
  },
  { sectionId: "s2", documentId: "d1", documentTitle: "Fee Structure", page: 2, heading: "", paragraphs: ["Pay in 3 instalments: 50%, 25% and 25%."] },
];
const { passages, text } = numberPassages(sources);

test("passages are numbered across all sources", () => {
  assert.equal(passages.length, 3);
  assert.match(text, /\[P3\] Pay in 3 instalments/);
});

test("markers become citations with the quote taken from our own data", () => {
  const blocks = toBlocks("The JEE one-year fee is Rs. 72,000 [P1]. You can pay in 3 instalments [P3].", sources, passages);
  const v = verify(blocks, sources, "JEE 1 year fees?");
  assert.equal(v.status, "answered");
  assert.equal(v.segments[0].text, "The JEE one-year fee is Rs. 72,000.");
  assert.deepEqual(
    v.sources.map((s) => s.sectionId),
    ["s1", "s2"],
  );
});

test("grouped markers [P1, P2] and repeated [P1][P2] both work", () => {
  for (const reply of ["JEE is Rs. 72,000 and NEET is Rs. 68,000 [P1, P2].", "JEE is Rs. 72,000 and NEET is Rs. 68,000 [P1][P2]."]) {
    const v = verify(toBlocks(reply, sources, passages), sources, "fees?");
    assert.equal(v.status, "answered", reply);
  }
});

test("a figure the cited passage does not contain is blocked", () => {
  const v = verify(toBlocks("The JEE one-year fee is Rs. 75,000 [P1].", sources, passages), sources, "fees?");
  assert.equal(v.status, "blocked");
});

test("a citation to a passage number that does not exist is blocked", () => {
  const v = verify(toBlocks("The fee is Rs. 72,000 [P9].", sources, passages), sources, "fees?");
  assert.equal(v.status, "blocked");
});

test("an answer with no markers is not sent", () => {
  const v = verify(toBlocks("The JEE fee is Rs. 72,000.", sources, passages), sources, "fees?");
  assert.equal(v.status, "unanswered");
});
