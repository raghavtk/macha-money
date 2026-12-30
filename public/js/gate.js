// Asks for a code before a screen opens. Only the game on the internet does this.

import { h } from './dom.js';

let gate = null;

export function closeGate() {
  gate?.remove();
  gate = null;
}

export function askForCode({ title, text, secret, message, onCode }) {
  closeGate();
  const input = h('input', { type: secret ? 'password' : 'text', 'aria-label': 'Code', autocomplete: secret ? 'current-password' : 'off', autocapitalize: secret ? 'off' : 'characters', spellcheck: 'false' });
  gate = h('form', { class: 'gate' }, h('h1', {}, title), h('p', {}, text), input, message && h('p', { class: 'why', role: 'alert' }, message), h('button', {}, 'Continue'));
  gate.addEventListener('submit', (event) => {
    event.preventDefault();
    if (input.value.trim()) onCode(input.value.trim());
  });
  document.body.append(gate);
  input.focus();
}
