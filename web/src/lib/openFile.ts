import { apiFetch } from './api.js';

const REVOKE_DELAY_MS = 60_000;

export const isPdfName = (name: string): boolean => name.toLowerCase().endsWith('.pdf');

function download(url: string, name: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}

/**
 * Opens a stored file. A PDF opens in a new tab. Other files download.
 * Call it straight from the click handler: the tab must open before the first await, or the browser blocks it.
 * Returns true when the browser blocked the tab and the file was downloaded instead.
 */
export async function openStoredFile(path: string, name: string): Promise<boolean> {
  const pdf = isPdfName(name);
  const tab = pdf ? window.open('about:blank', '_blank') : null;
  if (tab) tab.opener = null; // The tab must not reach back to this page.
  let url: string;
  try {
    const response = await apiFetch(path);
    url = URL.createObjectURL(await response.blob());
  } catch (reason) {
    tab?.close();
    throw reason;
  }
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  if (tab) {
    tab.location.href = url;
    return false;
  }
  download(url, name);
  return pdf;
}
