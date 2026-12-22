export interface Chunk {
  /** Index of the source page. */
  source: number;
  text: string;
}

const K1 = 1.5;
const B = 0.75;
const STOPWORDS = new Set('a an and are as at be by for from how in is it of on or that the this to was what when where which who why with do does did can i you about'.split(' '));

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !STOPWORDS.has(word));
}

/** Splits markdown into passages of about `size` characters at paragraph borders. */
export function chunkText(text: string, size = 900): string[] {
  const chunks: string[] = [];
  let current = '';
  for (const paragraph of text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p !== '')) {
    if (current !== '' && current.length + paragraph.length > size) {
      chunks.push(current);
      current = '';
    }
    current = current === '' ? paragraph : `${current}\n\n${paragraph}`;
    while (current.length > size * 2) {
      chunks.push(current.slice(0, size));
      current = current.slice(size);
    }
  }
  if (current !== '') chunks.push(current);
  return chunks;
}

/** BM25 score of each document for the query. Same order as the input. */
export function bm25Scores(query: string, documents: string[]): number[] {
  const docs = documents.map(tokenize);
  const terms = [...new Set(tokenize(query))];
  const averageLength = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(docs.length, 1) || 1;
  const frequency = new Map<string, number>();
  for (const term of terms) frequency.set(term, docs.filter((d) => d.includes(term)).length);
  return docs.map((words) => {
    const counts = new Map<string, number>();
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
    return terms.reduce((score, term) => {
      const tf = counts.get(term) ?? 0;
      if (tf === 0) return score;
      const df = frequency.get(term) ?? 0;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      return score + (idf * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * words.length) / averageLength));
    }, 0);
  });
}
