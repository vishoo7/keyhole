# AGENTS.md

Guidance for AI coding agents and human contributors working on Keyhole.

## Never leak personal information

This is a public repository and the site is public. Bitcoin privacy is the whole point of the
project, so treat personal data as radioactive. **Nothing that identifies a person may end up in a
commit, push, pull request, issue, comment, release, CI log, deployed page, or request to any
external service.**

Never include:

- Real names, email addresses, usernames or account handles, other than the repository owner's
  public GitHub handle that is already in the repo
- Local machine details: absolute paths (`/Users/…`, `/home/…`, `C:\Users\…`), hostnames, usernames
  in temp paths, shell prompts, IP addresses, MAC addresses, Wi-Fi names
- Secrets: API keys, tokens, passwords, `.env` files, cookies, SSH keys, private registry URLs
- Bitcoin data belonging to anyone: real xpubs, descriptors, addresses, transaction ids or balances
  from a user's wallet. An xpub reveals a wallet's entire history. Tests, docs, screenshots and
  examples use only public test vectors (the BIP84 `abandon … about` keys already in the repo)
- Screenshots, recordings or logs that show any of the above, including browser tabs, bookmarks,
  notifications or the terminal prompt

Before every commit and push:

1. Check the commit identity. Use the GitHub noreply address, never a personal email:
   `git config user.email` should end in `@users.noreply.github.com`.
2. Review exactly what is staged: `git diff --cached`. Don't commit generated or local files
   (`dist/`, `node_modules/`, `.env*`, editor and OS files, `.claude/settings.local.json`).
3. Scan the staged changes for leaks, for example:

   ```bash
   git diff --cached | grep -nEi '/Users/|/home/|C:\\Users|@gmail|@icloud|@proton|BEGIN [A-Z ]*PRIVATE KEY|(api|secret)[_-]?key|token=|password'
   ```

   Also check that `package-lock.json` only resolves from `https://registry.npmjs.org`.
4. Write commit messages, PR descriptions and issues without personal details, local paths or
   pasted terminal output that contains them.

If something personal was already committed, **do not push**. Rewrite the local history first. If
it was already pushed, stop and tell the maintainer: removing it from GitHub requires a force push
and possibly rotating secrets, which is the maintainer's decision.

The app itself follows the same rule: it must never send a key, address or anything else to a
service the user did not choose. No analytics, trackers, external fonts or CDNs.

## Project at a glance

Keyhole is a client-side React app. It derives addresses from an extended public key and looks up
their history on a mempool/Esplora REST API or an Electrum server, to find reused addresses and
funded addresses whose public key is already on-chain.

- `src/lib/xpub.ts`: parses xpub/ypub/zpub/tpub/… (SLIP-132) and descriptors; rejects private keys
- `src/lib/addresses.ts`: parses pasted addresses, which are checked without a key or gap limit
- `src/lib/derive.ts`: address, script and script-hash derivation for every script type
- `src/lib/backends/`: `esplora.ts` (REST, adaptive concurrency and backoff), `electrum.ts`
  (JSON-RPC over WebSocket), `limiter.ts`
- `src/lib/scanner.ts`: per-path gap-limit scanning with resumable state
- `src/lib/analysis.ts`: risk rules (danger / latent / reused / clean)
- `src/lib/report.ts`: summary and Markdown/CSV/JSON export
- `src/state/`: zustand stores (`settings.ts` is persisted to localStorage, `scan.ts` drives scans)
- `src/components/`: UI, built with Base UI primitives
- `server/electrumBridge.ts`: same-origin WebSocket→TCP/TLS bridge for the dev and preview servers.
  It does not exist on GitHub Pages, where `VITE_ELECTRUM_BRIDGE=off` limits Electrum to `wss://`

## Commands

```bash
npm install
npm run dev          # http://localhost:5199
npm run typecheck
npm test             # unit tests, no network
npm run build
LIVE=1 npx vitest run test/scan.live.test.ts   # optional end-to-end scans against public servers
```

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and pull request.
Pushes to `main` deploy to GitHub Pages (`.github/workflows/pages.yml`). That workflow also rebuilds
daily to refresh the GitHub star count, which it reads at build time (`VITE_GITHUB_STARS`) so the page
itself never calls the GitHub API.

## Conventions

- TypeScript strict. Keep Bitcoin logic in `src/lib` free of React so it stays unit-testable.
- Add or update tests in `test/` for any change to derivation, parsing, analysis or scanning.
  Derivation changes must keep the BIP44/49/84/86 vectors passing.
- Live tests must stay behind `LIVE=1`; CI never hits public Bitcoin servers.
- Be gentle with public servers: keep request concurrency low and respect rate limits.
- UI follows Emil Kowalski's design guidelines: ease-out curves, UI animations of 300ms or less,
  exits faster than entrances, `scale(0.97)` on press, tabular numbers, hover effects only on
  hover-capable devices, `prefers-reduced-motion` respected, no layout shift.
- Layout: use grid with `minmax(0, 1fr)` columns, let text wrap rather than overflow, and check
  narrow (375px) and wide viewports. Overlays sit above the app's own stacking context
  (`#root { isolation: isolate }`).
- Never handle private keys or seeds. The app is read-only by design.
