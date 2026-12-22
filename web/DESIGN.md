# Web design system

This file describes the design system of the web UI. Read it before you restyle a page.

## Art direction

LocalMind looks like a calm instrument panel for a machine you own.

- Warm graphite in dark mode, warm paper in light mode. No navy, no blue gradient, no glow.
- One accent: signal lime (olive on paper). It marks focus, the send button, active items and live states.
- Flat panels with hairline borders and tight corners (3 to 14 px). Only floating layers have a shadow.
- Page and section titles use a serif (Fraunces). Labels, table heads and KPI figures use Geist Mono in small caps (`label-caps`). Body text stays Geist.
- The mark is an "LM" monogram on a lime tile. Icons are lucide at one stroke weight (1.6, set in `index.css`).

## Stack

- Tailwind CSS v4 through `@tailwindcss/vite`. Tailwind preflight is NOT loaded.
- Primitives: Radix (popover, dropdown menu, tooltip, switch, dialog, select, slider, tabs, checkbox, radio group, toggle group). Icons: `lucide-react`.
- Variants: `class-variance-authority`. Class merge: `cn()` in `src/ui/cn.ts`.
- Fonts: Geist, Geist Mono and Fraunces (variable, self-hosted through `@fontsource-variable`). No CDN.

## Files

| File | Purpose |
| --- | --- |
| `src/tokens.css` | All design tokens. Dark is the default. `[data-theme='light']` overrides. |
| `src/index.css` | Layer order, Tailwind theme mapping, scoped reset, prose, code and motion classes. |
| `src/styles.css` | Legacy styles for the old tool pages. It sits in `@layer legacy`. |
| `src/ui/` | The component kit (see Components). Pure logic is in `number.ts`, `sortRows.ts`, `accept.ts`, with tests. |
| `src/dev/UiGallery.tsx` | Dev-only gallery at `#/dev/ui`. Add `?theme=light` or `?open=dialog|sheet|typed`. Not in production builds. |
| `src/shell/` | App shell: `Sidebar`, `PageHeader`, `StatusPill`, `ThemeToggle`, routes. |
| `src/chat/` | Chat page and its parts. |

## Layers (important)

The order is `theme < base < legacy < components < utilities`.

1. Old tabs use bare element selectors (`button`, `input`, `table`). They live in `legacy`.
2. New UI adds the class `ux` to its root element. `.ux` resets buttons, inputs, labels and headings inside it.
3. Portals (popovers, menus, tooltips) render outside the root. Their content components already carry `ux`.
4. Do not put `ux` on the root of an old tool page. It would remove the old look.
5. Tailwind utilities always win over legacy rules.

To restyle an old tab: add `ux` to its root, then replace its markup with Tailwind classes and `src/ui` components. Remove the matching rules from `styles.css` when no page uses them.

## Tokens

Use the Tailwind names. Do not write raw hex values in components.

| Group | Tokens | Tailwind use |
| --- | --- | --- |
| Surface | `--bg`, `--surface`, `--surface-2`, `--surface-3` | `bg-bg`, `bg-surface`, `bg-surface-2`, `bg-surface-3` |
| Border | `--border` (hairline), `--border-strong` | `border-line`, `border-line-strong` |
| Text | `--fg`, `--fg-muted`, `--fg-subtle` | `text-fg`, `text-muted`, `text-subtle` |
| Accent | `--accent`, `--accent-2`, `--accent-fg`, `--accent-soft`, `--ring` | `text-accent`, `bg-accent`, `bg-accent-soft` |
| Status | `--ok`, `--warn`, `--danger`, `--danger-soft` | `text-ok`, `text-warn`, `text-danger`, `bg-danger-soft` |
| Radius | `--r-xs` 3, `--r-sm` 5, `--r-md` 8, `--r-lg` 10, `--r-xl` 14 | `rounded-xs` ... `rounded-xl` |
| Elevation | `--elev-sm` (none), `--elev-md`, `--elev-lg`, `--elev-composer` | `shadow-md`, `shadow-lg`, `shadow-composer` |
| Motion | `--dur-fast` 150ms, `--dur` 200ms, `--dur-slow` 250ms, `--ease` | `ease-out-ux`, classes `anim-rise`, `anim-fade`, `anim-pop` |
| Layout | `--sidebar-w` 280px, `--content-w` 760px | `max-w-[var(--content-w)]` |
| Type | `--ff-sans`, `--ff-mono`, `--ff-display` | `font-sans`, `font-mono`, `font-display`, class `label-caps` |
| Code | `--code-bg`, `--tok-*` | used by `.md-code` and `.hljs-*` |

Rules:

- Spacing uses multiples of 4px.
- Use the accent only for focus, the send button, active states, live states and the thinking shimmer. It is a flat color; do not add gradients.
- Use `font-display` for page and section titles only.
- Hairlines are 1px. Use `border-line`, or an inset `shadow-[inset_0_0_0_1px_var(--border)]`.
- Body text is 15.5px with line height 1.72. Small text is 13px. Muted notes are 12px.
- Tap targets are 44px or more on phones. Pattern: `size-11 md:size-9`.
- Always give an icon-only button an `aria-label`.

## Components

Import everything from `src/ui/index.ts`: `import { Card, Field, Input } from '../ui/index.js'`. Every component adds `ux` or the `ctl` self-reset, so it looks right inside a `legacy-page`. See the live gallery: run `npm run dev -w web` and open `#/dev/ui` (dev builds only).

Rules for all controls: 44 px touch targets on coarse pointers (`pointer-coarse:`), a visible focus ring, 16 px input text on phones, and an `aria-label` on every icon-only control.

### Base

- `Button` (`Button.tsx`): variants `primary`, `solid`, `secondary`, `ghost`, `danger`. Sizes `sm`, `md`, `icon`, `icon-lg`. Use `size="icon-lg" className="md:size-9"` for icon buttons.
- `Popover*`, `Menu*` (`MenuTrigger`, `MenuContent`, `MenuItem danger`, `MenuSeparator`), `Tooltip label`: floating UI.
- `Markdown` (`src/chat/Markdown.tsx`), `ThinkingBlock`, `ToolChip`: chat parts.
- Composer toolbar (`src/chat/Composer.tsx`): left is the `+` menu (`ComposerMenu`: attach, tools, thinks, compare), state chips and the model picker. Right is voice, the context ring and Send/Stop. Under 640 px only `+`, the model, the mic, a `...` voice menu and Send show; chips become a dot on `+`.

### Layout and data display

- `Card`, `CardHeader`, `CardHeading title description`, `CardActions`, `CardBody`, `CardFooter` (`Card.tsx`): a surface with slots. `CardTitle` and `CardDescription` are also exported.
- `Section title description actions` (`Card.tsx`): a titled group. It has no box. Put Cards in it.
- `Stat label value unit delta hint` (`Card.tsx`): a KPI tile. `delta={{ value: '12%', direction: 'up' | 'down' | 'flat', tone: 'good' | 'bad' | 'neutral' }}`.
- `Badge tone dot` and `StatusDot tone pulse label` (`Badge.tsx`): tones `neutral`, `accent`, `success`, `warning`, `danger`. `StatusDot` needs a `label` for screen readers.
- `KeyValue items=[{ label, value, mono? }]` (`KeyValue.tsx`): a definition list.
- `CodeBlock code language` (`CodeBlock.tsx`): the Chat code block with a Copy button.
- `EmptyState icon title text action` (`EmptyState.tsx`).
- `Progress value? aria-label` and `Skeleton className` (`Progress.tsx`): leave out `value` for an indeterminate bar.
- `Toolbar` and `ToolbarSpacer` (`Toolbar.tsx`): the action row of a page. It wraps on phones.

### Forms

- `Field label hint error optional` (`Field.tsx`): wraps one control. The control gets its `id`, `aria-describedby` and `aria-invalid` from the Field. Outside a Field, give the control an `aria-label`.
- `Input`, `NumberInput`, `Textarea` (`Input.tsx`). `NumberInput value={number | null} onChange min max step`: you can type freely; the value is rounded to `step` and clamped on blur or Enter. `Textarea` grows to `maxRows` (default 12).
- `Select value onValueChange options=[{ value, label, disabled? }] placeholder` (`Select.tsx`). A value cannot be an empty string.
- `Slider value onValueChange min max step format` (`Slider.tsx`): shows a readout at the end.
- `Switch` (`Switch.tsx`), `Checkbox label description` (`Checkbox.tsx`, `checked="indeterminate"` works).
- `RadioGroup value onValueChange options aria-label` and `Segmented ... fill` (`RadioGroup.tsx`): use `Segmented` for two to four short choices. It always keeps one item selected.
- `FileDrop onFiles accept multiple hint` (`FileDrop.tsx`): drag and drop, or click. It skips files that do not match `accept` and tells the user.

```tsx
<Field label="Context length" hint="Tokens, 512 to 32768." error={error}>
  <NumberInput value={ctx} onChange={setCtx} min={512} max={32768} step={512} />
</Field>
```

### Tables, tabs and overlays

- `DataTable rows columns rowKey caption actions onRowClick defaultSort loading empty` (`DataTable.tsx`). A column is `{ key, header, cell?, sortValue?, align?, className?, hideOnMobile? }`. A column with `sortValue` is sortable. Under 640 px every row is a card: the first visible column is the card title, the rest are label/value lines, and `actions` move into a "⋯" menu. An action is `{ label, icon?, onSelect(row), danger?, disabled?(row) }`.
- `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` (`Tabs.tsx`): Radix tabs. The list scrolls sideways on phones. Give `TabsList` an `aria-label`.
- `Dialog open onOpenChange title description footer size trigger` (`Dialog.tsx`): centered; full screen on phones (`fullOnPhone={false}` to keep it small). `Sheet`: same props, slides in from the right, full screen on phones.
- `ConfirmDialog open onOpenChange title description confirmLabel destructive typeToConfirm onConfirm` (`Dialog.tsx`): `onConfirm` may be async. The dialog shows the error and stays open if it throws.
- `ToastProvider` (already in `App.tsx`) and `useToast()` (`Toast.tsx`): `toast({ title, description, variant: 'info' | 'success' | 'error', duration })`.

```tsx
const { toast } = useToast();
<ConfirmDialog open={open} onOpenChange={setOpen} title="Delete model?" description="The files are removed."
  confirmLabel="Delete" destructive onConfirm={async () => { await removeModel(id); toast({ title: 'Deleted', variant: 'success' }); }} />
```

### Page recipes

Every recipe starts the same: put `ux` on the root of the page, and keep a vertical rhythm with `flex flex-col gap-8`. `PageHeader` already shows the title, so do not repeat it.

1. List page with a DataTable.

```tsx
<div className="ux flex flex-col gap-4">
  <Toolbar>
    <Input aria-label="Search" placeholder="Search" className="w-full sm:w-64" />
    <ToolbarSpacer />
    <Button variant="primary"><Plus size={15} aria-hidden="true" />Add</Button>
  </Toolbar>
  <DataTable caption="Models" rows={rows} columns={columns} rowKey={(r) => r.id} loading={loading}
    actions={[{ label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: askDelete }]}
    onRowClick={openDetail} empty={<EmptyState icon={Boxes} title="No models yet" action={<Button variant="primary">Pull a model</Button>} />} />
</div>
```

2. Settings page with Sections and Fields. Use one Card per Section. Fields go in a two-column grid on `md`. Put Save in `CardFooter`.

```tsx
<Section title="Server" description="How the server listens.">
  <Card>
    <CardBody className="grid gap-4 md:grid-cols-2">
      <Field label="Port" hint="Restart needed."><NumberInput value={port} onChange={setPort} min={1} max={65535} /></Field>
      <Field label="Keep alive"><Select value={keep} onValueChange={setKeep} options={KEEP_OPTIONS} /></Field>
    </CardBody>
    <CardFooter><Button variant="primary" onClick={save}>Save</Button></CardFooter>
  </Card>
</Section>
```

3. Dashboard with Stats and charts. A grid of `Stat` tiles, then Cards with charts. Chart colors come from `--series-1` to `--series-8`. Give a chart a text summary or table for screen readers.

```tsx
<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
  <Stat label="Tokens / sec" value="48.2" unit="t/s" delta={{ value: '12%', direction: 'up', tone: 'good' }} hint="vs. last hour" />
</div>
<Card><CardHeader><CardHeading title="Requests" description="Last 24 hours" /></CardHeader><CardBody>{/* chart */}</CardBody></Card>
```

4. Detail Sheet. Open it from `onRowClick`. Show facts in `KeyValue`, long text in `CodeBlock`, and actions in the footer.

```tsx
<Sheet open={!!selected} onOpenChange={(o) => !o && setSelected(null)} title={selected?.name ?? ''} description="Model details"
  footer={<Button variant="danger" onClick={askDelete}>Delete</Button>}>
  {selected && <KeyValue items={[{ label: 'Size', value: formatSize(selected.size) }, { label: 'Digest', value: selected.digest, mono: true }]} />}
</Sheet>
```

Restyle steps for a page: add `ux` to the root, replace markup with these parts, then delete the old rules from `styles.css` that no page uses. Do not use the class names `card`, `badge`, `error` or `warn` in new code. The legacy sheet owns them.

## Routes

Hash routes: `#/chat`, `#/chat/<id>`, `#/<tool>`. The tool list, titles and icons are in `src/shell/routes.ts`. To add a page, add one entry there and one line in `App.tsx`. `#/history` opens the chat page (history is in the sidebar).

## Theme

`useTheme()` (`src/theme.ts`) stores `system`, `light` or `dark` in `localStorage` (`aiServer.theme`). The inline script in `index.html` sets `data-theme` before the first paint.

## Thinking modes

`ModelEntry.thinkingMode` is `none`, `optional` or `always` (`src/lib/thinkingMode.ts`, same rules as the server).

- `none`: hide the thinking control.
- `optional`: show an On/Off toggle.
- `always`: show a locked "Thinks" chip. Tooltip text: "This model always reasons; shown collapsed."

## Motion

- Use 150 to 250ms. Animate `transform` and `opacity` only. Grid rows animate the collapse.
- Every animation stops under `prefers-reduced-motion` (rule at the end of `index.css`).
- The composer glides to the bottom after the first message with `useFlip` (Web Animations API).

## Still old-styled

All tool pages use `styles.css` inside `.legacy-page`. Their own `h2` is hidden because `PageHeader` shows the title.
