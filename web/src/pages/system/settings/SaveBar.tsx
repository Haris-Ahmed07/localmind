import { Button } from '../../../ui/index.js';

interface Props {
  problems: string[];
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}

/** Sticks to the bottom while the form has unsaved changes. */
export function SaveBar({ problems, saving, onSave, onDiscard }: Props) {
  return (
    <div className="ux anim-rise sticky bottom-0 z-20 -mx-4 mt-2 border-t border-line bg-surface/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-lg backdrop-blur md:-mx-8 md:px-8" role="region" aria-label="Unsaved changes">
      {problems.length > 0 && (
        <ul className="mb-2 space-y-0.5 text-xs text-danger" role="alert">
          {problems.map((problem) => <li key={problem}>{problem}</li>)}
        </ul>
      )}
      <div className="mx-auto flex max-w-[1200px] items-center gap-2">
        <span className="min-w-0 flex-1 text-[13px] text-muted"><span className="mr-2 inline-block size-1.5 rounded-full bg-warn align-middle" aria-hidden="true" />You have unsaved changes.</span>
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>Discard</Button>
        <Button variant="primary" onClick={onSave} disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
      </div>
    </div>
  );
}
