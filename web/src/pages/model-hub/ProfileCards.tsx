import { Ellipsis, Gauge, Pencil, Play, Trash2 } from 'lucide-react';
import type { TurboProfile, TurboProfiles, TurboStatus } from '../../lib/turboApi.js';
import { Badge, Button, Card, Menu, MenuContent, MenuItem, MenuTrigger } from '../../ui/index.js';
import { isActiveAlias, profileChips } from './turboView.js';

interface Props {
  profiles: TurboProfiles;
  status: TurboStatus | null;
  configured: boolean;
  busy: boolean;
  onStart: (alias: string) => void;
  onEdit: (alias: string) => void;
  onTune: (alias: string, profile: TurboProfile) => void;
  onDelete: (alias: string) => void;
}

export function ProfileCards({ profiles, status, configured, busy, onStart, onEdit, onTune, onDelete }: Props) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
      {Object.entries(profiles).map(([alias, profile]) => {
        const active = isActiveAlias(status, alias);
        return (
          <li key={alias} className="min-w-0">
            <Card className={`flex h-full flex-col ${active ? 'shadow-[inset_0_0_0_1px_var(--accent)]' : ''}`}>
              <div className="flex items-start gap-2 p-4 pb-3 md:p-5 md:pb-3">
                <div className="min-w-0 flex-1">
                  <p className="break-all text-sm font-semibold text-fg">turbo/{alias}</p>
                  <p className="mt-0.5 break-all font-mono text-xs text-muted">{profile.ollamaModel}</p>
                </div>
                {active && <Badge tone="success" dot>{status?.state === 'starting' ? 'Starting' : 'Running'}</Badge>}
                <div className="-mr-2 -mt-1.5">
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-lg" aria-label={`Actions for turbo/${alias}`} className="md:size-9"><Ellipsis size={18} aria-hidden="true" /></Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => onEdit(alias)} className="pointer-coarse:min-h-11"><Pencil size={15} aria-hidden="true" />Edit</MenuItem>
                      <MenuItem danger onSelect={() => onDelete(alias)} className="pointer-coarse:min-h-11"><Trash2 size={15} aria-hidden="true" />Delete</MenuItem>
                    </MenuContent>
                  </Menu>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 px-4 md:px-5">
                {profileChips(profile).map((chip) => <Badge key={chip}>{chip}</Badge>)}
              </div>
              <div className="mt-auto flex flex-wrap gap-2 p-4 pt-4 md:p-5 md:pt-4">
                <Button variant="primary" size="sm" className="pointer-coarse:h-11" disabled={busy || !configured || active} onClick={() => onStart(alias)}>
                  <Play size={13} aria-hidden="true" />Start
                </Button>
                <Button variant="secondary" size="sm" className="pointer-coarse:h-11" disabled={!configured} onClick={() => onTune(alias, profile)}>
                  <Gauge size={13} aria-hidden="true" />Tune
                </Button>
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
