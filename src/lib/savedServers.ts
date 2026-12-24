import { parseElectrumServer, type ElectrumTarget } from './backends/electrum';
import { isDirectElectrum } from './networks';

/** Identifies a server however it was typed (tcp:// prefix, :t suffix, capitals); null if it isn't a valid address. */
export function serverKey(t: ElectrumTarget): string | null {
  if (isDirectElectrum(t.server)) {
    try {
      return new URL(t.server.trim()).href;
    } catch {
      return null;
    }
  }
  try {
    const { host, port, tls } = parseElectrumServer(t.server, t.tls);
    return `${tls ? 'ssl' : 'tcp'}://${host.toLowerCase()}:${port}`;
  } catch {
    return null;
  }
}

/** Adds a server the user chose to keep. Invalid addresses and ones already in the list change nothing. */
export function addServer(list: ElectrumTarget[], t: ElectrumTarget): ElectrumTarget[] {
  const key = serverKey(t);
  if (!key || list.some((s) => serverKey(s) === key)) return list;
  return [...list, { server: t.server.trim(), tls: t.tls }];
}

export function removeServer(list: ElectrumTarget[], t: ElectrumTarget): ElectrumTarget[] {
  const key = serverKey(t);
  return list.filter((s) => serverKey(s) !== key);
}

export function serverTitle(server: string): string {
  if (/\.onion(:|\/|$)/i.test(server)) return 'Over Tor';
  if (/\.local(:|\/|$)/i.test(server)) return 'Local network';
  return 'Your server';
}
