import { useState } from 'react';
import type { Snippets } from '../../lib/codegen.js';
import { CodeBlock, Sheet, Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/index.js';
import { SNIPPET_CODE_LANGUAGE, SNIPPET_LABELS, type SnippetLanguage } from './playgroundTypes.js';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  snippets: () => Snippets;
}

const LANGUAGES = Object.keys(SNIPPET_LABELS) as SnippetLanguage[];

export function ShowCodeSheet({ open, onOpenChange, snippets }: Props) {
  const [language, setLanguage] = useState<SnippetLanguage>('curl');
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Show code" description="The same request, ready to copy." size="lg">
      {open && (
        <Tabs value={language} onValueChange={(v) => setLanguage(v as SnippetLanguage)}>
          <TabsList aria-label="Language">
            {LANGUAGES.map((key) => <TabsTrigger key={key} value={key}>{SNIPPET_LABELS[key]}</TabsTrigger>)}
          </TabsList>
          {LANGUAGES.map((key) => (
            <TabsContent key={key} value={key}>
              <CodeBlock code={snippets()[key]} language={SNIPPET_CODE_LANGUAGE[key]} />
            </TabsContent>
          ))}
        </Tabs>
      )}
    </Sheet>
  );
}
