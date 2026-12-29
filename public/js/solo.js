// The TV's side of a game without a server. It listens to the host's tab.

export const CHANNEL = 'macha-money';
export const HOST_LOCK = 'macha-money:host';
export const TV_LOCK = 'macha-money:tv:';

export function followHere({ hello, onView, onLine }) {
  const channel = new BroadcastChannel(CHANNEL);
  const id = Math.random().toString(36).slice(2);
  let up = false;
  const say = (message) => channel.postMessage({ to: 'host', id, ...message });
  const greet = () => say({ type: 'hello', ...hello() });

  channel.onmessage = ({ data }) => {
    if (data.to !== 'tv') return;
    up = true;
    onLine(true);
    onView(data.view);
  };

  async function check() {
    const { held } = await navigator.locks.query();
    const open = held.some(({ name }) => name === HOST_LOCK);
    if (open && !up) greet();
    if (!open) {
      up = false;
      onLine(false, 'Waiting for the host screen. Open it in another window of this browser.');
    }
  }
  navigator.locks.request(TV_LOCK + id, () => {
    check();
    setInterval(check, 1000);
    return new Promise(() => {});
  });

  return { send(message) { say({ ...message, sound: message.on }); return true; } };
}
