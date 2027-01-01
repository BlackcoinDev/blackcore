# Blackcoin Mobile Wallet — Architecture & Implementation Guide

Design notes for building a non-custodial Blackcoin (`BLK`) mobile wallet backed by the self-hosted `blackcore` stack.

> [!IMPORTANT]
> **Verify before assuming.** All file paths, line numbers, package versions, and config keys in this document were verified directly against `/Users/blackcoindev/Development/Blackcoin/blackcore` on branch `v11`. Re-check source files as upstream `bitcore` or Blackcoin modules evolve.

---

## 1. Scope & Non-Custodial Architecture

```mermaid
flowchart LR
  Mobile["Mobile Wallet (keys on device)"] -->|"HTTPS (wallet.blackcoin.dev/bws/api)"| BWS["BWS (:3232, tx proposals, multisig, history)"]
  BWS -->|"REST + Socket.IO"| Node["bitcore-node (:3000, BLK indexer + MongoDB)"]
  Node -->|"P2P + RPC"| Daemon["blackmored (consensus + broadcast)"]
  Mobile -.->|"deep links"| Insight["Insight (explorer.blackcoin.dev/insight/)"]
```

- **Non-custodial**: mnemonic generation, BIP32/39/44/84/86 derivation, and transaction signing stay strictly on the device. BWS never sees private keys or mnemonics.
- **Backend responsibilities (`BWS` + `bitcore-node` + `blackmored`)**:
  - UTXO discovery, balance calculation, and paginated transaction history
  - Fee estimation (raw `mempoolminfee` via `BlkRpc`)
  - Single-sig and `m-of-n` multisig transaction-proposal coordination
  - Broadcasting signed raw transaction hex to `bitcore-node` → `blackmored`
  - Optional fiat rate feed and push-notification fan-out
- **Wallet scope** *(aligned with `agent/implementation_plan.md`)*:
  - **Send, receive, and optional multisig only — no staking on mobile.**
  - Importing or watching an address that receives PoS stakes must still render `coinstake` transactions cleanly without showing negative fees as errors.
- **Networks in scope**: **`mainnet` (`livenet` / `BLK`)** and optional developer/QA toggle for **`testnet` (`tBLK`)**. Do **not** ship `regtest` in production builds (`allowRegtest` stays omitted/`false` on public BWS).

---

## 2. Source-Verified Backend Contract

| Aspect | Value / Behavior | Source |
| --- | --- | --- |
| BWS base path | `/bws/api` (configurable via `basePath`) | `packages/bitcore-wallet-service/src/config.ts:8`, `src/lib/expressapp.ts:153` |
| BWS auth headers | `x-identity` (`copayerId`), `x-signature` (request signature), `x-session` | `packages/bitcore-wallet-client/src/lib/request.ts:71-79`, `src/lib/routes/setup.ts:20` |
| Allowed CORS headers | `x-signature, x-identity, x-identities, x-session, x-client-version, x-wallet-id, X-Requested-With, Content-Type, Authorization` | `packages/bitcore-wallet-service/src/lib/routes/setup.ts:18-21` |
| Proxy trust | `app.enable('trust proxy')` (honors `X-Forwarded-For`) | `packages/bitcore-wallet-service/src/lib/routes/setup.ts:35` |
| JSON body limits | `100 KiB` default; **`2 MiB`** on `/txproposals` and `/tss/` | `packages/bitcore-wallet-service/src/lib/routes/setup.ts:44-60` |
| Payment URI scheme | **`blackcoin:`** (rejects other protocols) | `packages/bitcore-lib-blk/lib/uri.js:111,206` |
| Default `blk` explorer URLs | `https://api.bitcore.io` — **must override** to self-hosted `bitcore-node` | `packages/bitcore-wallet-service/src/config.ts:85-93` |
| `bitcore-node` REST API | `/api/BLK/mainnet/...` and `/api/BLK/testnet/...` | `agent/AGENTS.md` Section 2 |
| Explorer deep link | `https://explorer.blackcoin.dev/insight/BLK/mainnet/tx/<txid>` (`basename={'/insight'}` in `App.tsx:26`) | `packages/insight/src/App.tsx:26` |

### Production Hostnames *(consistent with `agent/AGENTS.md`)*

| Hostname | Target | Notes |
| --- | --- | --- |
| `wallet.blackcoin.dev` | `blackcore-bws-<env>:3232` | Primary mobile API endpoint (`https://wallet.blackcoin.dev/bws/api`). Keep `2 MiB` body limit for multisig/TSS routes and add rate limiting. |
| `api.blackcoin.dev` | `blackcore-node-<env>:3000` | Read-only/cached public API if needed; do not expose unauthenticated write/admin routes. |
| `explorer.blackcoin.dev` | `blackcore-insight-<env>:4000` | Browser deep links for addresses, blocks, and transactions. |

---

## 3. Platform & SDK Options

Because `@bitpay-labs/bitcore-lib-blk` (`11.12.2`) and `@bitpay-labs/bitcore-wallet-client` (`11.12.2`) are TypeScript/JavaScript packages, platform choice primarily determines how directly you can reuse BWC:

| Option | Reuse of BWC + `bitcore-lib-blk` | Pros | Cons / Friction |
| --- | --- | --- | --- |
| **React Native** *(matches BitPay's mobile app approach)* | **High** (with Node polyfills) | Native UI/navigation, mature biometric/Keychain/QR libraries, direct BWC reuse | Needs polyfills (`crypto`, `Buffer`, `stream`, `events`) and bundler tuning around Node-oriented deps (see below). |
| **Capacitor / Ionic (WebView)** | **Highest** (standard browser bundle) | Fastest MVP; shares codebase with a web/PWA wallet; plugins cover Keychain/Keystore, biometrics, QR, push | Slightly heavier runtime and less native feel than React Native or Flutter. |
| **Flutter / Native Swift + Kotlin** | **Low** (custom crypto or embedded JS/WASM core) | Best native performance, smallest binary, no JS polyfill hacks | High upfront effort & ongoing maintenance: must reimplement or bridge `blk`/`tblk` Bech32, Base58, BIP44/84/86 derivation, and tx signing. |

### Reference BitPay Repositories (`bitpay/bitpay-app` vs. `bitpay/wallet`)

| Repository | Stack | Status / BWC Line | Recommendation |
| --- | --- | --- | --- |
| **[`bitpay/bitpay-app`](https://github.com/bitpay/bitpay-app)** *(current official BitPay app)* | React Native + TypeScript + Redux (`MIT`, Node `>=20`, Yarn) | Active; uses `@bitpay-labs/bitcore-wallet-client` `11.10.6` (same `v11` line as our `11.12.2` monorepo) | **Use as fork base or reference** |
| **[`bitpay/wallet`](https://github.com/bitpay/wallet)** *(legacy Copay)* | Ionic (`ionic-angular` v3) + Angular + Cordova + Electron | Superseded; final releases ~July 2022 (`v12.12.2`), pre-`v11` BWC with `patch:bwc` hacks | **Skip** — outdated mobile/Cordova tooling and security deps |

#### `bitpay/bitpay-app`: Fork & Strip vs. Fresh Minimal App
- **Fork & strip `bitpay/bitpay-app`**:
  - *Pros*: Already solves React Native + BWC Node polyfills, Metro config, Keychain/biometrics, QR scanning, `P2WPKH`/`P2TR`/legacy UX, and full multisig flows. MIT-licensed (remove BitPay branding, trademarks, and API keys).
  - *Cons*: Heavy BitPay-specific integrations to strip or stub — `@braze/react-native-sdk` (`20.1.0`), Google Maps, `@reown/walletkit` / WalletConnect (`1.2.10` / `@walletconnect/react-native-compat` `2.21.8`), BitPay Card/gift cards/buy/swap flows, multi-chain EVM/XRP/SOL UI, and setup scripts (`yarn set-braze`, `yarn set-google-maps`, `yarn set-allowed-url-prefixes`).
- **Fresh minimal React Native (or Capacitor) app using `bitpay/bitpay-app` as reference** *(often cleaner for a BLK-only wallet)*:
  - *Pros*: Much smaller binary, zero BitPay/Braze/Card bloat, easier long-term maintenance; borrow `bitpay-app`'s exact BWC wrapper, polyfills, and storage/biometric patterns.
  - *Cons*: More initial UI scaffolding, especially if multisig is included in v1.
- **Package distribution (applies to both approaches)**:
  - `bitpay-app` installs `@bitpay-labs/bitcore-wallet-client` from npm (`11.10.6`). See **Package Distribution & Official npm Publishing** below for how to consume our BLK-enabled `11.12.2` packages (`bitcore-lib-blk`, `crypto-wallet-core`, `bitcore-wallet-client`).

### Package Distribution & Official npm Publishing

`@bitpay-labs/*` is owned by BitPay, so we cannot publish there unless upstream merges our PRs. Two key facts from the repo shape our publishing strategy:
- **`packages/bitcore-lib-blk/package.json:38-46`** has **zero** `@bitpay-labs/*` runtime dependencies (only `bech32`, `bn.js`, `bs58`, `buffer-compare`, `elliptic`, `inherits`, `scryptsy`; `@bitpay-labs/bitcore-build` is dev-only) — easy to publish standalone publicly today.
- **`crypto-wallet-core` and `bitcore-wallet-client`** depend on sibling `@bitpay-labs/*` runtime packages (`bitcore-lib-blk`, `bitcore-mnemonic`, `bitcore-tss`, `crypto-wallet-core`). Rewriting scopes inside git source would cause merge-conflict churn on every upstream `bitcore` rebase — rewrite scopes **only in a temp build dir / CI release step** instead.
- Do **not** run root `./publish` directly: it publishes all workspaces under their existing `@bitpay-labs/*` names.

| Option | Upstream Rebase Pain | Consumer / Contributor UX | Infra & Security |
| --- | --- | --- | --- |
| **Public npm scope (`@blackcoin/*` / `@coinblack/*`)** *(recommended for release)* | Low *if* scope rewriting runs only at publish/CI time | Best — plain `npm install`, no `.npmrc` required | Zero hosting; supports npm provenance + 2FA |
| **Self-hosted Verdaccio (`npm.blackcoin.dev`)** | Lowest — keeps exact `@bitpay-labs/*` names | Requires custom `.npmrc` (`@bitpay-labs:registry=...`) | Must host/secure Verdaccio; watch version shadowing vs. public `@bitpay-labs/*` |
| **Git / tarball deps** *(early PoC only)* | None | Awkward — compiled `ts_build`/`build` outputs aren't committed | Zero hosting; weak repeatability & versioning |

*Recommended flow*: use local tarballs (or temporary Verdaccio) for the Phase M1 PoC, then publish `@coinblack/*` (or `@blackcoin/*`) packages via a release script from a clean build directory while keeping `v11` source files `@bitpay-labs/*`. If BitPay ever merges BLK upstream, switch back to `@bitpay-labs/*`.

### Known BWC / CWC Packaging Friction *(for JS/TS mobile builds)*

Verified from `package.json` dependencies:

- **`@bitpay-labs/crypto-wallet-core` (`11.12.2`)** pulls in multi-chain libraries unrelated to Blackcoin: `ethers`, `web3`, `xrpl`, `@solana/kit`, `@bitpay-labs/bitcore-lib-cash`, `-doge`, `-ltc` (`packages/crypto-wallet-core/package.json:29-48`).
- **`@bitpay-labs/bitcore-wallet-client` (`11.12.2`)** pulls in `kbpgp`, `sjcl`, `bip38`, `superagent`, and `request-promise` (`packages/bitcore-wallet-client/package.json:25-40`), including `import request from 'request-promise'` in `src/util/fetchBitpayKeysAndVerify.ts:6` (unused for a pure self-hosted BLK wallet, but bundlers will try to resolve it).
- **Mitigation**: For React Native or Capacitor, alias/stub unused chains and Node-only modules (`fetchBitpayKeysAndVerify`, `ethers`, `xrpl`, `@solana/*`) during bundling, or maintain a thin Blackcoin-trimmed bundle once the MVP is proven.

---

## 4. Blackcoin-Specific Client Rules

1. **Be explicit about address types in BWC** (`packages/bitcore-wallet-client/src/lib/api.ts:606-607, 1089-1102, 4343-4349`):
   - Always pass `n: 1` for single-sig, `useNativeSegwit: true`, and `segwitVersion: 0` for **`P2WPKH` (`blk1q...` / `tblk1q...`)** — omitting these silently falls back to legacy `P2PKH`.
   - For **`P2TR` (`blk1p...`)**, pass `useNativeSegwit: true` and `segwitVersion: 1`.
   - Offer legacy **`P2PKH` (`B...`)** as an **import/compatibility option** so users migrating from older Blackcoin wallets can recover funds.
2. **Network encoding differences** *(verified in `agent/AGENTS.md` Section 2)*:
   - `mainnet` (`livenet`): HRP `blk`, Base58 `pubkeyhash: 25` / `scripthash: 85`, `xpubkey: 0x0488b21e`.
   - `testnet`: HRP `tblk`, Base58 `pubkeyhash: 111` / `scripthash: 196`, `xpubkey: 0x043587cf`.
   - `regtest`: HRP `blrt`, **uses `livenet` `xpubkey` bytes (`0x0488b21e`)** — never confuse `regtest` with `testnet` in dev tools.
3. **Blackcoin `[bB]L[kK]` Base58 addresses** *(upstream `CoinBlack/blackcoin-more#55`)*:
   - Already handled properly in `bitcore-lib-blk`, CWC, `bitcore-node`, and BWS (verified with `bLkzP6W2Lrv9kMP5JdG7WRrPo52AMvYdWi` and `BLKZnbdxRAZCUtoPcVjZ6Q8RuS1XSKQtu9`). Keep validation delegated to `bitcore-lib-blk` / CWC rather than ad-hoc regexes.
4. **QR & payment URIs**:
   - Format and parse URIs with `blackcoin:<address>?amount=<blk>&label=<text>` (`packages/bitcore-lib-blk/lib/uri.js`).
   - Accept plain addresses (both `B...` / `b...` Base58 and `blk1...` Bech32) when scanning QR codes.
5. **Transaction history display edge cases**:
   - `bitcore-node` returns `coinbase: true` with `fee: -1` on coinbase txs, and `coinstake: true` with negative `fee` (representing staking reward + fees) on PoS coinstake txs.
   - Render **`Coinbase`** and **`PoS Reward`** cleanly (matching Insight's `isStake = !coinbase && (Boolean(coinstake) || fee < 0)` logic) instead of displaying negative fees.
6. **Mature / spendable balance**:
   - Blackcoin mainnet `nCoinbaseMaturity` is **`500` blocks** (coinbase and coinstake). Display total vs. spendable/available balance clearly if a user watches/imports a staking wallet.

---

## 5. Backend Gaps to Close Before Launch

### A. Self-Hosted BWS Explorer Config & `bcmonitor` Scoping
- Override `blockchainExplorerOpts.blk.livenet.url` and `blockchainExplorerOpts.blk.testnet.url` in `bws.<env>.config.js` (defaults in `config.ts:85-93` point to `https://api.bitcore.io`).
- Scope `bcmonitor.js` to `blk.livenet` / `blk.testnet` only (see `agent/AGENTS.md`) so BWS does not open Socket.IO connections to public BitPay APIs for unused chains.

### B. Push Notifications (Legacy FCM Is Deprecated)
- `packages/bitcore-wallet-service/src/pushnotificationsservice/pushnotificationsservice.ts` posts via `packages/bitcore-wallet-service/src/lib/pushnotificationsservice.ts:696-710` to `this.pushServerUrl + '/send'` (default `https://fcm.googleapis.com/fcm` in `config.ts:167`) using legacy `Authorization: key=...` auth.
- Google discontinued the legacy FCM HTTP API in favor of **FCM HTTP v1** (OAuth2 service account).
- **Options**:
  1. **Recommended for v1**: Ship MVP with foreground/pull-to-refresh (no push required on day 1).
  2. **For v1.1 push**: Update `pushnotificationsservice.ts` (or run a small standalone sidecar subscribed to BWS `messagebroker` on `127.0.0.1:3380`) to send via **FCM HTTP v1** (Android + iOS) or **APNs** directly.

### C. Fiat Exchange Rates (`BLK` Not Available from BitPay)
- `packages/bitcore-wallet-service/src/lib/fiatrateproviders/index.ts:1-8` only enables `BitPay`, which has no `BLK` rate.
- `fiatrateservice.ts` polls providers implementing `IProvider` (`packages/bitcore-wallet-service/src/lib/fiatrateproviders/provider.d.ts:1-10`):

```ts
export interface IProvider {
  name: string;
  getUrl: (code: string) => string;
  parseFn: (raw: any) => Array<IRates>;
}
```

- **Recommended approach**: Add a `CoinPaprika` provider (using `GET https://api.coinpaprika.com/v1/tickers/blk-blackcoin`, `quotes.USD.price`) and cache results in BWS (note: `fetchInterval` is `5` minutes in `config.ts:175` → `~8,640` req/month, comfortably inside CoinPaprika's `20,000` req/month free tier).
- **Data caveats** *(observed on live CoinPaprika responses)*:
  - Do **not** expose `ath_price` (outlier `$629.69` observed).
  - Market liquidity is thin (`volume_24h` ~$4.49 observed) — label fiat values as approximate/indicative.
  - Format sub-`$1` values to at least **4–5 decimal places** where helpful (e.g. `$0.04023`, not `$0.04`).

---

## 6. Mobile Security Checklist

- **Key storage**: Encrypt the BWC `Key` / BIP39 mnemonic and store it exclusively in **iOS Keychain** (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`) / **Android Keystore** (hardware-backed where available). Never store plaintext keys in `AsyncStorage`, `SharedPreferences`, or `localStorage`.
- **Biometrics / PIN**: Gate wallet unlock, mnemonic reveal, and signing actions with Face ID / Touch ID / Android BiometricPrompt + fallback app PIN.
- **Backup flow**: Force explicit mnemonic backup confirmation (random word check) before letting users mark a wallet as backed up or receive large amounts.
- **Transport security**: Enforce HTTPS (`https://wallet.blackcoin.dev/bws/api`), reject HTTP in release builds (allow cleartext localhost/LAN only in debug builds), and consider disabling sensitive clipboard auto-read warnings / auto-clearing copied mnemonics.
- **Error & telemetry hygiene**: Strip mnemonics, xprivs, `copayerId` signing keys, and `x-signature` headers from crash reports and logs.
- **Release guardrails**: Ensure `regtest` is disabled in production builds; gate `testnet` (`tBLK`) behind an explicit developer/advanced toggle if shipped.

---

## 7. Phased Rollout Plan

1. **Phase M0 — Backend Readiness**
   - Deploy `blackcore-node-mainnet` (synced past Protocol V3 — `nProtocolV3Time = 1444028400` / `2015-10-05T07:00:00Z` — through tip) + `blackcore-bws-mainnet` behind Nginx/NPM or HAProxy with TLS and rate limiting.
   - Add cached `BLK` fiat-rate provider (`CoinPaprika`) in BWS (or behind the reverse proxy).
   - Verify health endpoints, `x-identity`/`x-signature` auth, and `tBLK` test stack for QA.
2. **Phase M1 — Wallet Core PoC *(headless / minimal UI)***
   - Prove `@bitpay-labs/bitcore-wallet-client` + `bitcore-lib-blk` bundle cleanly in the chosen framework (React Native or Capacitor).
   - Run through create/restore mnemonic → derive `P2WPKH` (`blk1q...` / `tblk1q...`) & legacy `P2PKH` import → fetch balance → create/sign/broadcast a `tBLK` spend → parse `blackcoin:` URI.
3. **Phase M2 — Mobile MVP**
   - Onboarding (create / import / backup verification), Keychain/Keystore + biometrics, send/receive, QR scanner/generator, tx history (with `Coinbase` / `PoS Reward` labels), fiat display, and Insight explorer links.
4. **Phase M3 — v1.1 Enhancements**
   - Push notifications via FCM HTTP v1 / APNs (`messagebroker` listener or updated `pushnotificationsservice.ts`).
   - `2-of-3` multisig wallets (reuses BWS coordination and `2 MiB` `/txproposals` limit out of the box).
   - Optional `P2TR` (`blk1p...`) account toggle and developer `tBLK` network switch.

---

## 8. Open Decisions

| Decision | Options | Impact |
| --- | --- | --- |
| App framework | **Fork `bitpay/bitpay-app`** vs **Fresh React Native** (using `bitpay-app` as reference) vs **Capacitor/Ionic** vs **Flutter/Native** *(skip legacy `bitpay/wallet`)* | Determines BWC reuse vs. stripping BitPay/Braze bloat vs. crypto reimplementation effort. |
| Package hosting | Public npm scope (`@blackcoin/*` / `@coinblack/*`, rewritten at CI/publish time) vs. Verdaccio (`npm.blackcoin.dev`) vs. Git/tarball deps | How mobile builds consume our BLK-enabled `11.12.2` packages (`bitcore-lib-blk`, `crypto-wallet-core`, `bitcore-wallet-client`). |

---

## 9. Future Extension: Runes & Legacy Colored Coins *(Notes for Later)*

> Not part of the v1 mobile MVP — recorded here so protocol findings and Blackcoin-specific safety rules are preserved if we build a token layer later.

### Legacy Blackcoin Iris (`janko33bd/colored-coins-copay-wallet#iris`)
- **What it was**: `copay@2.7.0-colored.2` (2016-era AngularJS `1.4.6`, Bower, Grunt, Cordova `5.4.1`, PhantomJS) using `bitcore-wallet-client@2.11.0` → `janko33bd/bitcore-lib#blackcore-lib` → `BWS ~1.9.0`, plus `src/js/coloredcoins/` talking to the external **Colu / Colored Coins API** (`coloredcoins.org`).
- **Compatibility**: **Not usable as-is** (~9 major versions behind `BWS 11.12.2`, predates SegWit/Bech32/Taproot, cannot ship Cordova `5.4.1` to modern app stores, and still requires a Colored Coins API/indexer).
- **Still useful for**: protocol/UX reference (`src/js/coloredcoins/overrides/` for preventing accidental colored-UTXO burns) and checking any legacy mainnet `OP_RETURN` assets if compatibility is ever wanted.

### Modern Successors vs. Blackcoin Fit
- **Runes *(best fit, zero hard fork)***: compact `OP_RETURN OP_13` LEB128 varint encoding for fungible tokens. Fits comfortably inside Blackcoin's verified `220B` payload / `223B` script standard limit (`Script.OP_RETURN_STANDARD_SIZE = 223` in `packages/bitcore-lib-blk/lib/script/script.js:576`). Sample sizes verified with `bitcore-lib-blk`:
  - **Etching** (`BLACKCOIN•TEST`, `1,000,000.00`, div `2`, symbol `'B'`): `24 B` payload / `27 B` script (`6a5d1802010495bc9e86ceefc6a103038002010205420680c2d72f`).
  - **Transfer** (`250.00` of `325000:1` → `vout[1]`, change → `vout[2]`): `11 B` payload / `14 B` script (`6a5d0b16020088eb1301a8c30101`).
- **Other variants**: **SLP** (simple `OP_RETURN`, slightly more verbose); **RGB** (client-side validation, powers the modern unrelated "Iris Wallet", heavy Rust/consignment lift); **Taproot Assets** (overkill without LN asset routing); **Ordinals/BRC-20** (poor fit with dynamic PoS rewards); **CashTokens** (requires hard fork).
- **Limitations**: no smart contracts/AMMs/native DEX enforcement; fees are still paid in `BLK`, and Runes do not stake.

### What Must Be Built *(none exists for Blackcoin today)*
All existing Rune tools (`ord`, Xverse, UniSat, etc.) are Bitcoin-only. Keep `blackmored` and upstream Bitcore untouched and build two isolated pieces:
1. **Rune-aware indexer sidecar**: TypeScript/Node service replaying blocks from `bitcore-node` / `BlkRpc`, tracking `(txid, vout) → Map<runeId, bigint>` in its own DB with reorg rollback, exposing `/runes`, `/address/:addr/runes`, and `/tx/:txid/runes` for **Insight** and the mobile wallet.
2. **Rune-aware wallet layer**: thin wrapper over `bitcore-lib-blk` + BWC that segregates Rune UTXOs from plain `BLK` coin selection, encodes `OP_RETURN OP_13` etch/transfer txs, and displays balances separately.

### Two Mandatory Blackcoin-Specific Rules
1. **Explicit PoS coinstake rule**: in every Blackcoin coinstake tx, `vout[0]` is an **empty unspendable marker (`""`)**. A naive default rule routing unallocated Runes to `vout[0]` would permanently burn every staked Rune — the spec must explicitly skip empty `vout[0]` (e.g., route to `vout[1]`) or declare staked Runes burned.
2. **Strict UTXO segregation**: plain `BLK` wallets (like unmodified `bitcore-cli` or standard BWC coin selection) treat all UTXOs as fungible `BLK` and can accidentally burn or misroute Rune UTXOs.

### `regtest` PoC Test Plan *(when ready)*
1. Build/decode `OP_RETURN OP_13` Runestones with `bitcore-lib-blk` (round-trip, cenotaphs, `220B`/`221B` limit).
2. Broadcast etch, split/transfer, oversized (`221B` rejected), and malformed (cenotaph burn) txs on `regtest`.
3. Replay with a minimal sidecar indexer and test `invalidateblock` reorg rollback + conservation invariants.
4. Mature (`nCoinbaseMaturity = 10` on `regtest`) and **stake** a Rune-bearing UTXO to verify the coinstake `vout[0]` rule live.
5. Verify `BlackcoinVerificationPeer` (`0` errors) and `Insight` `OP_RETURN` rendering.

### Insight Integration *(Display Only — Indexing Stays on Backend)*
`packages/insight` is a static React SPA with no database, so **indexing belongs in the sidecar service**, not Insight. Insight can display Runes at two levels:
- **Level 1 — Stateless browser preview *(no indexer required)***: decode `OP_RETURN OP_13` (`6a5d...`) right where `isOpReturn(vo)` renders in `packages/insight/src/components/transaction-details.tsx:124-302` to show raw etching fields (name, symbol, divisibility, premine) and transfer edict tuples. *(Cannot verify uniqueness, input balances, or cenotaph burns.)*
- **Level 2 — Full explorer *(backed by the sidecar indexer)***: add an optional `REACT_APP_RUNES_API_ROOT` env var (so Insight still runs normally without a Rune indexer) to add verified tx badges (`Etch`/`Mint`/`Transfer`/`Burned`), Rune balances on address pages, `/BLK/mainnet/runes` + `/BLK/mainnet/rune/:id` pages, and Rune name/ID lookup in the search bar.
| v1 signing model | Single-sig only (`P2WPKH` default + `P2PKH` import) vs. Multisig at launch | BWS already supports multisig; UI/backup UX is much simpler for single-sig-first v1. |
| Push notifications | Defer to v1.1 (foreground refresh for v1) vs. launch with FCM HTTP v1 / APNs | Defers replacing legacy `fcm.googleapis.com/fcm/send` until after MVP. |
| Fiat rates | BWS `CoinPaprika` provider vs. reverse-proxy-cached endpoint | BWS provider keeps client API simple and shares rates across all wallet clients. |
| Bundle slimming | Standard BWC with polyfill stubs vs. BLK-only fork/trim | Impacts app size, cold-start time, and upstream rebase effort. |
