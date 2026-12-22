import { Badge } from '../../ui/index.js';
import type { Capabilities } from './modelRows.js';

interface Props {
  caps: Capabilities | null;
  moe: string | null;
}

/** Small badges for what a model can do. Nothing shows while the capabilities are unknown. */
export function CapabilityBadges({ caps, moe }: Props) {
  if (!caps && !moe) return null;
  return (
    <>
      {caps?.thinking && <Badge tone="accent">Thinking</Badge>}
      {caps?.vision && <Badge>Vision</Badge>}
      {caps?.tools && <Badge>Tools</Badge>}
      {caps?.embedding && <Badge>Embedding</Badge>}
      {moe && <Badge tone="warning" title={moe}>MoE</Badge>}
    </>
  );
}
