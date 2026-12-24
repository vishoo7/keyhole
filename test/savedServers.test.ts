import { describe, expect, it } from 'vitest';
import { addServer, removeServer, serverKey, serverTitle } from '../src/lib/savedServers';

const onion = { server: 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrstuv.onion:50001', tls: false };
const local = { server: 'umbrel.local:50001', tls: false };

describe('saved servers', () => {
  it('keeps several servers and trims them', () => {
    expect(addServer(addServer([], onion), { ...local, server: ' umbrel.local:50001 ' })).toEqual([onion, local]);
  });
  it('does not save the same server twice, however it is typed', () => {
    const list = [local];
    expect(addServer(list, { server: 'tcp://Umbrel.local:50001', tls: true })).toBe(list);
    expect(addServer(list, { server: 'umbrel.local:50001:t', tls: true })).toBe(list);
    expect(addServer(list, { ...local, tls: true })).toHaveLength(2);
  });
  it('ignores invalid addresses', () => {
    for (const server of ['', 'umbrel.local', 'http://umbrel.local:50001', 'wss://']) {
      expect(serverKey({ server, tls: false })).toBeNull();
      expect(addServer([], { server, tls: false })).toEqual([]);
    }
  });
  it('accepts WebSocket servers', () => {
    expect(addServer([], { server: 'wss://example.com:50004', tls: true })).toHaveLength(1);
  });
  it('removes only the chosen server', () => {
    expect(removeServer([onion, local], local)).toEqual([onion]);
  });
  it('labels Tor and local servers', () => {
    expect([onion.server, local.server, 'example.com:50002'].map(serverTitle)).toEqual(['Over Tor', 'Local network', 'Your server']);
  });
});
