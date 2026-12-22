import type { TurboProfile, TurboStatus } from '../../lib/turboApi.js';
import type { TurboPhase } from '../../lib/turboTuner.js';

export interface TunerStep {
  phase: TurboPhase;
  label: string;
  hint: string;
  status: 'pending' | 'active' | 'done';
}

const STEPS: ReadonlyArray<Pick<TunerStep, 'phase' | 'label' | 'hint'>> = [
  { phase: 'search', label: 'Find n-cpu-moe', hint: 'Smallest value that loads' },
  { phase: 'margin', label: 'Add margin', hint: 'Try +2 and +4' },
  { phase: 'threads', label: 'Tune threads', hint: 'Try 6 and 5' },
];

/** Where the tuner is. `active` is the phase of the run that is going now, or null when idle. */
export function tunerSteps(active: TurboPhase | null, ranPhases: readonly TurboPhase[]): TunerStep[] {
  const order = STEPS.map((step) => step.phase);
  const activeIndex = active === null ? Infinity : order.indexOf(active);
  return STEPS.map((step, index) => {
    if (step.phase === active) return { ...step, status: 'active' };
    const ran = ranPhases.includes(step.phase);
    return { ...step, status: ran && index < activeIndex ? 'done' : 'pending' };
  });
}

/** Short facts about a profile, one per badge. */
export function profileChips(profile: TurboProfile): string[] {
  const moe = profile.cpuMoe ? 'All experts in RAM' : profile.nCpuMoe !== undefined ? `n-cpu-moe ${profile.nCpuMoe}` : 'No MoE offload';
  return [
    `ngl ${profile.nGpuLayers}`,
    `ctx ${profile.ctxSize}`,
    moe,
    `threads ${profile.threads ?? 'auto'}`,
    ...(profile.flashAttn ? ['Flash attention'] : []),
  ];
}

export type StateTone = 'success' | 'warning' | 'danger' | 'neutral';

export function stateTone(state: TurboStatus['state'] | undefined): StateTone {
  if (state === 'ready') return 'success';
  if (state === 'starting' || state === 'stopping') return 'warning';
  if (state === 'crashed') return 'danger';
  return 'neutral';
}

/** True while the alias holds the GPU or is about to. */
export function isActiveAlias(status: Pick<TurboStatus, 'alias' | 'state'> | null, alias: string): boolean {
  return status?.alias === alias && (status.state === 'ready' || status.state === 'starting');
}
