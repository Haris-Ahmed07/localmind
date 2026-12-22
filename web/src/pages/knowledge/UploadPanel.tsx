import { AlertCircle, CheckCircle2, FileText, LoaderCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorText } from '../../lib/format.js';
import { checkUpload } from '../../lib/harnessApi.js';
import { FileDrop, Progress, cn } from '../../ui/index.js';
import { uploadLabel, withProgress, type UploadItem } from './logic.js';

/** The server reads PDF, DOCX and HTML besides plain text. The list matches the Chat upload. */
const ACCEPT = '.txt,.md,.markdown,.csv,.tsv,.pdf,.docx,.html,.htm,.json,.yaml,.yml,.toml,.ini,.xml,.css,.log,.sql,.sh,.js,.mjs,.ts,.tsx,.jsx,.py,.java,.c,.h,.cpp,.cs,.go,.rs,.rb,.php,.kt,.swift';

interface Props {
  /** The drop zone title. */
  title: string;
  /** Sends one file. The panel shows the progress that it reports. */
  send: (file: File, onProgress: (fraction: number) => void) => Promise<{ embedded: boolean }>;
  onUploaded: () => void;
}

export function UploadPanel({ title, send, onUploaded }: Props) {
  const [items, setItems] = useState<UploadItem[]>([]);
  const nextId = useRef(1);

  const patch = (id: number, change: (item: UploadItem) => UploadItem): void =>
    setItems((old) => old.map((item) => (item.id === id ? change(item) : item)));

  const upload = async (files: File[]): Promise<void> => {
    const queued = files.map((file) => ({ file, id: nextId.current++ }));
    setItems((old) => [...old, ...queued.map(({ file, id }): UploadItem => ({ id, name: file.name, state: 'waiting', fraction: 0, message: '', embedded: true }))]);
    // One file at a time: the server embeds each file before it answers.
    for (const { file, id } of queued) {
      const check = checkUpload(file.name, file.size);
      if (!check.ok) {
        patch(id, (item) => ({ ...item, state: 'error', message: check.reason ?? 'Not accepted' }));
        continue;
      }
      patch(id, (item) => withProgress(item, 0));
      try {
        const doc = await send(file, (fraction) => patch(id, (item) => withProgress(item, fraction)));
        patch(id, (item) => ({ ...item, state: 'done', fraction: 1, embedded: doc.embedded }));
      } catch (reason) {
        patch(id, (item) => ({ ...item, state: 'error', message: errorText(reason) }));
      }
      onUploaded();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <FileDrop
        multiple
        accept={ACCEPT}
        onFiles={(files) => void upload(files)}
        title={title}
        hint="PDF, DOCX, HTML, JSON, text and code. Up to 20 MB each."
      />
      {items.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploads" aria-live="polite">
          {items.map((item) => {
            const working = item.state === 'uploading' || item.state === 'embedding';
            return (
              <li key={item.id} className="flex flex-col gap-2 rounded-md bg-surface-2 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--border)]">
                <div className="flex items-center gap-2.5">
                  {item.state === 'done' ? <CheckCircle2 size={16} className={item.embedded ? 'text-ok' : 'text-warn'} aria-hidden="true" />
                    : item.state === 'error' ? <AlertCircle size={16} className="text-danger" aria-hidden="true" />
                    : working ? <LoaderCircle size={16} className="animate-spin text-accent" aria-hidden="true" />
                    : <FileText size={16} className="text-subtle" aria-hidden="true" />}
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{item.name}</span>
                </div>
                <p className={cn('text-[12px] leading-snug', item.state === 'error' ? 'text-danger' : item.state === 'done' && !item.embedded ? 'text-warn' : 'text-muted')}>
                  {uploadLabel(item)}
                </p>
                {working && <Progress aria-label={`Upload of ${item.name}`} value={item.state === 'embedding' ? undefined : item.fraction * 100} />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
