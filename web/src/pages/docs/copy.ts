import type { ToastOptions } from '../../ui/index.js';

/** Copies text and tells the user. The clipboard can be blocked on plain HTTP, so the error is shown. */
export async function copyWithToast(text: string, what: string, toast: (options: ToastOptions) => void): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast({ title: `${what} copied`, variant: 'success', duration: 2500 });
  } catch {
    toast({ title: 'Cannot copy', description: 'The browser blocked the clipboard. Select the text and copy it by hand.', variant: 'error' });
  }
}
