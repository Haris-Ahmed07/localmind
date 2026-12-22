import { useState } from 'react';
import { errorText } from '../lib/format.js';
import { deleteProject, type ChatChoice, type Project } from '../lib/projectApi.js';
import { Button, Dialog, RadioGroup } from '../ui/index.js';

interface Props {
  project: Project | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: (project: Project, choice: ChatChoice) => void;
}

function DeleteForm({ project, onClose, onDeleted }: { project: Project; onClose: () => void; onDeleted: Props['onDeleted'] }) {
  const [choice, setChoice] = useState<ChatChoice>('move');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = project.chatCount;
  const remove = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await deleteProject(project.id, choice);
      onDeleted(project, choice);
      onClose();
    } catch (reason) {
      setError(errorText(reason));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {count > 0 ? (
        <RadioGroup
          aria-label={`What happens to the ${count} chats`}
          value={choice}
          onValueChange={(value) => setChoice(value === 'delete' ? 'delete' : 'move')}
          options={[
            { value: 'move', label: 'Keep the chats', description: `Move ${count === 1 ? 'the chat' : `all ${count} chats`} out of the project. They stay in your chat history.` },
            { value: 'delete', label: 'Delete the chats too', description: 'The chats are removed for good. This cannot be undone.' },
          ]}
        />
      ) : (
        <p className="text-[13px] text-muted">This project has no chats.</p>
      )}
      <p className="text-[13px] text-muted">The project files, its knowledge collection{project.collection ? <> <code className="rounded-xs bg-surface-3 px-1 py-0.5 font-mono text-xs text-fg">{project.collection}</code></> : ''} and the memories saved for this project are deleted too. This cannot be undone.</p>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="danger" className="bg-danger text-accent-fg hover:bg-danger hover:brightness-110" onClick={() => void remove()} disabled={busy}>
          {busy ? 'Deleting…' : choice === 'delete' && count > 0 ? 'Delete project and chats' : 'Delete project'}
        </Button>
      </div>
    </div>
  );
}

/** Asks what happens to the chats. The server also refuses to delete chats without this choice. */
export function DeleteProjectDialog({ project, onOpenChange, onDeleted }: Props) {
  return (
    <Dialog open={project !== null} onOpenChange={onOpenChange} size="sm" fullOnPhone={false} title={`Delete "${project?.name ?? ''}"?`} description="Choose what happens to the chats of this project.">
      {project && <DeleteForm project={project} onClose={() => onOpenChange(false)} onDeleted={onDeleted} />}
    </Dialog>
  );
}
