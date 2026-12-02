// PRD §4 "Question detection on Stop": the one tunable place that decides
// whether a finished turn ended with a question for the user.

const SIGN_OFF = /^(just )?(let me know|tell me|either (way|works|is fine)|no rush|thanks|thank you|happy to (help|adjust|change it))\b/i;

export function endsWithQuestion(message: string | undefined): boolean {
  if (!message) return false;
  // Ignore trailing code fences, markdown emphasis and whitespace.
  const text = message
    .replace(/```[\s\S]*?```\s*$/g, '')
    .replace(/[*_`)\]\s]+$/g, '')
    .trim();
  if (!text) return false;
  if (text.endsWith('?')) return true;
  // A question followed only by a sign-off that invites a reply ("Which one? Let me know.") still counts.
  const lastLine = text.split('\n').filter((l) => l.trim()).at(-1) ?? '';
  const sentences = lastLine.split(/(?<=[.!?])\s+/);
  const last = sentences.at(-1) ?? '';
  const prev = sentences.at(-2) ?? '';
  return prev.trim().endsWith('?') && SIGN_OFF.test(last.trim());
}
