import { Download, Link2, Copy } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Markdown } from '../chat/Markdown.js';
import { useLoad } from '../hooks.js';
import { ApiError } from '../lib/api.js';
import { lanBaseUrl } from '../lib/format.js';
import type { ServerInfo } from '../lib/types.js';
import { CopyField } from '../pages/docs/CopyField.js';
import { copyWithToast } from '../pages/docs/copy.js';
import { DocsLayout } from '../pages/docs/DocsLayout.js';
import type { TocItem } from '../pages/docs/Toc.js';
import { Button, Card, CardBody, Skeleton, Toolbar, useToast } from '../ui/index.js';

const GUIDE_PATH = '/guide.md';

async function loadGuide(signal: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(GUIDE_PATH, { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'Cannot reach LocalMind. Check that it is running.');
  }
  if (!response.ok) throw new ApiError(response.status, `Cannot load the guide (HTTP ${response.status}).`);
  return response.text();
}

/** Gives every heading of the rendered guide an id and returns them for the table of contents. */
function useHeadingToc(root: React.RefObject<HTMLDivElement | null>, source: string | null): TocItem[] {
  const [items, setItems] = useState<TocItem[]>([]);
  useEffect(() => {
    const headings = Array.from(root.current?.querySelectorAll<HTMLHeadingElement>('h2, h3') ?? []);
    headings.forEach((heading, index) => {
      heading.id = `guide-${index}`;
      heading.classList.add('scroll-mt-6');
    });
    setItems(headings.map((heading, index) => ({ id: `guide-${index}`, label: heading.textContent ?? '', level: heading.tagName === 'H3' ? 3 : 2 })));
  }, [root, source]);
  return items;
}

export function GuideTab({ info }: { info: ServerInfo | null }) {
  const load = useCallback(loadGuide, []);
  const { data, error, loading } = useLoad(load);
  const { toast } = useToast();
  const article = useRef<HTMLDivElement>(null);
  const toc = useHeadingToc(article, data);
  const url = `${lanBaseUrl(info)}${GUIDE_PATH}`;

  const download = (): void => {
    if (!data) return;
    const link = document.createElement('a');
    const href = URL.createObjectURL(new Blob([data], { type: 'text/markdown' }));
    link.href = href;
    link.download = 'localmind-guide.md';
    link.click();
    URL.revokeObjectURL(href);
  };

  return (
    <DocsLayout toc={toc}>
      <Card>
        <CardBody className="flex flex-col gap-4">
          <CopyField label="Guide link for AI" value={url} />
          <p className="text-[13px] text-muted">Give this link to an AI on another device. It is public and holds no API key.</p>
          <Toolbar>
            <Button variant="primary" onClick={() => void copyWithToast(url, 'Link', toast)}><Link2 size={15} aria-hidden="true" />Copy link for AI</Button>
            <Button disabled={!data} onClick={() => void copyWithToast(data ?? '', 'Guide', toast)}><Copy size={15} aria-hidden="true" />Copy all</Button>
            <Button disabled={!data} onClick={download}><Download size={15} aria-hidden="true" />Download .md</Button>
          </Toolbar>
        </CardBody>
      </Card>
      {error && <p role="alert" className="rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      {loading && !data && (
        <div className="flex flex-col gap-3" aria-busy="true"><Skeleton className="h-8 w-1/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-4/6" /></div>
      )}
      {data && <div ref={article}><Markdown source={data} /></div>}
    </DocsLayout>
  );
}
