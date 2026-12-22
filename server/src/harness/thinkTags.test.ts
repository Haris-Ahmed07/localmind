import { describe, expect, it } from 'vitest';
import { ThinkTagSplitter } from './thinkTags.js';

function run(chunks: string[]): { content: string; thinking: string } {
  const splitter = new ThinkTagSplitter();
  const total = { content: '', thinking: '' };
  for (const chunk of [...chunks.map((c) => splitter.push(c)), splitter.flush()]) {
    total.content += chunk.content;
    total.thinking += chunk.thinking;
  }
  return total;
}

describe('ThinkTagSplitter', () => {
  it('moves a whole think block out of content', () => {
    expect(run(['<think>plan it</think>The answer.'])).toEqual({ content: 'The answer.', thinking: 'plan it' });
  });

  it('handles an opening tag split across chunks', () => {
    expect(run(['Hi <th', 'ink>deep', ' thought</think> done'])).toEqual({ content: 'Hi  done', thinking: 'deep thought' });
  });

  it('handles a closing tag split across chunks, even one char at a time', () => {
    const text = '<think>abc</think>xyz';
    expect(run([...text])).toEqual({ content: 'xyz', thinking: 'abc' });
  });

  it('keeps an unclosed think at the start as thinking', () => {
    expect(run(['<think>still reasoning', ' and more'])).toEqual({ content: '', thinking: 'still reasoning and more' });
  });

  it('does not swallow a lone "<" or a near miss', () => {
    expect(run(['a < b and <thin'])).toEqual({ content: 'a < b and <thin', thinking: '' });
    expect(run(['x <', 'b>'])).toEqual({ content: 'x <b>', thinking: '' });
  });

  it('handles several blocks and upper case tags', () => {
    expect(run(['<THINK>a</THINK>b<think>c</think>d'])).toEqual({ content: 'bd', thinking: 'ac' });
  });

  it('passes plain text through', () => {
    expect(run(['hello ', 'world'])).toEqual({ content: 'hello world', thinking: '' });
  });
});
