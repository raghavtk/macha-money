// The line to the game. With a server it redials by itself, so a phone that slept or a
// server that restarted needs no help from a person. Without one, the host's tab is the game.

import { SERVER } from './mode.js';
import { followHere } from './solo.js';

const SILENCE = 8000;

export function connect(options) {
  if (SERVER) return dialServer(options);
  if (options.hello().role !== 'host') return followHere(options);
  let line = null;
  import('./solo-host.js').then(({ runHere }) => { line = runHere(options); });
  return { send: (message) => Boolean(line?.send(message)) };
}

function dialServer({ hello, onView, onRefused = () => {}, onDenied = () => {}, onLine = () => {} }) {
  let socket;
  let heard = 0;
  let wait = 250;
  let redial;
  let closed = false;

  function dial() {
    clearTimeout(redial);
    if (closed) return;
    socket = new WebSocket(`ws${location.protocol === 'https:' ? 's' : ''}://${location.host}/ws`);
    const mine = socket;
    heard = Date.now();
    mine.onopen = () => {
      wait = 250;
      mine.send(JSON.stringify({ type: 'hello', ...hello() }));
    };
    mine.onmessage = ({ data }) => {
      if (mine !== socket) return;
      heard = Date.now();
      const message = JSON.parse(data);
      if (message.type === 'beat') mine.send('{"type":"beat"}');
      if (message.type === 'view') {
        onLine(true);
        onView(message.view);
      }
      if (message.type === 'refused') onRefused(message.message);
      if (message.type === 'denied') {
        closed = true;
        mine.close();
        onDenied(message, () => { closed = false; dial(); });
      }
    };
    mine.onclose = () => {
      if (mine !== socket || closed) return;
      onLine(false);
      redial = setTimeout(dial, wait);
      wait = Math.min(wait * 1.6, 1500);
    };
  }

  const check = () => {
    if (closed) return;
    const quiet = Date.now() - heard > SILENCE;
    if (socket.readyState === WebSocket.OPEN && !quiet) return;
    if (socket.readyState === WebSocket.CONNECTING && !quiet) return;
    if (quiet && socket.readyState !== WebSocket.CLOSED) {
      const old = socket;
      onLine(false);
      dial();
      old.close();
    }
  };
  setInterval(check, 1500);
  // A phone that was just unlocked should not wait for its turn to redial.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || closed) return;
    if (socket.readyState === WebSocket.CLOSED) dial();
    else check();
  });
  addEventListener('online', check);

  dial();
  return {
    send(message) {
      if (socket.readyState !== WebSocket.OPEN) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
  };
}
