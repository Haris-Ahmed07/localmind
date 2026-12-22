import os from 'node:os';

/** Private LAN addresses first, because those are the ones other devices can reach. */
export function lanAddresses(): string[] {
  const addresses: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
    }
  }
  const isPrivate = (ip: string): boolean => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return addresses.sort((a, b) => Number(isPrivate(b)) - Number(isPrivate(a)));
}
