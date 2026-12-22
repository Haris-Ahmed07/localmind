/** Whisper writes tags such as [BLANK_AUDIO] or (music) for sound that is not speech, and some stock phrases for silence. */
const STOCK_PHRASES = new Set(['thank you', 'thanks for watching', 'you', 'bye']);

/** True when a transcript has no real speech, so voice mode does not send it. */
export function isNoiseTranscript(text: string): boolean {
  const plain = text.trim();
  if (plain === '') return true;
  const withoutTags = plain.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, '').trim();
  if (withoutTags === '' || /^[\p{P}\p{S}\s]*$/u.test(withoutTags)) return true;
  return STOCK_PHRASES.has(withoutTags.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim());
}
