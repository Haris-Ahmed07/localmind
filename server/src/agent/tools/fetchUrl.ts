import type { BrowserPort } from '../web/browser.js';
import { readPage } from '../web/readPage.js';
import { stringArg, type Tool } from './types.js';

export function createFetchUrlTool(browser: BrowserPort): Tool {
  return {
    name: 'fetch_url',
    description: 'Download a public web page (http or https) and return its main content as markdown. Pages that need JavaScript are drawn in a browser. Private and local addresses are blocked.',
    parameters: { type: 'object', properties: { url: { type: 'string', description: 'Full URL starting with http:// or https://' } }, required: ['url'] },
    // The browser may need up to 15 s on top of the HTTP try.
    timeoutMs: 40_000,
    run: async (args, { signal }) => {
      const page = await readPage(stringArg(args, 'url'), signal, browser);
      return `${page.title === '' ? '' : `# ${page.title}\n`}${page.url}\n\n${page.markdown}`;
    },
  };
}
