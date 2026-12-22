const STORAGE_KEY = 'aiServer.testResults';

export interface SpeedResult {
  ttftMs: number | null;
  genTps: number | null;
  promptTps: number | null;
  loadMs: number | null;
}

export interface IqItem {
  question: string;
  expected: string;
  given: string | null;
  passed: boolean;
}

export interface CodeItem {
  name: string;
  passed: number;
  total: number;
  details: string[];
}

export interface ModelRecord {
  model: string;
  date: string;
  speed?: SpeedResult;
  iq?: { score: number; items: IqItem[] };
  code?: { score: number; items: CodeItem[] };
}

export function loadRecords(): ModelRecord[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as ModelRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveRecords(records: ModelRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/** A new run replaces only the parts it measured. */
export function mergeRecord(records: ModelRecord[], update: ModelRecord): ModelRecord[] {
  const old = records.find((record) => record.model === update.model);
  const merged: ModelRecord = { ...old, ...update };
  return [...records.filter((record) => record.model !== update.model), merged];
}
