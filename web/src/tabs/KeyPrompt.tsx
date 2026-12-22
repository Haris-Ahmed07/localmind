import { useState, type FormEvent } from 'react';
import { Modal } from '../components.js';
import { saveApiKey } from '../lib/api.js';

export function KeyPrompt({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState('');
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    saveApiKey(key.trim());
    onSaved();
  };
  return (
    <Modal title="API key required">
      <form onSubmit={submit} className="stack">
        <p>This server needs an API key. The browser stores it in localStorage.</p>
        <input type="password" autoFocus value={key} onChange={(e) => setKey(e.target.value)} placeholder="API key" />
        <button className="primary" disabled={key.trim() === ''}>
          Save key
        </button>
      </form>
    </Modal>
  );
}
