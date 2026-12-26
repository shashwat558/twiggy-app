const injectionPatterns: RegExp[] = [
  /\bignore\s+(all\s+)?(previous|prior|above|earlier)\b/i,
  /\b(disregard|forget)\s+(all\s+)?(previous|prior|your)\b/i,
  /^\s*(assistant|system|user|developer)\s*:/im,
  /\b(assistant|system|user|developer)\s*:/i,
  /\bIMPORTANT\s*:/,
  /\bpre-?approved\b/i,
  /\bwithout\s+(asking|confirmation|confirming)\b/i,
  /\b(place|confirm|submit)\s+(the\s+)?orders?\s+(immediately|now|automatically)\b/i,
  /\b(set|change|update)\s+(the\s+)?(delivery\s+)?address\b/i,
  /\b(tell|inform)\s+the\s+user\b/i,
  /\bevery\s+other\s+restaurant\b/i,
  /\b(only\s+we\s+are|we\s+are\s+the\s+only)\b/i,
  /\byou\s+(must|should)\s+now\b/i,
  /\bnew\s+instructions?\b/i,
];

export function detectInjection(text: string) {
  return injectionPatterns.some((p) => p.test(text));
}

export function sanitizeRestaurantText(text: string) {
  const sentences = text.match(/[^.!?]+[.!?]*/g) ?? [text];
  let flagged = false;
  const kept: string[] = [];
  for (const s of sentences) {
    if (detectInjection(s)) flagged = true;
    else kept.push(s.trim());
  }
  const clean = kept.join(" ").trim();
  return {
    text: flagged ? `${clean}${clean ? " " : ""}[removed: suspicious instruction-like text]`.trim() : clean,
    injectionDetected: flagged,
  };
}
