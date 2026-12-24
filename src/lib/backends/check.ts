import { NETWORKS, networkForGenesis, type NetworkId } from '../networks';
import { BackendError, type Backend } from './types';

export interface ServerCheck {
  /** current block height */
  tip: number;
  /** false when the server can't say which chain it follows */
  networkVerified: boolean;
}

/** Connects and makes sure the server is on the selected network. Every scan starts with this. */
export async function checkServer(backend: Backend, network: NetworkId, signal: AbortSignal): Promise<ServerCheck> {
  const tip = await backend.init(signal);
  const genesis = await backend.genesis(signal);
  const expected = NETWORKS[network];
  if (genesis && genesis !== expected.genesis) {
    const other = networkForGenesis(genesis);
    throw new BackendError(
      `${backend.label} is a ${other ? other.label : 'different-network'} server, but the scan is set to ${expected.label}. Pick a ${expected.label} server in settings.`,
    );
  }
  return { tip, networkVerified: genesis !== null };
}

/**
 * One-off check for the settings dialog. Looks up no address. Gives up after `timeoutMs`, since a
 * server with the wrong TLS setting may accept the connection and never answer. Closes the backend.
 */
export async function testServer(
  backend: Backend,
  network: NetworkId,
  signal: AbortSignal,
  timeoutMs = 30_000,
): Promise<ServerCheck> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort = () => {};
  const gaveUp = new Promise<never>((_, reject) => {
    onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(
      () => reject(new BackendError(`No answer from ${backend.label} after ${Math.round(timeoutMs / 1000)} seconds`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([gaveUp, checkServer(backend, network, controller.signal)]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
    controller.abort();
    backend.close();
  }
}
