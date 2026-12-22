const OPEN = '<think>';
const CLOSE = '</think>';

export interface Split {
  content: string;
  thinking: string;
}

/** Length of the longest suffix of `text` that is a proper prefix of `tag`. */
function partialTagLength(text: string, tag: string): number {
  for (let length = Math.min(tag.length - 1, text.length); length > 0; length--) {
    if (tag.startsWith(text.slice(text.length - length))) return length;
  }
  return 0;
}

/**
 * Moves <think>...</think> segments out of streamed content. A tag may be split across chunks,
 * so a possible tag start is held back until the next chunk. Text after an unclosed <think> stays thinking.
 */
export class ThinkTagSplitter {
  private inside = false;
  private held = '';

  push(chunk: string): Split {
    let rest = this.held + chunk;
    this.held = '';
    const out: Split = { content: '', thinking: '' };
    while (rest !== '') {
      const tag = this.inside ? CLOSE : OPEN;
      const at = rest.toLowerCase().indexOf(tag);
      if (at !== -1) {
        this.append(out, rest.slice(0, at));
        rest = rest.slice(at + tag.length);
        this.inside = !this.inside;
        continue;
      }
      const keep = partialTagLength(rest.toLowerCase(), tag);
      this.append(out, rest.slice(0, rest.length - keep));
      this.held = rest.slice(rest.length - keep);
      break;
    }
    return out;
  }

  /** Releases held text at the end of the stream. */
  flush(): Split {
    const out: Split = { content: '', thinking: '' };
    this.append(out, this.held);
    this.held = '';
    return out;
  }

  private append(out: Split, text: string): void {
    if (this.inside) out.thinking += text;
    else out.content += text;
  }
}
