import { Boxes, Cpu, Download, Inbox, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTheme, type ThemePreference } from '../theme.js';
import {
  Badge, Button, Card, CardActions, CardBody, CardFooter, CardHeader, CardHeading, Checkbox, CodeBlock, ConfirmDialog, DataTable, Dialog, EmptyState,
  Field, FileDrop, Input, KeyValue, NumberInput, Progress, RadioGroup, Section, Segmented, Select, Sheet, Skeleton, Slider, Stat, StatusDot, Switch,
  Tabs, TabsContent, TabsList, TabsTrigger, Textarea, ToastProvider, Toolbar, ToolbarSpacer, Tooltip, TooltipProvider, useToast, type Column, type RowAction,
} from '../ui/index.js';

interface ModelRow {
  id: string;
  name: string;
  family: string;
  sizeGb: number;
  status: 'ready' | 'loading' | 'error';
}

const MODELS: ModelRow[] = [
  { id: '1', name: 'llama3.3:70b', family: 'Llama', sizeGb: 42.5, status: 'ready' },
  { id: '2', name: 'qwen3:32b', family: 'Qwen', sizeGb: 19.8, status: 'loading' },
  { id: '3', name: 'gemma3:12b', family: 'Gemma', sizeGb: 8.1, status: 'ready' },
  { id: '4', name: 'mistral-small', family: 'Mistral', sizeGb: 14.3, status: 'error' },
];

const STATUS_TONE = { ready: 'success', loading: 'warning', error: 'danger' } as const;

const COLUMNS: Column<ModelRow>[] = [
  { key: 'name', header: 'Model', sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
  { key: 'family', header: 'Family', sortValue: (r) => r.family },
  { key: 'sizeGb', header: 'Size', align: 'right', sortValue: (r) => r.sizeGb, cell: (r) => `${r.sizeGb} GB` },
  { key: 'status', header: 'Status', sortValue: (r) => r.status, cell: (r) => <Badge tone={STATUS_TONE[r.status]} dot>{r.status}</Badge> },
];

const SELECT_OPTIONS = [
  { value: 'a', label: 'llama3.3:70b' },
  { value: 'b', label: 'qwen3:32b' },
  { value: 'c', label: 'Unavailable model', disabled: true },
];

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title}>
      <div className="flex flex-col gap-4">{children}</div>
    </Section>
  );
}

const galleryParam = (name: string): string | null => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get(name);

function Gallery() {
  const { preference, setPreference } = useTheme();
  const { toast } = useToast();
  // `#/dev/ui?theme=light` picks the theme, so a screenshot script can set it.
  useEffect(() => {
    const wanted = galleryParam('theme');
    if (wanted === 'light' || wanted === 'dark') setPreference(wanted);
  }, [setPreference]);
  const [num, setNum] = useState<number | null>(8);
  const [slider, setSlider] = useState(40);
  const [text, setText] = useState('This textarea grows\nas you type more lines.');
  const [sel, setSel] = useState<string | undefined>('a');
  const [seg, setSeg] = useState('grid');
  const [radio, setRadio] = useState('fast');
  const [checked, setChecked] = useState<boolean | 'indeterminate'>(true);
  const [on, setOn] = useState(true);
  // `?open=dialog|sheet|typed` opens an overlay at load, for screenshots.
  const [dialog, setDialog] = useState(galleryParam('open') === 'dialog');
  const [sheet, setSheet] = useState(galleryParam('open') === 'sheet');
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState(galleryParam('open') === 'typed');
  const [files, setFiles] = useState<string[]>([]);

  const actions: RowAction<ModelRow>[] = [
    { label: 'Edit', icon: <Pencil size={15} aria-hidden="true" />, onSelect: (r) => toast({ title: `Edit ${r.name}` }) },
    { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: () => setConfirm(true) },
  ];

  return (
    <div className="ux mx-auto flex max-w-[1100px] flex-col gap-10 px-4 py-8 md:px-8">
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">UI kit</h1>
          <p className="text-sm text-muted">Every component in its states. Dev only.</p>
        </div>
        <Segmented aria-label="Theme" value={preference} onValueChange={(v) => setPreference(v as ThemePreference)} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
      </header>

      <Block title="Stat">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Tokens / sec" value="48.2" unit="t/s" delta={{ value: '12%', direction: 'up', tone: 'good' }} hint="vs. last hour" />
          <Stat label="Requests" value="1,284" delta={{ value: '3%', direction: 'down', tone: 'bad' }} hint="today" />
          <Stat label="GPU memory" value="21.4" unit="GB" hint="of 24 GB" />
          <Stat label="Errors" value="0" delta={{ value: 'steady', direction: 'flat' }} />
        </div>
      </Block>

      <Block title="Card">
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardHeading title="Server" description="Connection and runtime settings." />
              <CardActions><Button size="sm" variant="secondary"><RefreshCw size={14} aria-hidden="true" />Refresh</Button></CardActions>
            </CardHeader>
            <CardBody>
              <KeyValue items={[{ label: 'Host', value: '192.168.1.20', mono: true }, { label: 'Port', value: '3000', mono: true }, { label: 'Version', value: '1.0.0' }]} />
            </CardBody>
            <CardFooter><Button variant="ghost" size="sm">Cancel</Button><Button variant="primary" size="sm">Save</Button></CardFooter>
          </Card>
          <Card>
            <CardBody className="flex flex-col gap-3">
              <p className="text-sm font-medium">Loading state</p>
              <Skeleton className="h-4 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-4/5" />
              <Progress aria-label="Download" value={62} />
              <Progress aria-label="Working" />
            </CardBody>
          </Card>
        </div>
      </Block>

      <Block title="Badge and StatusDot">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Neutral</Badge><Badge tone="accent">Accent</Badge><Badge tone="success">Success</Badge><Badge tone="warning">Warning</Badge><Badge tone="danger">Danger</Badge>
          <Badge tone="success" dot>Online</Badge><Badge tone="warning" dot>Loading</Badge><Badge tone="danger" dot>Offline</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[13px] text-muted">
          <span className="flex items-center gap-2"><StatusDot tone="success" pulse label="Online" />Live</span>
          <span className="flex items-center gap-2"><StatusDot tone="warning" label="Busy" />Busy</span>
          <span className="flex items-center gap-2"><StatusDot tone="danger" label="Down" />Down</span>
          <span className="flex items-center gap-2"><StatusDot label="Idle" />Idle</span>
        </div>
      </Block>

      <Block title="Fields">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Name" hint="Shown in the model list."><Input placeholder="my-model" /></Field>
          <Field label="API key" error="This key is not valid."><Input defaultValue="sk-123" /></Field>
          <Field label="Disabled" optional><Input disabled defaultValue="Locked" /></Field>
          <Field label="Context length" hint="Clamped between 1 and 32."><NumberInput value={num} onChange={setNum} min={1} max={32} step={1} /></Field>
          <Field label="Model"><Select value={sel} onValueChange={setSel} options={SELECT_OPTIONS} /></Field>
          <Field label="Temperature"><Slider value={slider} onValueChange={setSlider} min={0} max={100} format={(v) => `${v / 100}`} /></Field>
          <Field label="Notes" className="md:col-span-2"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field>
        </div>
      </Block>

      <Block title="Choices">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Checkbox checked={checked} onCheckedChange={setChecked} label="Enable streaming" description="Send tokens as they are made." />
            <Checkbox checked="indeterminate" label="Mixed state" />
            <Checkbox checked={false} disabled label="Disabled" />
            <div className="flex items-center gap-3 pt-2 text-sm"><Switch checked={on} onCheckedChange={setOn} aria-label="Auto start" />Auto start</div>
            <div className="flex items-center gap-3 pt-2 text-sm"><Switch disabled aria-label="Disabled switch" />Disabled</div>
          </div>
          <div className="flex flex-col gap-4">
            <RadioGroup aria-label="Mode" value={radio} onValueChange={setRadio} options={[{ value: 'fast', label: 'Fast', description: 'Lower quality, quick answers.' }, { value: 'best', label: 'Best', description: 'Slower, higher quality.' }]} />
            <Segmented aria-label="View" value={seg} onValueChange={setSeg} options={[{ value: 'grid', label: 'Grid' }, { value: 'list', label: 'List' }, { value: 'raw', label: 'Raw' }]} />
          </div>
        </div>
      </Block>

      <Block title="FileDrop">
        <FileDrop accept=".gguf,.txt,.pdf" multiple hint=".gguf, .txt or .pdf" onFiles={(f) => setFiles(f.map((x) => x.name))} />
        {files.length > 0 && <p className="text-[13px] text-muted">Selected: {files.join(', ')}</p>}
      </Block>

      <Block title="DataTable">
        <Toolbar>
          <div className="relative w-full sm:w-auto sm:max-w-xs sm:flex-1"><Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" /><Input aria-label="Search" placeholder="Search" className="pl-9" /></div>
          <ToolbarSpacer />
          <Button variant="secondary"><Download size={15} aria-hidden="true" />Export</Button>
          <Button variant="primary"><Plus size={15} aria-hidden="true" />Add model</Button>
        </Toolbar>
        <DataTable caption="Models" rows={MODELS} columns={COLUMNS} rowKey={(r) => r.id} actions={actions} defaultSort={{ key: 'name', direction: 'asc' }} onRowClick={() => setSheet(true)} />
        <DataTable caption="Loading" rows={[]} columns={COLUMNS} rowKey={(r) => r.id} loading />
        <DataTable caption="Empty" rows={[]} columns={COLUMNS} rowKey={(r) => r.id} empty={<EmptyState icon={Boxes} title="No models yet" text="Pull a model to get started." action={<Button variant="primary" size="sm">Pull a model</Button>} />} />
      </Block>

      <Block title="Tabs">
        <Tabs defaultValue="one">
          <TabsList aria-label="Sections"><TabsTrigger value="one">Overview</TabsTrigger><TabsTrigger value="two">Settings</TabsTrigger><TabsTrigger value="three">Logs</TabsTrigger><TabsTrigger value="four" disabled>Disabled</TabsTrigger></TabsList>
          <TabsContent value="one"><p className="text-sm text-muted">Overview content.</p></TabsContent>
          <TabsContent value="two"><p className="text-sm text-muted">Settings content.</p></TabsContent>
          <TabsContent value="three"><p className="text-sm text-muted">Logs content.</p></TabsContent>
        </Tabs>
      </Block>

      <Block title="Overlays and Toast">
        <Toolbar>
          <Button variant="secondary" onClick={() => setDialog(true)}>Dialog</Button>
          <Button variant="secondary" onClick={() => setSheet(true)}>Sheet</Button>
          <Button variant="secondary" onClick={() => setConfirm(true)}>Confirm</Button>
          <Button variant="secondary" onClick={() => setTyped(true)}>Typed confirm</Button>
          <Tooltip label="A short hint"><Button variant="ghost" size="icon-lg" aria-label="Hint" className="md:size-9"><Cpu size={16} aria-hidden="true" /></Button></Tooltip>
          <Button variant="secondary" onClick={() => toast({ title: 'Saved', description: 'Settings were saved.', variant: 'success' })}>Success toast</Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Request failed', description: 'The server did not answer.', variant: 'error' })}>Error toast</Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Heads up' })}>Info toast</Button>
        </Toolbar>
      </Block>

      <Block title="CodeBlock and EmptyState">
        <CodeBlock language="bash" code={'curl http://localhost:3000/v1/models \\\n  -H "Authorization: Bearer $KEY"'} />
        <Card><EmptyState icon={Inbox} title="Nothing to show" text="When there is data, it appears here." /></Card>
      </Block>

      <Dialog open={dialog} onOpenChange={setDialog} title="Edit preset" description="Change the preset settings." footer={<><Button variant="secondary" onClick={() => setDialog(false)}>Cancel</Button><Button variant="primary" onClick={() => setDialog(false)}>Save</Button></>}>
        <div className="flex flex-col gap-4"><Field label="Name"><Input defaultValue="Creative" /></Field><Field label="Temperature"><Slider value={slider} onValueChange={setSlider} min={0} max={100} /></Field></div>
      </Dialog>
      <Sheet open={sheet} onOpenChange={setSheet} title="llama3.3:70b" description="Model details">
        <KeyValue items={[{ label: 'Family', value: 'Llama' }, { label: 'Size', value: '42.5 GB' }, { label: 'Digest', value: 'sha256:9f2c61d4e0b8', mono: true }]} />
      </Sheet>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Delete this model?" description="The model files are removed from disk." confirmLabel="Delete" destructive onConfirm={() => toast({ title: 'Deleted', variant: 'success' })} />
      <ConfirmDialog open={typed} onOpenChange={setTyped} title="Delete all data?" description="This cannot be undone." confirmLabel="Delete all" destructive typeToConfirm="delete" onConfirm={() => undefined} />
    </div>
  );
}

/** Dev-only route `#/dev/ui`. */
export function UiGallery() {
  return (
    <TooltipProvider>
      <ToastProvider>
        <div className="shell-bg min-h-dvh text-fg"><div className="relative z-[1]"><Gallery /></div></div>
      </ToastProvider>
    </TooltipProvider>
  );
}
