import { Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { loadCollectionNames, type ToolOption } from '../lib/agentApi.js';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import { Switch } from '../ui/Switch.js';
import { saveToolsChoice, type ToolsChoice } from './toolsChoice.js';

interface Props {
  choice: ToolsChoice;
  onChoice: (choice: ToolsChoice) => void;
  /** The model has the "tools" capability. */
  supported: boolean;
  options: ToolOption[];
  /** The effective Knowledge and Memory switches (the choice, or the harness default). */
  knowledgeOn: boolean;
  memoryOn: boolean;
  /** Focus goes here when the popover closes and no chip exists to take it. */
  onRestoreFocus: () => void;
  /** The + menu opens the settings too, so the popover is controlled. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const toggled = (list: string[], name: string): string[] => (list.includes(name) ? list.filter((item) => item !== name) : [...list, name]);

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-1.5 hover:bg-surface-3">
      <span className="min-w-0">
        <span className="block truncate text-[13.5px] text-fg">{label}</span>
        {hint && <span className="block text-[11.5px] leading-snug text-subtle">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

interface ToolRowProps {
  tool: ToolOption;
  choice: ToolsChoice;
  supported: boolean;
  update: (next: ToolsChoice) => void;
}

function ToolRow({ tool, choice, supported, update }: ToolRowProps) {
  const blocked = !tool.enabled || tool.unavailable !== null;
  const label = tool.label ?? tool.name;
  return (
    <Row label={label} hint={blocked ? (tool.unavailable ?? 'Off in settings') : undefined}>
      <Switch
        disabled={blocked || !choice.on || !supported}
        checked={!blocked && !choice.disabled.includes(tool.name)}
        onCheckedChange={() => update({ ...choice, disabled: toggled(choice.disabled, tool.name) })}
        aria-label={label}
      />
    </Row>
  );
}

/** MCP tools by server. The servers and their tools keep the order of the server list. */
function groupByServer(options: ToolOption[]): Array<[string, ToolOption[]]> {
  const groups = new Map<string, ToolOption[]>();
  for (const tool of options) if (tool.server !== undefined) groups.set(tool.server, [...(groups.get(tool.server) ?? []), tool]);
  return [...groups];
}

/** The Tools chip with its settings popover. It shows only while something is on; the + menu reaches the settings at any time. */
export function ToolsPopover({ choice, onChoice, supported, options, knowledgeOn, memoryOn, onRestoreFocus, open, onOpenChange }: Props) {
  const chip = useRef<HTMLButtonElement>(null);
  const [collections, setCollections] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    loadCollectionNames(controller.signal).then(setCollections, () => undefined);
    return () => controller.abort();
  }, [open]);

  const update = (next: ToolsChoice): void => {
    saveToolsChoice(next);
    onChoice(next);
  };
  const mcpServers = groupByServer(options);
  const whatsOn = [choice.on && supported && 'Tools', knowledgeOn && 'Knowledge', memoryOn && 'Memory'].filter((name): name is string => typeof name === 'string');
  const active = whatsOn.length > 0;
  const chipLabel = whatsOn.length > 1 ? `${whatsOn[0]} +${whatsOn.length - 1}` : (whatsOn[0] ?? '');

  const trigger = (
    <button
      ref={chip}
      type="button"
      aria-label={`${whatsOn.join(', ')} on. Open tool settings.`}
      className="ux hidden h-9 pointer-coarse:h-11 items-center gap-1.5 rounded-sm bg-accent-soft px-2.5 text-[13px] text-accent transition-colors hover:brightness-110 sm:inline-flex"
    >
      <Wrench size={15} aria-hidden="true" />
      <span className="font-medium">{chipLabel}</span>
    </button>
  );

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <span className="inline-flex empty:-ml-1">{active && <PopoverTrigger asChild>{trigger}</PopoverTrigger>}</span>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        align="start"
        className="w-[min(calc(100vw-1.5rem),20rem)]"
        onCloseAutoFocus={(event) => {
          // The chip is hidden on phones, so a hidden chip cannot take the focus back.
          if (chip.current?.offsetParent) return;
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <Row label="Knowledge" hint="Add passages from your documents to each answer.">
          <Switch checked={knowledgeOn} onCheckedChange={(autoKnowledge) => update({ ...choice, autoKnowledge })} aria-label="Knowledge" />
        </Row>
        <Row label="Memory" hint="Let the model use what it remembers about you.">
          <Switch checked={memoryOn} onCheckedChange={(memory) => update({ ...choice, memory })} aria-label="Memory" />
        </Row>
        <div className="my-1.5 h-px bg-line" />
        <Row label="Use tools" hint={supported ? 'Let the model call tools while it answers.' : 'This model has no tool support.'}>
          <Switch checked={choice.on && supported} disabled={!supported} onCheckedChange={(on) => update({ ...choice, on })} aria-label="Use tools" />
        </Row>
        <div className="my-1.5 h-px bg-line" />
        {options.filter((tool) => tool.server === undefined).map((tool) => <ToolRow key={tool.name} tool={tool} choice={choice} supported={supported} update={update} />)}
        {mcpServers.map(([server, tools]) => (
          <div key={server} role="group" aria-label={`MCP server ${server}`}>
            <p className="px-3 pb-1 pt-2.5 label-caps text-subtle">MCP: {server}</p>
            {tools.map((tool) => <ToolRow key={tool.name} tool={tool} choice={choice} supported={supported} update={update} />)}
          </div>
        ))}
        <div className="my-1.5 h-px bg-line" />
        <p className="px-3 pb-1 pt-1.5 label-caps text-subtle">Knowledge collections</p>
        {collections.length === 0 && <p className="px-3 pb-2 text-[12px] leading-snug text-subtle">No collection yet. All collections are searched when none is on.</p>}
        {collections.map((name) => (
          <Row key={name} label={name}>
            <Switch
              disabled={!choice.on || !supported}
              checked={choice.collections.includes(name)}
              onCheckedChange={() => update({ ...choice, collections: toggled(choice.collections, name) })}
              aria-label={`Search ${name}`}
            />
          </Row>
        ))}
      </PopoverContent>
    </Popover>
  );
}
