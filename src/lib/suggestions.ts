/** Starter questions shown before the first message. Mixes languages and includes one the documents can't answer. */
export function suggestionsFor(slug: string): string[] {
  if (slug === "arya")
    return [
      "JEE 2-year course ki fees kitni hai?",
      "Can I pay the NEET fee in instalments?",
      "Agar 10 din baad course chhod du to refund milega?",
      "Evening batch timings?",
      "Do you have a hostel?",
    ];
  return ["What are your timings?", "How much does it cost?", "How do I get started?"];
}
