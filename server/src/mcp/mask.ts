import { McpValidationError } from './config.js';
import type { McpConfig, McpServerConfig } from './types.js';

export const MASK = '********';

const SECRET_KEY = /key|token|secret|passw|auth|cred|bearer|cookie|session|signature/i;
const SECRET_VALUE = /^(?:bearer |basic )|^[A-Za-z0-9_\-+=.]{24,}$/i;
const URL_USERINFO = /:\/\/([^\s/?#@]*)@/;
const URL_QUERY_PAIR = /[?&]([^=&#\s]+)=([^&#\s]*)/g;

const plainSecret = (key: string, value: string): boolean => SECRET_KEY.test(key) || SECRET_VALUE.test(value);

/** Parts of a text with a URL that must stay hidden: the user info and the query values that look like keys. */
function urlSecrets(text: string): string[] {
  const secrets: string[] = [];
  const userinfo = URL_USERINFO.exec(text)?.[1];
  if (userinfo) secrets.push(userinfo, ...userinfo.split(':'));
  for (const [, key = '', value = ''] of text.matchAll(URL_QUERY_PAIR)) if (plainSecret(key, value)) secrets.push(value);
  return secrets.filter((secret) => secret !== '');
}

const looksSecret = (key: string, value: string): boolean => plainSecret(key, value) || urlSecrets(value).length > 0;

function maskRecord(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, looksSecret(key, value) ? MASK : value]));
}

export function maskUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return MASK;
  }
  if (url.username) url.username = MASK;
  if (url.password) url.password = MASK;
  for (const [key, value] of [...url.searchParams]) if (looksSecret(key, value)) url.searchParams.set(key, MASK);
  return url.toString();
}

/** `--token=abc`, `--token abc` and a URL with a password or key in it all hide the value. */
export function maskArgs(args: string[]): string[] {
  return args.map((arg, index) => {
    const equals = /^(--?[\w-]+)=(.*)$/s.exec(arg);
    if (equals?.[1] !== undefined && (SECRET_KEY.test(equals[1]) || urlSecrets(equals[2] ?? '').length > 0)) return `${equals[1]}=${MASK}`;
    const previous = args[index - 1];
    if (previous !== undefined && /^--?[\w-]+$/.test(previous) && SECRET_KEY.test(previous)) return MASK;
    return urlSecrets(arg).length > 0 ? MASK : arg;
  });
}

export function maskServer(server: McpServerConfig): McpServerConfig {
  const { transport } = server;
  return {
    ...server,
    transport: transport.kind === 'stdio'
      ? { ...transport, args: maskArgs(transport.args), env: maskRecord(transport.env) }
      : { ...transport, url: maskUrl(transport.url), headers: maskRecord(transport.headers) },
  };
}

export const maskConfig = (config: McpConfig): McpConfig => ({ servers: config.servers.map(maskServer) });

/** The secret text of a server: what maskServer hides. Used to cut it out of errors and logs. */
function secretValues(server: McpServerConfig): string[] {
  const { transport } = server;
  if (transport.kind === 'http') {
    const headers = Object.entries(transport.headers).filter(([key, value]) => looksSecret(key, value)).flatMap(([, value]) => [value, ...urlSecrets(value)]);
    return [...headers, ...urlSecrets(transport.url)];
  }
  const env = Object.entries(transport.env).filter(([key, value]) => looksSecret(key, value)).flatMap(([, value]) => [value, ...urlSecrets(value)]);
  const masked = maskArgs(transport.args);
  const args = transport.args.flatMap((arg, index) => {
    if (masked[index] === arg) return [];
    const value = /^--?[\w-]+=(.*)$/s.exec(arg)?.[1] ?? arg;
    return [value, ...urlSecrets(value)];
  });
  return [...env, ...args];
}

const MIN_SCRUB_LENGTH = 6;

/** Removes the secret values of a server from text that may echo them, such as stderr or an error. */
export function scrubSecrets(text: string, server: McpServerConfig): string {
  const values = [...new Set(secretValues(server))].filter((value) => value.length >= MIN_SCRUB_LENGTH).sort((a, b) => b.length - a.length);
  return values.reduce((result, value) => result.split(value).join(MASK), text);
}

const stillMasked = (value: string): boolean => value.includes(MASK);

function restoreRecord(next: Record<string, string>, old: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value === MASK ? (old[key] ?? value) : value]));
}

/** A masked arg keeps the stored one at the same place in the list. */
function restoreArgs(next: string[], old: string[]): string[] {
  const maskedOld = maskArgs(old);
  return next.map((arg, index) => (arg === maskedOld[index] && old[index] !== undefined ? old[index] : arg));
}

/**
 * The dashboard sends back the masked values it got. A masked value keeps the stored one.
 * A masked value without a stored one is refused: the mask itself must never be saved.
 */
export function restoreMasked(next: McpServerConfig, old: McpServerConfig | undefined): McpServerConfig {
  const a = next.transport;
  const b = old?.transport;
  let restored: McpServerConfig = next;
  if (a.kind === 'stdio' && b?.kind === 'stdio') {
    restored = { ...next, transport: { ...a, args: restoreArgs(a.args, b.args), env: restoreRecord(a.env, b.env) } };
  } else if (a.kind === 'http' && b?.kind === 'http') {
    restored = { ...next, transport: { ...a, url: a.url === maskUrl(b.url) ? b.url : a.url, headers: restoreRecord(a.headers, b.headers) } };
  }
  const t = restored.transport;
  const values = t.kind === 'stdio' ? [...t.args, ...Object.values(t.env)] : [t.url, ...Object.values(t.headers)];
  if (values.some(stillMasked)) throw new McpValidationError(`Server "${next.name}" has a hidden value with no stored secret. Enter the value again.`);
  return restored;
}
