import { X509Certificate } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generate } from 'selfsigned';
import { lanAddresses } from './network.js';

const CA_CERT_FILE = 'ca.crt';
const CA_KEY_FILE = 'ca.key';
const SERVER_CERT_FILE = 'server.crt';
const SERVER_KEY_FILE = 'server.key';
const CA_VALID_YEARS = 10;
// Browsers refuse longer server certificates from some trust stores. 825 days is the old Apple limit.
const SERVER_VALID_DAYS = 825;
const RENEW_BEFORE_DAYS = 30;
const MS_PER_DAY = 24 * 3600 * 1000;
const KEY_SIZE = 2048;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
// SAN types of RFC 5280.
const SAN_DNS = 2;
const SAN_IP = 7;

/** The names a server certificate must list. The lists are sorted, so two of them compare with ===. */
export interface WantedNames {
  dns: string[];
  ips: string[];
}

type AltName = { type: typeof SAN_DNS; value: string } | { type: typeof SAN_IP; ip: string };

export interface TlsMaterial {
  key: string;
  cert: string;
  /** The CA certificate (PEM). The phone installs it. The CA key is never part of this. */
  caCert: string;
}

/** This PC: localhost, the host name and every LAN IPv4 address. */
export function wantedNames(addresses: string[], hostname: string): WantedNames {
  const host = hostname.toLowerCase();
  const dns = [...new Set(['localhost', host, `${host}.local`])].sort();
  const ips = [...new Set(['127.0.0.1', ...addresses.filter((address) => IPV4.test(address))])].sort();
  return { dns, ips };
}

export function altNamesOf(wanted: WantedNames): AltName[] {
  return [...wanted.dns.map((value): AltName => ({ type: SAN_DNS, value })), ...wanted.ips.map((ip): AltName => ({ type: SAN_IP, ip }))];
}

/** Reads the names of a certificate. The subjectAltName text looks like `DNS:a, IP Address:1.2.3.4`. */
export function namesOf(cert: X509Certificate): WantedNames {
  const dns: string[] = [];
  const ips: string[] = [];
  for (const entry of (cert.subjectAltName ?? '').split(',')) {
    const text = entry.trim();
    if (text.startsWith('DNS:')) dns.push(text.slice('DNS:'.length));
    else if (text.startsWith('IP Address:')) ips.push(text.slice('IP Address:'.length));
  }
  return { dns: dns.sort(), ips: ips.sort() };
}

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

/** Why the server certificate must be made again, or null when it is fine. */
export function reissueReason(server: X509Certificate | null, ca: X509Certificate, wanted: WantedNames, now: Date = new Date()): string | null {
  if (server === null) return 'no certificate yet';
  if (!server.verify(ca.publicKey)) return 'it was not signed by this CA';
  if (new Date(server.validFrom).getTime() > now.getTime()) return 'it is not valid yet';
  if (new Date(server.validTo).getTime() - now.getTime() < RENEW_BEFORE_DAYS * MS_PER_DAY) return 'it expires soon';
  const names = namesOf(server);
  if (!sameList(names.ips, wanted.ips) || !sameList(names.dns, wanted.dns)) return 'the LAN addresses or the host name changed';
  return null;
}

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function parseCert(pem: string | null): X509Certificate | null {
  if (pem === null) return null;
  try {
    return new X509Certificate(pem);
  } catch {
    return null;
  }
}

const addYears = (from: Date, years: number): Date => {
  const to = new Date(from);
  to.setFullYear(to.getFullYear() + years);
  return to;
};

async function makeCa(now: Date): Promise<{ key: string; cert: string }> {
  const pems = await generate([{ name: 'commonName', value: 'LocalMind Local CA' }], {
    keySize: KEY_SIZE,
    algorithm: 'sha256',
    notBeforeDate: now,
    notAfterDate: addYears(now, CA_VALID_YEARS),
    extensions: [
      { name: 'basicConstraints', cA: true, critical: true },
      { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    ],
  });
  return { key: pems.private, cert: pems.cert };
}

async function makeServerCert(ca: { key: string; cert: string }, wanted: WantedNames, now: Date): Promise<{ key: string; cert: string }> {
  const pems = await generate([{ name: 'commonName', value: 'LocalMind' }], {
    keySize: KEY_SIZE,
    algorithm: 'sha256',
    notBeforeDate: now,
    notAfterDate: new Date(now.getTime() + SERVER_VALID_DAYS * MS_PER_DAY),
    ca,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames: altNamesOf(wanted) },
    ],
  });
  return { key: pems.private, cert: pems.cert };
}

/**
 * Makes the local CA once (10 years) and a server certificate that it signs. The CA key stays in `dir`.
 * The server certificate is made again when the LAN addresses or the host name change, or when it nears its end.
 */
export async function ensureTls(dir: string, addresses: string[] = lanAddresses(), hostname: string = os.hostname(), now: Date = new Date()): Promise<TlsMaterial> {
  const read = (name: string): Promise<string | null> => readIfPresent(path.join(dir, name));
  const [caCertPem, caKey, serverCertPem, serverKey] = await Promise.all([read(CA_CERT_FILE), read(CA_KEY_FILE), read(SERVER_CERT_FILE), read(SERVER_KEY_FILE)]);
  await mkdir(dir, { recursive: true, mode: 0o700 });

  let ca = parseCert(caCertPem);
  let caPems = ca !== null && caCertPem !== null && caKey !== null ? { key: caKey, cert: caCertPem } : null;
  const caExpired = ca !== null && new Date(ca.validTo).getTime() - now.getTime() < RENEW_BEFORE_DAYS * MS_PER_DAY;
  if (caPems === null || ca === null || caExpired) {
    caPems = await makeCa(now);
    ca = new X509Certificate(caPems.cert);
    await writeFile(path.join(dir, CA_KEY_FILE), caPems.key, { mode: 0o600 });
    await writeFile(path.join(dir, CA_CERT_FILE), caPems.cert);
  }

  // An older start may have left the key with wider rights. Windows has no POSIX modes, so errors are ignored.
  await chmod(path.join(dir, CA_KEY_FILE), 0o600).catch(() => undefined);

  const wanted = wantedNames(addresses, hostname);
  const server = serverKey === null ? null : parseCert(serverCertPem);
  if (server !== null && serverCertPem !== null && serverKey !== null && reissueReason(server, ca, wanted, now) === null) {
    return { key: serverKey, cert: serverCertPem, caCert: caPems.cert };
  }
  const issued = await makeServerCert(caPems, wanted, now);
  await writeFile(path.join(dir, SERVER_KEY_FILE), issued.key, { mode: 0o600 });
  await writeFile(path.join(dir, SERVER_CERT_FILE), issued.cert);
  return { ...issued, caCert: caPems.cert };
}
