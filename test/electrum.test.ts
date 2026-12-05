import { describe, expect, it } from 'vitest';
import { parseElectrumServer } from '../src/lib/backends/electrum';

const onion = 'abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrstuv.onion';

describe('Electrum server addresses', () => {
  it('takes host:port as shown by Umbrel and Start9, with the TLS toggle', () => {
    expect(parseElectrumServer(`${onion}:50001`, false)).toEqual({ host: onion, port: '50001', tls: false });
    expect(parseElectrumServer(' umbrel.local:50001 ', false)).toEqual({ host: 'umbrel.local', port: '50001', tls: false });
    expect(parseElectrumServer('electrum.blockstream.info:50002', true).tls).toBe(true);
  });
  it('lets a tcp:// or ssl:// prefix set TLS', () => {
    expect(parseElectrumServer(`tcp://${onion}:50001`, true)).toEqual({ host: onion, port: '50001', tls: false });
    expect(parseElectrumServer('ssl://electrum.emzy.de:50002/', false)).toEqual({ host: 'electrum.emzy.de', port: '50002', tls: true });
    expect(parseElectrumServer('TLS://electrum.emzy.de:50002', false).tls).toBe(true);
  });
  it("accepts Electrum's :t and :s suffixes", () => {
    expect(parseElectrumServer('umbrel.local:50001:t', true)).toEqual({ host: 'umbrel.local', port: '50001', tls: false });
    expect(parseElectrumServer('electrum.emzy.de:50002:s', false).tls).toBe(true);
  });
  it('handles IPv4 and bracketed IPv6', () => {
    expect(parseElectrumServer('192.168.1.20:50001', false).host).toBe('192.168.1.20');
    expect(parseElectrumServer('[fe80::1]:50001', false).host).toBe('fe80::1');
  });
  it('rejects anything else with a hint', () => {
    expect(() => parseElectrumServer(onion, false)).toThrow(/host:port/);
    expect(() => parseElectrumServer('http://umbrel.local:50001', false)).toThrow(/host:port/);
  });
});
