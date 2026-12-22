import { describe, expect, it } from 'vitest';
import { splitLong, takeSentences, toSpeakable } from './sentences.js';

describe('toSpeakable', () => {
  it('removes Markdown marks and code', () => {
    expect(toSpeakable('# Title\n\n**Bold** and `code` with [a link](http://x.y).\n\n```js\nconst a = 1;\n```\n- item one')).toBe('Title Bold and code with a link. item one');
  });
});

describe('takeSentences', () => {
  it('waits for a full sentence while streaming', () => {
    expect(takeSentences('This is the first sentence. And the sec', false)).toEqual({ sentences: ['This is the first sentence.'], used: 28 });
  });

  it('takes the rest when the stream ends', () => {
    const first = takeSentences('This is the first sentence. And the second one', false);
    const rest = takeSentences('This is the first sentence. And the second one'.slice(first.used), true);
    expect(rest.sentences).toEqual(['And the second one']);
  });

  it('streams in small steps without losing or repeating text', () => {
    const full = 'Hello there, my friend. How are you doing today? I am fine!\nThanks for asking me.';
    const spoken: string[] = [];
    let used = 0;
    for (let end = 1; end <= full.length; end++) {
      const taken = takeSentences(full.slice(used, end), end === full.length);
      spoken.push(...taken.sentences);
      used += taken.used;
    }
    expect(spoken.join(' ')).toBe('Hello there, my friend. How are you doing today? I am fine! Thanks for asking me.');
  });

  it('does not split on decimals, initials, abbreviations or list numbers', () => {
    const { sentences } = takeSentences('The value is 3.5 percent, said Dr. Smith about the e.g. test. Next sentence here.', true);
    expect(sentences).toEqual(['The value is 3.5 percent, said Dr. Smith about the e.g. test.', 'Next sentence here.']);
  });

  it('holds a short sentence back and joins it with the next one', () => {
    expect(takeSentences('Sure. Here is the longer answer for you. ', false).sentences).toEqual(['Sure. Here is the longer answer for you.']);
    expect(takeSentences('Sure. ', false)).toEqual({ sentences: [], used: 0 });
  });

  it('splits on Urdu and Arabic marks', () => {
    const first = 'آپ کیسے ہیں آج بتائیں مجھے جلدی؟';
    const second = 'میں ٹھیک ہوں شکریہ بہت بہت شکریہ۔';
    const { sentences } = takeSentences(`${first} ${second} `, false);
    expect(sentences).toHaveLength(2);
  });

  it('skips a code block, and waits while it is open', () => {
    const open = 'Here is the code for you today:\n```js\nconst a = 1;';
    expect(takeSentences(open, false)).toEqual({ sentences: ['Here is the code for you today:'], used: 32 });
    expect(takeSentences(open, true).sentences).toEqual(['Here is the code for you today:']);
    const closed = takeSentences('Here is the code for you today:\n```js\nconst a = 1;\n```\nThat is all of it, friend.', true);
    expect(closed.sentences).toEqual(['Here is the code for you today:', 'That is all of it, friend.']);
  });

  it('returns nothing for empty or mark-only text', () => {
    expect(takeSentences('', true)).toEqual({ sentences: [], used: 0 });
    expect(takeSentences('***\n', true).sentences).toEqual([]);
  });
});

describe('splitLong', () => {
  it('cuts at a comma before the limit', () => {
    const text = `${'a'.repeat(30)}, ${'b'.repeat(30)}, ${'c'.repeat(30)}`;
    expect(splitLong(text, 70)).toEqual([`${'a'.repeat(30)}, ${'b'.repeat(30)},`, 'c'.repeat(30)]);
  });

  it('cuts a text without spaces at the limit', () => {
    expect(splitLong('x'.repeat(25), 10).map((p) => p.length)).toEqual([10, 10, 5]);
  });
});
