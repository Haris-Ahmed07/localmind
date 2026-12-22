import { useState } from 'react';
import { errorText } from '../lib/format.js';
import type { Project } from '../lib/projectApi.js';
import { Button, Dialog, RadioGroup, type ChoiceOption } from '../ui/index.js';
import { ProjectIcon } from './ProjectIcon.js';

const NONE = 'none';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: Project[];
  /** The project that the chat is in now, or null. */
  current: string | null;
  /** Moves the chat. It rejects with the reason when the server says no. */
  onMove: (projectId: string | null) => Promise<void>;
}

function MoveForm({ projects, current, onMove, onClose }: Omit<Props, 'open' | 'onOpenChange'> & { onClose: () => void }) {
  const [choice, setChoice] = useState(current ?? NONE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options: ChoiceOption[] = [
    { value: NONE, label: 'No project' },
    ...projects.map((project) => ({
      value: project.id,
      label: <span className="inline-flex items-center gap-2"><ProjectIcon icon={project.icon} size={15} className="text-muted" />{project.name}</span>,
    })),
  ];
  const move = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await onMove(choice === NONE ? null : choice);
      onClose();
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <RadioGroup aria-label="Project" value={choice} onValueChange={setChoice} options={options} />
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={() => void move()} disabled={busy || choice === (current ?? NONE)}>{busy ? 'Moving…' : 'Move'}</Button>
      </div>
    </div>
  );
}

/** Picks the project of a chat. The chat keeps its messages. Only its role changes. */
export function MoveToProjectDialog({ open, onOpenChange, ...form }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="sm" fullOnPhone={false} title="Move to project" description="The chat keeps its messages. It uses the role of the project from the next message on.">
      {/* A new form state for each opening, so the choice starts at the current project. */}
      {open && <MoveForm {...form} onClose={() => onOpenChange(false)} />}
    </Dialog>
  );
}
