export interface SnippetInput {
  baseUrl: string;
  authEnabled: boolean;
  body: unknown;
}

export interface Snippets {
  curl: string;
  python: string;
  javascript: string;
}

function toPython(value: unknown, indent = 0): string {
  const pad = '    '.repeat(indent + 1);
  const end = '    '.repeat(indent);
  if (value === null || value === undefined) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  if (Array.isArray(value)) {
    return value.length === 0 ? '[]' : `[\n${value.map((item) => pad + toPython(item, indent + 1)).join(',\n')},\n${end}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    return `{\n${entries.map(([key, item]) => `${pad}${JSON.stringify(key)}: ${toPython(item, indent + 1)}`).join(',\n')},\n${end}}`;
  }
  return JSON.stringify(value);
}

const KEY_PLACEHOLDER = '<API_KEY>';

export function buildSnippets({ baseUrl, authEnabled, body }: SnippetInput): Snippets {
  const json = JSON.stringify(body, null, 2);
  const compact = JSON.stringify(body).replace(/'/g, "'\\''");
  const url = `${baseUrl}/api/chat`;
  const curlAuth = authEnabled ? ` \\\n  -H "Authorization: Bearer ${KEY_PLACEHOLDER}"` : '';
  const pyHeaders = authEnabled ? `{"Authorization": "Bearer ${KEY_PLACEHOLDER}"}` : '{}';
  const jsAuth = authEnabled ? `,\n    Authorization: "Bearer ${KEY_PLACEHOLDER}"` : '';
  return {
    curl: `curl ${url} \\\n  -H "Content-Type: application/json"${curlAuth} \\\n  -d '${compact}'`,
    python: `import requests

response = requests.post(
    "${url}",
    headers=${pyHeaders},
    json=${toPython(body)},
    timeout=300,
)
response.raise_for_status()
print(response.text)`,
    javascript: `const response = await fetch("${url}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json"${jsAuth}
  },
  body: JSON.stringify(${json}),
});
console.log(await response.text());`,
  };
}
