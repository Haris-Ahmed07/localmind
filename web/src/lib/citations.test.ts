import { describe, expect, it } from 'vitest';
import type { SourceRef } from './chatApi.js';
import { groupSources, knownNumbers, linkCitations, parseSources } from './citations.js';

const ref = (n: number, docId: string, score = 0.5): SourceRef => ({ n, collection: 'docs', docId, name: `${docId}.pdf`, chunk: n, score });

describe('linkCitations', () => {
  const known = new Set([1, 2]);

  it('links a known citation', () => {
    expect(linkCitations('<p>Yes [1].</p>', known)).toContain('data-cite="1"');
  });

  it('links each number in a list', () => {
    const html = linkCitations('<p>Both [1, 2]</p>', known);
    expect(html).toContain('data-cite="1"');
    expect(html).toContain('data-cite="2"');
  });

  it('keeps an unknown number as text', () => {
    expect(linkCitations('<p>Item [7]</p>', known)).toBe('<p>Item [7]</p>');
  });

  it('does not touch code, links or attributes', () => {
    const html = '<p><code>a[1]</code> <a href="x">see [1]</a></p><pre><code>b[2]</code></pre>';
    expect(linkCitations(html, known)).toBe(html);
  });

  it('does nothing without sources', () => {
    expect(linkCitations('<p>[1]</p>', new Set())).toBe('<p>[1]</p>');
  });
});

describe('groupSources', () => {
  it('groups passages of one file and keeps the best one', () => {
    const groups = groupSources([ref(1, 'a', 0.4), ref(2, 'b'), ref(3, 'a', 0.9)]);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.numbers).toEqual([1, 3]);
    expect(groups[0]?.best.n).toBe(3);
  });

  it('lists the numbers', () => {
    expect([...knownNumbers([ref(1, 'a'), ref(4, 'b')])]).toEqual([1, 4]);
  });
});

describe('parseSources', () => {
  it('keeps valid items and drops the rest', () => {
    const list = parseSources([{ n: 1, collection: 'c', docId: 'd', name: 'a.pdf', chunk: null, score: 0.7 }, { n: 'x' }, null]);
    expect(list).toEqual([{ n: 1, collection: 'c', docId: 'd', name: 'a.pdf', chunk: null, score: 0.7 }]);
  });

  it('returns an empty list for a wrong type', () => {
    expect(parseSources('nope')).toEqual([]);
  });
});
