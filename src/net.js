// Works out which address phones on the same Wi-Fi can reach.

import { networkInterfaces } from 'node:os';

const VIRTUAL = /vethernet|wsl|hyper-v|docker|virtualbox|vmware|vbox|loopback|tailscale|zerotier|vpn|tun|tap/i;
const WIFI = /wi-?fi|wlan|wireless|airport|^en0$/i;

export function lanAddresses(interfaces = networkInterfaces()) {
  const found = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || entry.address.startsWith('169.254.')) continue;
      found.push({ ip: entry.address, name, rank: VIRTUAL.test(name) ? 2 : WIFI.test(name) ? 0 : 1 });
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map(({ ip, name }) => ({ ip, name }));
}

export const isLoopback = (address = '') => address === '::1' || address.replace('::ffff:', '').startsWith('127.');
