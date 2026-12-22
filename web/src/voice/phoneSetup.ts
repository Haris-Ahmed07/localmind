/** Lower is better. A home Wi-Fi address comes first. Docker and VPN addresses come last. */
function rank(address: string): number {
  if (address.startsWith('192.168.')) return 0;
  if (address.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return address.startsWith('172.17.') ? 4 : 2;
  return 3;
}

/** The addresses sorted so that the likely Wi-Fi address is first. The page address wins when it is one of them. */
export function sortAddresses(addresses: string[], current: string): string[] {
  const unique = [...new Set(addresses)];
  return unique.sort((a, b) => (a === current ? -1 : b === current ? 1 : rank(a) - rank(b)));
}

export interface PhoneLinks {
  /** The CA certificate the phone installs. */
  ca: string;
  /** The secure page. Null when HTTPS is off. */
  secure: string | null;
}

export function phoneLinks(address: string, httpPort: number, httpsPort: number | null): PhoneLinks {
  return {
    ca: `http://${address}:${httpPort}/ca.crt`,
    secure: httpsPort === null ? null : `https://${address}:${httpsPort}`,
  };
}
