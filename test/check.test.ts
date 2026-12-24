import { describe, expect, it, vi } from 'vitest';
import { checkServer, testServer } from '../src/lib/backends/check';
import type { Backend } from '../src/lib/backends/types';
import { NETWORKS } from '../src/lib/networks';

function fake(over: Partial<Backend> = {}): Backend {
  return {
    kind: 'electrum',
    label: 'example:50001',
    init: async () => 900_000,
    genesis: async () => NETWORKS.mainnet.genesis,
    stats: () => Promise.reject(new Error('must not look up addresses')),
    history: () => Promise.reject(new Error('must not look up addresses')),
    close: vi.fn(),
    ...over,
  };
}
const never = () => new Promise<never>(() => {});
const live = () => new AbortController().signal;

describe('server check', () => {
  it('returns the block height of a server on the right network, and closes it after a test', async () => {
    const b = fake();
    expect(await testServer(b, 'mainnet', live())).toEqual({ tip: 900_000, networkVerified: true });
    expect(b.close).toHaveBeenCalledOnce();
  });
  it('names the network when the server is on another one', async () => {
    const b = fake({ genesis: async () => NETWORKS.testnet4.genesis });
    await expect(checkServer(b, 'mainnet', live())).rejects.toThrow(/is a Testnet4 server.*set to Mainnet/);
  });
  it("says so when the server can't tell its network", async () => {
    const r = await checkServer(fake({ genesis: async () => null }), 'mainnet', live());
    expect(r.networkVerified).toBe(false);
  });
  it('passes on connection errors and still closes', async () => {
    const b = fake({ init: () => Promise.reject(new Error('refused')) });
    await expect(testServer(b, 'mainnet', live())).rejects.toThrow('refused');
    expect(b.close).toHaveBeenCalledOnce();
  });
  it('gives up on a server that never answers', async () => {
    const b = fake({ init: never });
    await expect(testServer(b, 'mainnet', live(), 20)).rejects.toThrow(/No answer from example:50001/);
    expect(b.close).toHaveBeenCalledOnce();
  });
  it('stops when aborted', async () => {
    const c = new AbortController();
    const b = fake({ init: never });
    const p = testServer(b, 'mainnet', c.signal);
    c.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(b.close).toHaveBeenCalledOnce();
  });
});
