const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Windows cannot create these file names, with any extension ("con.json" too). */
export function isWindowsReservedName(fileName: string): boolean {
  return RESERVED.test((fileName.split('.')[0] ?? '').trimEnd());
}
