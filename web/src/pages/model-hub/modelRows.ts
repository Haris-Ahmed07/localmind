import { gpuShare, moeLabel, parseModelInsight, type GpuShare, type ModelInsight } from '../../lib/insight.js';
import type { PsModel, ShowResponse, TagModel } from '../../lib/types.js';

export interface Capabilities {
  thinking: boolean;
  vision: boolean;
  tools: boolean;
  embedding: boolean;
}

export interface ModelRow {
  name: string;
  size: number;
  params: string | null;
  quant: string | null;
  family: string | null;
  modified: string;
  loaded: PsModel | null;
  share: GpuShare | null;
  insight: ModelInsight;
  moe: string | null;
  /** Null until /api/show answered (or when it failed). */
  caps: Capabilities | null;
}

// The server adds these models to /api/tags. Ollama does not own them.
const VIRTUAL_FAMILIES = new Set(['router', 'turbo']);
const ROUTER_NAME = 'router/auto';
const TURBO_PREFIX = 'turbo/';

export function isVirtualModel(tag: Pick<TagModel, 'name' | 'details'>): boolean {
  const family = tag.details?.family;
  return (family !== undefined && VIRTUAL_FAMILIES.has(family)) || tag.name === ROUTER_NAME || tag.name.startsWith(TURBO_PREFIX);
}

export interface VirtualInfo {
  kind: string;
  description: string;
}

export function virtualInfo(name: string): VirtualInfo {
  if (name === ROUTER_NAME) {
    return { kind: 'Router', description: 'Picks a real model for each request from the fast, smart, coder and vision tiers. Set the tiers in Harness.' };
  }
  return { kind: 'Turbo profile', description: 'Runs an Ollama GGUF file with llama.cpp. Edit the profile in Turbo.' };
}

const BLANK_CAPS: Capabilities = { thinking: false, vision: false, tools: false, embedding: false };

export function describeCapabilities(show: Pick<ShowResponse, 'capabilities'>): Capabilities {
  const list = show.capabilities ?? [];
  return { ...BLANK_CAPS, thinking: list.includes('thinking'), vision: list.includes('vision'), tools: list.includes('tools'), embedding: list.includes('embedding') };
}

const nonEmpty = (value: string | undefined): string | null => (value && value.trim() !== '' ? value : null);

function buildRow(tag: TagModel, loaded: PsModel | undefined, show: ShowResponse | undefined): ModelRow {
  const insight = parseModelInsight(show?.model_info);
  return {
    name: tag.name,
    size: tag.size,
    params: nonEmpty(tag.details?.parameter_size),
    quant: nonEmpty(tag.details?.quantization_level),
    family: nonEmpty(tag.details?.family),
    modified: tag.modified_at,
    loaded: loaded ?? null,
    share: loaded ? gpuShare(loaded.size, loaded.size_vram) : null,
    insight,
    moe: moeLabel(insight),
    caps: show ? describeCapabilities(show) : null,
  };
}

export interface SplitModels {
  real: ModelRow[];
  virtual: ModelRow[];
}

/** Real models first, sorted by name. Virtual models (router, turbo) get their own list. */
export function splitModels(tags: readonly TagModel[], loaded: readonly PsModel[], shows: Readonly<Record<string, ShowResponse>>): SplitModels {
  const byName = new Map(loaded.map((model) => [model.name, model]));
  const rows = tags.map((tag) => ({ virtual: isVirtualModel(tag), row: buildRow(tag, byName.get(tag.name), shows[tag.name]) }));
  const byNameAsc = (a: ModelRow, b: ModelRow): number => a.name.localeCompare(b.name);
  return {
    real: rows.filter((item) => !item.virtual).map((item) => item.row).sort(byNameAsc),
    virtual: rows.filter((item) => item.virtual).map((item) => item.row).sort(byNameAsc),
  };
}
