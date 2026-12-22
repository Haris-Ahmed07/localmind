import { Rocket } from 'lucide-react';
import type { TurboCheck } from '../../lib/turboApi.js';
import { Badge, Card, EmptyState, KeyValue } from '../../ui/index.js';

export function TurboBinaryCard({ info }: { info: TurboCheck }) {
  if (!info.configured) {
    return (
      <Card>
        <EmptyState
          icon={Rocket}
          title="Turbo is off"
          text={<>Run <code className="font-mono text-xs text-fg">setup-turbo.bat</code> or set <code className="font-mono text-xs text-fg">LLAMACPP_SERVER_PATH</code> in <code className="font-mono text-xs text-fg">.env</code>, then restart the server.</>}
        />
      </Card>
    );
  }
  return (
    <Card className="p-4 md:p-5">
      <KeyValue
        items={[
          { label: 'Binary', value: <span className="inline-flex flex-wrap items-center gap-2"><code className="break-all font-mono text-xs">{info.path}</code>{info.exists ? <Badge tone="success" dot>Found</Badge> : <Badge tone="danger" dot>Missing</Badge>}</span> },
          ...(info.version ? [{ label: 'Version', value: info.version, mono: true }] : []),
          { label: 'Ollama models folder', value: <span className="inline-flex flex-wrap items-center gap-2"><code className="break-all font-mono text-xs">{info.modelsDir}</code>{!info.modelsDirExists && <Badge tone="danger">Missing, set OLLAMA_MODELS</Badge>}</span> },
          { label: 'Server', value: `Port ${info.port}, localhost only. Idle stop after ${info.idleMinutes} min.` },
        ]}
      />
    </Card>
  );
}
