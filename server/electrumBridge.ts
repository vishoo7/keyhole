import net from 'node:net';
import tls from 'node:tls';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Plugin } from 'vite';

/**
 * Browsers cannot speak raw TCP, so this bridges a WebSocket at /electrum to an Electrum
 * server's TCP or TLS port. One JSON-RPC message per WebSocket frame <-> one line on TCP.
 *
 * Only same-origin pages may use the bridge, so other websites can't turn it into an open proxy.
 */
export function attachElectrumBridge(server: Server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/electrum') return; // let Vite's HMR socket through

    const origin = req.headers.origin;
    const host = req.headers.host;
    if (!origin || !host || new URL(origin).host !== host) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const target = url.searchParams.get('host') ?? '';
    const port = Number(url.searchParams.get('port'));
    const useTls = url.searchParams.get('tls') === '1';
    if (!/^[a-zA-Z0-9.\-:]+$/.test(target) || !(port > 0 && port < 65536)) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => bridge(ws, target, port, useTls));
  });
}

/**
 * Tor support. `.onion` hosts always go through the SOCKS5 proxy; set KEYHOLE_TOR=1 to send every
 * host through it. The proxy defaults to Tor's 127.0.0.1:9050 (KEYHOLE_TOR_PROXY=host:port).
 */
const TOR_PROXY = (() => {
  const [h, p] = (process.env.KEYHOLE_TOR_PROXY ?? '127.0.0.1:9050').split(':');
  return { host: h || '127.0.0.1', port: Number(p) || 9050 };
})();
const TOR_ALL = process.env.KEYHOLE_TOR === '1';

function useTor(host: string) {
  return TOR_ALL || host.toLowerCase().endsWith('.onion');
}

/** Opens a TCP stream to host:port through a SOCKS5 proxy (no auth; hostname resolved by the proxy). */
function socks5Connect(host: string, port: number, cb: (err: Error | null, sock?: net.Socket) => void) {
  const sock = net.connect(TOR_PROXY);
  let stage = 0;
  let buf = Buffer.alloc(0);
  const fail = (msg: string) => {
    sock.destroy();
    cb(new Error(msg));
  };
  sock.setTimeout(60_000, () => fail(`Tor: timed out reaching ${host}:${port}`));
  sock.once('error', (e) => fail(`Tor proxy ${TOR_PROXY.host}:${TOR_PROXY.port}: ${e.message}`));
  sock.on('connect', () => sock.write(Buffer.from([0x05, 0x01, 0x00])));
  const onData = (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    if (stage === 0) {
      if (buf.length < 2) return;
      if (buf[0] !== 0x05 || buf[1] !== 0x00) return fail('Tor proxy refused the SOCKS5 handshake');
      buf = buf.subarray(2);
      stage = 1;
      const name = Buffer.from(host, 'utf8');
      const req = Buffer.alloc(7 + name.length);
      req.set([0x05, 0x01, 0x00, 0x03, name.length], 0);
      name.copy(req, 5);
      req.writeUInt16BE(port, 5 + name.length);
      sock.write(req);
    }
    if (stage === 1) {
      if (buf.length < 5) return;
      if (buf[1] !== 0x00) return fail(`Tor could not reach ${host}:${port} (SOCKS error ${buf[1]})`);
      const atyp = buf[3];
      const len = atyp === 0x01 ? 10 : atyp === 0x04 ? 22 : 7 + buf[4];
      if (buf.length < len) return;
      sock.off('data', onData);
      sock.removeAllListeners('error');
      sock.setTimeout(0);
      const rest = buf.subarray(len);
      if (rest.length) sock.unshift(rest);
      cb(null, sock);
    }
  };
  sock.on('data', onData);
}

function bridge(ws: WebSocket, host: string, port: number, useTls: boolean) {
  let buf = '';
  const queued: string[] = [];
  let connected = false;
  let tcp: net.Socket | undefined;

  const fail = (err: Error) => {
    if (ws.readyState === ws.OPEN) ws.close(1011, truncate(`${host}:${port} — ${err.message}`));
  };

  const wire = (sock: net.Socket) => {
    tcp = sock;
    if (ws.readyState !== ws.OPEN) return sock.destroy();
    // Electrum servers commonly use self-signed certificates (Electrum clients pin on first use),
    // so certificate validation is not enforced here — the data is public chain data either way.
    const s = useTls
      ? tls.connect({ socket: sock, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: false })
      : sock;
    tcp = s;
    // The SOCKS socket under TLS lost its error listener after the handshake; an unhandled error
    // there would crash the dev server.
    if (s !== sock) sock.on('error', () => s.destroy());
    s.setKeepAlive(true, 30_000);
    s.setTimeout(20_000, () => s.destroy(new Error(`Timed out connecting to ${host}:${port}`)));
    const ready = () => {
      connected = true;
      s.setTimeout(0);
      for (const m of queued) s.write(m + '\n');
      queued.length = 0;
    };
    if (useTls) s.on('secureConnect', ready);
    else if (sock.connecting) s.on('connect', ready);
    else ready();
    attach(s);
  };

  if (useTor(host)) socks5Connect(host, port, (err, sock) => (err ? fail(err) : wire(sock!)));
  else wire(net.connect({ host, port }));

  ws.on('message', (data) => {
    const msg = data.toString().replace(/\n/g, '');
    if (connected && tcp) tcp.write(msg + '\n');
    else queued.push(msg);
  });
  ws.on('close', () => tcp?.destroy());
  ws.on('error', () => tcp?.destroy());

  function attach(tcp: net.Socket) {
  tcp.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line && ws.readyState === ws.OPEN) ws.send(line);
    }
  });
  tcp.on('error', (err) => {
    if (ws.readyState === ws.OPEN) ws.close(1011, truncate(`${host}:${port} — ${err.message}`));
  });
  tcp.on('close', () => {
    if (ws.readyState === ws.OPEN) ws.close(1011, truncate(`${host}:${port} closed the connection`));
  });
  }
}

/** close reasons must fit in 123 bytes */
function truncate(s: string) {
  return s.length > 120 ? s.slice(0, 117) + '...' : s;
}

export function electrumBridgePlugin(): Plugin {
  return {
    name: 'electrum-bridge',
    configureServer(server) {
      if (server.httpServer) attachElectrumBridge(server.httpServer as Server);
    },
    configurePreviewServer(server) {
      attachElectrumBridge(server.httpServer as Server);
    },
  };
}
