const MARKERS = [
  /captcha/i,
  /unusual traffic/i,
  /are you a (?:robot|human)/i,
  /verify (?:that )?you are (?:a )?human/i,
  /anomaly-modal/i,
  /cf-challenge|challenge-platform/i,
  /<title>\s*just a moment/i,
  /consent\.(?:google|youtube|bing)\./i,
  /before you continue to/i,
  /to continue, please click/i,
];

/** True for a CAPTCHA, bot check or consent wall. The engine is skipped then. */
export function isChallengePage(html: string): boolean {
  return MARKERS.some((marker) => marker.test(html));
}
