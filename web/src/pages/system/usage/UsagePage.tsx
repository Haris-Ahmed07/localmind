import { ChartColumn, RefreshCw } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useLoad } from '../../../hooks.js';
import { formatNumber } from '../../../lib/format.js';
import {
  formatTokens, loadDevices, loadModelsDisk, loadUsage, RANGE_OPTIONS, rangeFor, stackByModel,
  type DevicesResponse, type ModelDiskRow, type RangeDays, type UsageReport,
} from '../../../lib/usageApi.js';
import { Button, Card, CardBody, CardHeader, CardHeading, EmptyState, Section, Segmented, Skeleton, Stat, Toolbar, ToolbarSpacer } from '../../../ui/index.js';
import { DeviceNames } from './DeviceNames.js';
import { ModelsByLastUse } from './ModelsByLastUse.js';
import { BarList, Legend, StackedDayChart } from './UsageCharts.js';

interface UsageData {
  days: UsageReport;
  models: UsageReport;
  devices: UsageReport;
  disk: ModelDiskRow[];
  names: DevicesResponse;
}

const RANGE_CHOICES = RANGE_OPTIONS.map((days) => ({ value: String(days), label: `${days} days` }));

function LoadingState() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28 rounded-lg" />)}</div>
      <Skeleton className="h-72 rounded-lg" />
    </div>
  );
}

export function UsagePage() {
  const [days, setDays] = useState<RangeDays>(30);
  const range = rangeFor(days);
  const loadAll = useCallback(async (signal: AbortSignal): Promise<UsageData> => {
    const [dayReport, modelReport, deviceReport, disk, names] = await Promise.all([
      loadUsage('day', range.from, range.to, signal), loadUsage('model', range.from, range.to, signal), loadUsage('device', range.from, range.to, signal),
      loadModelsDisk(signal).then((result) => result.models, () => []), loadDevices(signal),
    ]);
    return { days: dayReport, models: modelReport, devices: deviceReport, disk, names };
  }, [range.from, range.to]);
  const { data, error, loading, reload } = useLoad(loadAll);

  const stacked = data ? stackByModel(data.days.rows, range.from, range.to) : null;
  const totals = data?.days.totals;
  const speedModels = (data?.models.rows ?? []).filter((row) => row.avgTokensPerSecond !== null);

  return (
    <div className="ux flex flex-col gap-8">
      <Toolbar>
        <Segmented aria-label="Range" value={String(days)} onValueChange={(v) => setDays(Number(v) as RangeDays)} options={RANGE_CHOICES} />
        <ToolbarSpacer />
        <Button variant="secondary" onClick={reload} disabled={loading}><RefreshCw size={15} aria-hidden="true" className={loading ? 'animate-spin' : undefined} />Refresh</Button>
      </Toolbar>

      {error && <p role="alert" className="-mt-4 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{error}</p>}
      {loading && !data && <LoadingState />}

      {data && totals && stacked && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Total tokens" value={formatTokens(totals.totalTokens)} />
            <Stat label="Requests" value={totals.requests} />
            <Stat label="Average speed" value={formatNumber(totals.avgTokensPerSecond)} unit="tok/s" />
            <Stat label="Busiest model" value={<span className="block truncate text-lg md:text-xl md:leading-9" title={totals.busiestModel ?? undefined}>{totals.busiestModel ?? '-'}</span>} />
          </div>

          {totals.requests === 0 ? (
            <Card><EmptyState icon={ChartColumn} title="No requests in this range" text="Statistics start when the first request arrives." /></Card>
          ) : (
            <>
              <Card>
                <CardHeader><CardHeading title="Tokens per day" description="Stacked by model." /></CardHeader>
                <CardBody className="flex flex-col gap-4"><Legend names={stacked.series} /><StackedDayChart data={stacked} /></CardBody>
              </Card>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader><CardHeading title="Requests per device" /></CardHeader>
                  <CardBody><BarList title="Requests per device" items={data.devices.rows.map((row) => ({ label: data.names.names[row.key] ?? row.key, value: row.requests, text: String(row.requests) }))} /></CardBody>
                </Card>
                <Card>
                  <CardHeader><CardHeading title="Average speed per model" description="Tokens per second." /></CardHeader>
                  <CardBody><BarList title="Average tokens per second per model" items={speedModels.map((row) => ({ label: row.key, value: row.avgTokensPerSecond ?? 0, text: formatNumber(row.avgTokensPerSecond) }))} /></CardBody>
                </Card>
              </div>
            </>
          )}

          <DeviceNames devices={data.names.seen} names={data.names.names} onSaved={reload} />
          <Section title="Models by last use" description="Never used first. These are the ones to delete."><ModelsByLastUse models={data.disk} onChanged={reload} /></Section>
        </>
      )}
    </div>
  );
}
