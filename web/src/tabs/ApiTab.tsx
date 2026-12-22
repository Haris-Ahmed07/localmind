import { KeyRound } from 'lucide-react';
import { CodeBlock, Badge, Card, CardBody, CardHeader, CardHeading, Section, Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/index.js';
import { CopyField } from '../pages/docs/CopyField.js';
import { DocsLayout } from '../pages/docs/DocsLayout.js';
import { EndpointCard } from '../pages/docs/EndpointCard.js';
import { buildExamples, OPTIONS } from '../pages/docs/endpoints.js';
import type { TocItem } from '../pages/docs/Toc.js';
import { lanBaseUrl } from '../lib/format.js';
import type { ServerInfo } from '../lib/types.js';

const TOC: TocItem[] = [
  { id: 'api-connect', label: 'Connect' },
  { id: 'api-endpoints', label: 'Endpoints' },
  { id: 'api-examples', label: 'Examples' },
  { id: 'api-options', label: 'Main options' },
];

export function ApiTab({ info }: { info: ServerInfo | null }) {
  const base = lanBaseUrl(info);
  const examples = buildExamples(base, info?.authEnabled ?? false);
  return (
    <DocsLayout toc={TOC}>
      <div id="api-connect" className="scroll-mt-6">
<Section title="Connect" description="Two base URLs. Pick the one your client speaks.">
        <Card>
          <CardBody className="flex flex-col gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <CopyField label="Native base URL" value={`${base}/api`} />
              <CopyField label="OpenAI-style base URL" value={`${base}/v1`} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <KeyRound size={14} aria-hidden="true" />
              Auth
              {info === null ? <Badge>unknown</Badge> : <Badge tone={info.authEnabled ? 'warning' : 'neutral'}>{info.authEnabled ? 'on' : 'off'}</Badge>}
              {info?.authEnabled && <span>Send <code>Authorization: Bearer KEY</code> or <code>x-api-key: KEY</code>.</span>}
            </div>
            {info && info.lanAddresses.length > 1 && <p className="text-[13px] text-subtle">Other addresses: {info.lanAddresses.slice(1).join(', ')}</p>}
          </CardBody>
        </Card>
      </Section>
</div>

      <div id="api-endpoints" className="scroll-mt-6">
<Section title="Endpoints" description="The routes most clients need.">
        <div className="grid gap-3 md:grid-cols-2">
          <EndpointCard method="POST" path="/api/generate" title="Generate">One prompt in, one reply out. Streams NDJSON by default.</EndpointCard>
          <EndpointCard method="POST" path="/api/chat" title="Chat">Messages in, reply out. Accepts <code>options</code>, <code>think</code> and <code>format</code>.</EndpointCard>
          <EndpointCard method="POST" path="/v1/chat/completions" title="OpenAI chat">Works with the OpenAI SDKs. Set the base URL to <code>/v1</code>.</EndpointCard>
          <EndpointCard method="POST" path="/agent/api/chat" title="Agent chat">Tools and a session. The server keeps the history and summarizes old turns. OpenAI format: <code>/agent/v1/chat/completions</code>.</EndpointCard>
          <EndpointCard method="POST" path="/agent/sessions" title="Create a session">Returns a <code>session_id</code> for the agent endpoint.</EndpointCard>
          <EndpointCard method="GET" path="/admin/queue" title="Queue">Running and waiting requests. Cache replies carry <code>x-cache: HIT|MISS</code>.</EndpointCard>
        </div>
      </Section>
</div>

      <div id="api-examples" className="scroll-mt-6">
<Section title="Examples" description="Copy, paste and change the model name.">
        <Tabs defaultValue="generate">
          <TabsList aria-label="Example">
            <TabsTrigger value="generate">curl generate</TabsTrigger>
            <TabsTrigger value="chat">curl chat</TabsTrigger>
            <TabsTrigger value="python">Python</TabsTrigger>
            <TabsTrigger value="agent">Agent</TabsTrigger>
          </TabsList>
          <TabsContent value="generate"><CodeBlock code={examples.generate} language="bash" /></TabsContent>
          <TabsContent value="chat"><CodeBlock code={examples.chat} language="bash" /></TabsContent>
          <TabsContent value="python"><CodeBlock code={examples.python} language="python" /></TabsContent>
          <TabsContent value="agent"><CodeBlock code={examples.agent} language="bash" /></TabsContent>
        </Tabs>
      </Section>
</div>

      <div id="api-options" className="scroll-mt-6">
<Section title="Main options" description="Fields of the request body and headers.">
        <Card>
          <CardHeader><CardHeading title="Options" description="A model without thinking ignores think (header X-Think-Notice)." /></CardHeader>
          <CardBody>
            <dl className="m-0 divide-y divide-line">
              {OPTIONS.map((option) => (
                <div key={option.name} className="grid gap-1 py-3 first:pt-0 last:pb-0 sm:grid-cols-[12rem_1fr] sm:gap-4">
                  <dt><code className="break-all text-[13px] text-fg">{option.name}</code></dt>
                  <dd className="m-0 text-[13px] leading-5 text-muted">{option.text}</dd>
                </div>
              ))}
            </dl>
          </CardBody>
        </Card>
      </Section>
</div>
    </DocsLayout>
  );
}
