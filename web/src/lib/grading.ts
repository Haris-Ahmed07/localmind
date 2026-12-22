/** The last "ANSWER: x" line wins, because small models often repeat the format while they think. */
export function extractAnswer(reply: string): string | null {
  const matches = [...reply.matchAll(/ANSWER:\s*(.+)/gi)];
  const last = matches.at(-1)?.[1];
  return last === undefined ? null : last.trim();
}

function normalizeAnswer(answer: string): string {
  return answer
    .toLowerCase()
    .replace(/[*`_$%]/g, '')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[.!\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCorrect(modelAnswer: string | null, expected: string): boolean {
  if (modelAnswer === null) return false;
  const given = normalizeAnswer(modelAnswer);
  const wanted = normalizeAnswer(expected);
  if (given === wanted) return true;
  const givenNumber = Number(given);
  return given !== '' && Number.isFinite(givenNumber) && givenNumber === Number(wanted);
}

/** Takes the first javascript block. If there is none, it takes the first block of any language. */
export function extractCode(reply: string): string | null {
  const blocks = [...reply.matchAll(/```([\w-]*)[^\n]*\n([\s\S]*?)```/g)];
  const javascript = blocks.find((block) => /^(js|javascript|node)$/i.test(block[1] ?? ''));
  const code = (javascript ?? blocks[0])?.[2];
  return code === undefined ? null : code.trim();
}

export function percent(passed: number, total: number): number {
  return total === 0 ? 0 : Math.round((passed / total) * 100);
}
