import type { ReactNode } from 'react';
import { Badge, Card, CardBody, type Tone } from '../../ui/index.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

const METHOD_TONE: Record<HttpMethod, Tone> = { GET: 'success', POST: 'accent', PUT: 'warning', DELETE: 'danger' };

interface Props {
  method: HttpMethod;
  path: string;
  title: string;
  children: ReactNode;
}

export function EndpointCard({ method, path, title, children }: Props) {
  return (
    <Card>
      <CardBody className="flex flex-col gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Badge tone={METHOD_TONE[method]} className="font-mono">{method}</Badge>
          <code className="min-w-0 break-all text-[13px] font-medium text-fg">{path}</code>
        </div>
        <h3 className="text-[15px] font-semibold text-fg">{title}</h3>
        <div className="text-[13px] leading-5 text-muted">{children}</div>
      </CardBody>
    </Card>
  );
}
