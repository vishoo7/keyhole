# Keyhole

**Check your Bitcoin wallet for address reuse and exposed public keys.**

**→ [vishoo7.github.io/keyhole](https://vishoo7.github.io/keyhole/)**

> This is a fork of [callebtc/keyhole](https://github.com/callebtc/keyhole) that explains the risks in
> plainer terms: what an address and a coin are, why spending (not receiving) reveals a key, and what to
> do about it.

Paste an extended public key. Keyhole derives addresses for every common script type, checks which
ones were ever used, and flags the coins that sit behind a public key that is already on-chain.
It runs entirely in your browser and never asks for private keys or seeds.

## Why it matters

Bitcoin signatures rely on elliptic-curve cryptography. A large enough quantum computer could work
out a private key from its public key and spend the coins behind it. Coins are safe from that only
while their public key stays hidden. Keyhole finds the ones where it no longer is.

### An address holds coins, not a balance

Every payment to an address is a separate coin (a UTXO). Your wallet adds them up and shows a
balance, but the address really holds a set of coins, and each coin is spent whole. Whatever doesn't
go to the payee comes back as change, which wallets such as Sparrow, Electrum and Bitcoin Core send
to a new change address, not back to the old one.

Most addresses (`1…`, `3…`, `bc1q…`) commit only to a *hash* of the public key. Receiving never
reveals the key. The first spend from the address does, and from then on it covers every coin still
at that address and every coin that arrives later:

```
Address A (bc1q…)   key hidden          Address A           key PUBLIC
┌────────────────────────┐              ┌────────────────────────┐
│ (0.10 Mon) (0.20 Fri)  │  ── spend ─► │  ( spent ) (0.20 Fri)  │  ← 0.20 exposed
└────────────────────────┘  the 0.10    └────────────────────────┘
                            coin only
                            (payment + change to a NEW address)
```

So the risk is **coins at an address after its first spend**. That happens in two ways:

- **A partial spend.** The address was paid more than once and a spend used only some of its coins.
- **A payment after a spend.** Someone pays an address you have already spent from, such as an old
  exchange payout address or a donation address.

Both need address reuse. An address paid once holds one coin, and after its one spend it is empty.
Receiving several times to an address you have never spent from costs privacy, since it links those
payments, but its key is still hidden.

Taproot (`bc1p…`) and bare P2PK are different: the key is part of the output, so every coin is
exposed from the moment it arrives.

| Key becomes public | Script types |
| --- | --- |
| As soon as coins arrive | P2PK (bare pay-to-pubkey), P2TR (Taproot, which contains a tweaked key) |
| With the first spend | P2PKH, P2SH-P2WPKH, P2WPKH |

### What to do

1. **Move coins off exposed addresses** to a fresh address that has never been spent from, of a
   hashed type such as native SegWit (`bc1q…`). The move reveals nothing new: the key is already public.
2. **Spend all of an address's coins together.** Use your wallet's coin control. In Sparrow, open
   the UTXOs tab and select every coin of that address for the same transaction.
3. **Retire addresses once they have been spent from.** Replace them wherever they are saved or
   posted, so nobody pays them again.
4. **Use a new address for every payment.** Most wallets do this for you.

Keyhole marks every address that ever held funds:

| Status | Meaning |
| --- | --- |
| **In danger** | Still funded, and its public key is already on-chain (spent from, P2PK, or Taproot) |
| **Reused · funded** | Received several times and still funded; the next spend reveals the key for what's left |
| **Reused · empty** | Received more than once, now empty; its key is on-chain, so anything sent to it again is exposed |
| **Clean** | Received once (if spent, its key is on-chain: don't receive to it again) |

For every exposed address you can copy the public key. When a scan finishes, a report opens, and you
can export it as Markdown, CSV or JSON.

## Features

- **Multisig:** paste the wallet's descriptor, such as `wsh(sortedmulti(2,[fp/48h/0h/0h/2h]xpub…/<0;1>/*,…))`.
  Supports `wsh(…)`, `sh(wsh(…))` and `sh(…)` with `multi` or `sortedmulti`, up to 15 keys. Every address
  is built from all cosigner keys; a spend reveals all of them, so each exposed address lists every
  cosigner key. In Sparrow the descriptor is on the wallet's Settings tab. A single `Zpub` or cosigner
  xpub can't find a multisig wallet's addresses. Taproot multisig is not supported yet.
- **Addresses:** paste one address or a list (up to 500) to check just those, for paper wallets or an
  address you've shared. The rest of the wallet isn't covered, and an address doesn't say which public
  key is behind it, so the same key exposed through another address type is missed. For a `3…` or long
  `bc1q…` address, whether it is multisig isn't known until it is spent from.
- **Keys:** xpub, ypub, zpub, tpub, upub, vpub (SLIP-132), and single-key descriptors with key origin
  such as `wpkh([fp/84h/0h/0h]xpub…/0/*)`. Private keys are rejected.
- **Script types:** P2WPKH (BIP84), P2TR (BIP86), P2SH-P2WPKH (BIP49), P2PKH (BIP44), bare P2PK, plus
  optional uncompressed P2PKH / P2PK for very old wallets. Every type is derived from the same keys,
  so coins sent to any format are found.
- **Paths and gap limit:** `0/*` (receive) and `1/*` (change) by default. A path stops after 10
  unused addresses in a row. **Keep scanning** raises the gap (up to 500) or adds paths (`*`, `2/*`,
  `0/0/*` sub-wallets, or any custom template) and resumes where each path stopped.
- **Networks:** Mainnet, Testnet3, Testnet4, Signet, Mutinynet, Regtest. Every scan checks the
  server's genesis block, so a server on the wrong network is reported instead of looking like an
  empty wallet.
- **Backends:** mempool.space / Esplora REST, or Electrum (see below). Lookups go by script hash,
  so bare P2PK outputs are found too.

## Privacy

Your key never leaves the browser, but **every derived address is sent to the server you choose**.
That server can see that the addresses belong together, which reveals your wallet's history and
balance, and it sees the IP address the requests come from. Before a mainnet scan, Keyhole asks you
to confirm that you understand this.

- Use a **VPN or Tor** while scanning. Your IP address can often be linked to your real identity.
- Best: point Keyhole at **your own** mempool or Electrum server (Umbrel, Start9, your own node).
  See [Your own node](#your-own-node-umbrel-or-start9).

## Backends

**mempool.space / Esplora.** Any mempool or Esplora REST API that allows browser requests (CORS),
for example `https://mempool.space/api`, `https://blockstream.info/api`, or your own instance.
Public servers rate-limit hard, so Keyhole backs off and adapts its parallelism automatically. Keep
"Parallel requests" at 2–3 for mempool.space.

**Electrum.** Much faster than public REST APIs. Browsers can't open TCP sockets, so:

- On the **hosted site** (GitHub Pages) only servers that speak Electrum over WebSocket work,
  entered as a `wss://host:port` address (for example `wss://blackie.c3-soft.com:57004`).
- When you **run Keyhole yourself**, the dev and preview servers include a small same-origin
  WebSocket→TCP/TLS bridge, so any `host:port` Electrum server works, including your own node.

### Tor (when running locally)

When you run Keyhole yourself, its local server, not your browser, connects to Electrum servers. It
can do that through Tor, so the server never sees your IP address. `.onion` addresses always go
through Tor; `KEYHOLE_TOR=1` sends every Electrum server through it. The page itself can be open in
any browser.

The server needs to know where Tor's proxy is, and that depends on which Tor you run:

| You run | Proxy | Start Keyhole with |
| --- | --- | --- |
| The Tor service (`brew install tor`) | `127.0.0.1:9050`, always on | `KEYHOLE_TOR=1 npm run dev` |
| Tor Browser | `127.0.0.1:9150`, only while it's open | `KEYHOLE_TOR=1 KEYHOLE_TOR_PROXY=127.0.0.1:9150 npm run dev` |
| Sparrow, connected to an `.onion` server | usually `127.0.0.1:9050` (its built-in Tor), only while Sparrow is open | `KEYHOLE_TOR=1 npm run dev` |

On macOS, `start-keyhole.command` does this for you: double-click it, and it uses whichever Tor is
running (Tor Browser first, then 9050), routes every Electrum server through it, and opens Keyhole
in your browser. It needs Node.js 22.12 or newer.

This only covers Electrum. The hosted site has no local server; to use Tor there, or for mempool /
Esplora lookups, open Keyhole in Tor Browser.

### Your own node: Umbrel or Start9

The best setup: your own node answers the lookups, so no outside server learns your addresses.
Umbrel and Start9 both run **electrs**, which speaks plain TCP on port **50001** with no SSL.

The hosted site can't reach it, because browsers can't open TCP connections. Run Keyhole on your
computer instead (see [Run it yourself](#run-it-yourself)).

1. **Find your node's address.**
   - **Umbrel:** open the Electrs app. It shows a Tor address (a long `….onion` name) and port
     `50001`. On the same home network you can also use `umbrel.local`.
   - **Start9:** open the electrs service and find its Tor address (`….onion`) under its
     interfaces or properties. The port is `50001`.
2. **For a `.onion` address, start Tor.** Either open Tor Browser and keep it open, or run the Tor
   service (`brew install tor && brew services start tor` on macOS). Skip this for `umbrel.local`.
3. **Start Keyhole.** On macOS, double-click `start-keyhole.command`: it finds whichever Tor is
   running and opens Keyhole. Otherwise see [Tor](#tor-when-running-locally) above for the command.
4. **Open http://localhost:5199 → Settings → Electrum**, and enter the address exactly as the node
   shows it, plus the port, with **no prefix** and **TLS off**:

   | Node | Server | TLS |
   | --- | --- | --- |
   | Umbrel or Start9, over Tor | `youraddress.onion:50001` | off |
   | Umbrel, same home network | `umbrel.local:50001` | off |

   Don't type `tcp://`, `http://` or `wss://` in front. (`tcp://` and `ssl://` are accepted and set
   TLS for you, but `wss://` is a different protocol that electrs doesn't speak.) With TLS on, a
   port-50001 electrs server won't answer.

**Test connection** in Settings checks the server and its network without looking up any address.
**Save this server** keeps an address, such as your node's `.onion`, so you can switch between servers.
Saved servers stay in this browser's local storage, unencrypted, and are never sent anywhere. **Reset to
defaults** keeps them; use **Remove** to delete one.

If the scan fails at once with "Tor proxy 127.0.0.1:9050", Tor isn't running, or you're using Tor
Browser without `KEYHOLE_TOR_PROXY=127.0.0.1:9150`. Connections over Tor take a few seconds to
open, so the first lookups are slow.

Public Electrum servers that were checked to work when running locally:

| Network | Servers |
| --- | --- |
| Mainnet | `electrum.blockstream.info:50002`, `electrum.emzy.de:50002`, `fulcrum.sethforprivacy.com:50002`, `bitcoin.lu.ke:50002`, `electrum.bitaroo.net:50002`, `wss://blackie.c3-soft.com:57004` |
| Testnet3 | `electrum.blockstream.info:60002`, `testnet.aranguren.org:51002`, `blackie.c3-soft.com:57006` |
| Testnet4 | `mempool.space:40002` |
| Signet | `mempool.space:60602` |
| Mutinynet | `electrum.mutinynet.com:50002` |

## Run it yourself

Requires Node.js 22.12 or newer (CI uses Node 24).

```bash
git clone https://github.com/vishoo7/keyhole.git
cd keyhole
npm install
npm run dev        # http://localhost:5199, with the Electrum bridge
```

On macOS you can double-click `start-keyhole.command` instead: it installs dependencies on first
run, starts Keyhole with Electrum over Tor, and opens it.

Production build with the bridge: `npm run build && npm run preview`.

To build the static site the way GitHub Pages does (no bridge, served under `/keyhole/`):

```bash
VITE_ELECTRUM_BRIDGE=off BASE_PATH=/keyhole/ npm run build
```

## Tests

```bash
npm run typecheck
npm test                                       # derivation vectors, parsing, risk rules, gap/resume logic
LIVE=1 npx vitest run test/scan.live.test.ts   # end-to-end scans against public servers on every network
```

Live tests hit public servers and are skipped unless `LIVE=1` is set.

## Project

- `src/lib`: key parsing, derivation, backends, scanner and report logic (no React)
- `src/state`: zustand stores for settings and the running scan
- `src/components`: UI
- `server/electrumBridge.ts`: the WebSocket→TCP bridge used by the dev and preview servers
- `.github/workflows`: CI on every push and pull request; deploy to GitHub Pages from `main`

Contributors and coding agents: read [AGENTS.md](AGENTS.md) first.

## License

[MIT](LICENSE)
