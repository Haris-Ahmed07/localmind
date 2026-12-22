export interface Turn {
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
}

export type SnippetLanguage = 'curl' | 'python' | 'javascript';

export const SNIPPET_LABELS: Record<SnippetLanguage, string> = { curl: 'curl', python: 'Python', javascript: 'JavaScript' };
export const SNIPPET_CODE_LANGUAGE: Record<SnippetLanguage, string> = { curl: 'bash', python: 'python', javascript: 'javascript' };
