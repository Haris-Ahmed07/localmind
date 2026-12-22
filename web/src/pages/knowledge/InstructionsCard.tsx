import { useState } from 'react';
import { errorText } from '../../lib/format.js';
import { MAX_INSTRUCTION_CHARS, saveInstructions } from '../../lib/harnessApi.js';
import { Button, Card, CardBody, CardFooter, CardHeader, CardHeading, Textarea, cn, useToast } from '../../ui/index.js';

export function InstructionsCard({ initial }: { initial: string }) {
  const { toast } = useToast();
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const tooLong = text.length > MAX_INSTRUCTION_CHARS;
  const dirty = text !== saved;

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      setSaved((await saveInstructions(text)).instructions);
      toast({ title: 'Instructions saved', variant: 'success' });
    } catch (reason) {
      toast({ title: 'Could not save the instructions', description: errorText(reason), variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader><CardHeading title="Instructions" description="The model always sees these. Write them like a CLAUDE.md: tone, facts about you, rules." /></CardHeader>
      <CardBody>
        <Textarea aria-label="Instructions" rows={8} maxRows={20} value={text} onChange={(event) => setText(event.target.value)} placeholder="Answer in short sentences. I use TypeScript." />
      </CardBody>
      <CardFooter className="justify-between">
        <span className={cn('text-[12px] tabular-nums', tooLong ? 'text-danger' : 'text-subtle')}>{text.length.toLocaleString()} / {MAX_INSTRUCTION_CHARS.toLocaleString()}</span>
        <div className="flex items-center gap-2">
          {dirty && <Button variant="ghost" onClick={() => setText(saved)}>Discard</Button>}
          <Button variant="primary" disabled={busy || tooLong || !dirty} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </CardFooter>
    </Card>
  );
}
