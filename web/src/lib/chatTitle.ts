const MAX_TITLE_WORDS = 8;
const TITLE_LENGTH = 60;

/** Returns a clean title, or null when the model sent a sentence instead (small models often think aloud). */
export function cleanTitle(raw: string): string | null {
  const title = raw.trim().replace(/^["'\s]+|["'.\s]+$/g, '');
  if (title === '' || title.includes('\n') || title.split(/\s+/).length > MAX_TITLE_WORDS) return null;
  return title.slice(0, TITLE_LENGTH);
}
