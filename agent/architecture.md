# Blackcore Application Stack & Architecture

> Analysis snapshot taken on **2026-12-22** against `/Users/blackcoindev/Development/Blackcoin/blackcore`.

## Current Baseline

- **Repository**: `https://github.com/BlackcoinDev/blackcore.git`
- **Branch / Commit**: `v11` (upstream Bitpay code at `c46fe994c`; Blackcoin Phases 1–5 and consumer packages implemented & committed on top)
- **Upstream base**: BitPay Bitcore Monorepo `11.12.2`
- **Blackcoin customizations**: Implemented across `packages/bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, `bitcore-node` (`src/modules/blackcoin/`, `src/providers/chain-state/blk/`), `bitcore-client`, `bitcore-cli`, `bitcore-wallet-client`, `bitcore-wallet-service`, and `packages/insight` (`BLK` + `tBLK` only, running locally at `http://127.0.0.1:4000/insight/`).

---

## Monorepo & Application Stack

Root [`package.json`](../package.json) defines **20 npm workspaces** (`@bitpay-labs/*`, all at version `11.12.2`, including `packages/bitcore-lib-blk`). [`packages/insight`](../packages/insight/package.json) is intentionally excluded from the workspace graph and maintains its own lockfile and toolchain.

| Layer | Package(s) | Role & Key Tech |
| --- | --- | --- |
| **Indexing & API Node** | `packages/bitcore-node` | TypeScript `5.9.3`, Express `4.22.3`, Socket.IO `4.8.1`, MongoDB driver `3.6.12`, `secp256k1` `4.0.5`, plus Solana/Metaplex deps (`@solana/spl-token-registry`, `@metaplex-foundation/*`) and EVM/Solana support via `crypto-wallet-core`. Exposes REST (`/api/:chain/:network/...`, `/web3/:chain/:network`) and WebSocket APIs. |
| **Wallet Service (BWS)** | `packages/bitcore-wallet-service` | Multisig HD wallet coordination backend. Express `4.22.3`, Socket.IO `4.8.1`, MongoDB driver `3.5.9`, `nodemailer`/`@sendgrid/mail`, Moralis `2.25.1`. Connects to `bitcore-node` via `src/lib/blockchainexplorers/v8`. |
| **Clients & CLI** | `packages/bitcore-wallet-client`, `packages/bitcore-client`, `packages/bitcore-cli` | SDKs and CLI consuming BWS and `bitcore-node`. |
| **Block Explorer UI** | `packages/insight` (`10.0.11`) | Isolated React `18.1.0` + `react-scripts` `5.0.1` + `react-app-rewired` + TypeScript `4.6.3` app using Redux Toolkit, SWR, axios, `styled-components`, and `chart.js`. |
| **Chain Libraries** | `bitcore-lib`, `bitcore-lib-blk`, `bitcore-lib-cash`, `bitcore-lib-doge`, `bitcore-lib-ltc`, `bitcore-mnemonic`, `bitcore-p2p`, `bitcore-p2p-cash`, `bitcore-p2p-doge` | UTXO serialization, scripts, keys, BIP39 mnemonics, and P2P wire protocol (CJS JavaScript packages). `bitcore-p2p-doge` is marked deprecated in [`README.md`](../README.md). |
| **Multi-chain Core & RPC** | `packages/crypto-wallet-core`, `packages/crypto-rpc` | Shared address derivation, tx building, and validation (`btc`, `blk`, `bch`, `ltc`, `doge`, `eth`, `matic`, `arb`, `op`, `base`, `arc`, `xrp`, `sol` via `ethers`/`web3`/`xrpl`/`@solana/kit`) plus normalized RPC client (`bitcoind-rpc`, `dogecoind-rpc`, `lightning`, Hardhat test harness in `blockchain/EVM`). |
| **Shared Utilities** | `bitcore-build`, `bitcore-logging`, `bitcore-tss`, `bitcore-contracts` | Build helpers, logging, threshold signatures, and contracts (`bitcore-contracts` is the only workspace package with `"type": "module"`; the root `package.json` is also ESM). |

### Workspace Compile Order

Root `postinstall` runs `npm run compile` across the 9 TypeScript packages in strict dependency order:

1. `@bitpay-labs/bitcore-logging`
2. `@bitpay-labs/crypto-wallet-core`
3. `@bitpay-labs/crypto-rpc`
4. `@bitpay-labs/bitcore-contracts`
5. `@bitpay-labs/bitcore-wallet-service`
6. `@bitpay-labs/bitcore-wallet-client`
7. `@bitpay-labs/bitcore-client`
8. `@bitpay-labs/bitcore-cli`
9. `@bitpay-labs/bitcore-node`

Insight is installed and built separately: `npm run insight:install` / `npm run insight:build`.

---

## `bitcore-node` Runtime Architecture

```mermaid
flowchart TD
    Entry["src/server.ts (IPv4-first DNS)"] --> WorkerAll["src/workers/all.ts"]
    WorkerAll --> LoadMod["src/modules/index.ts (loadModules)"]
    LoadMod --> Primary["Primary Process: Storage, Event, P2P, Worker (or Api if --DEBUG)"]
    LoadMod --> Child["Worker Process: Storage, Event, Api"]
    Primary --> ChainMod["Chain Modules (bitcoin, litecoin, dogecoin, ethereum, ripple, solana, ...)"]
    ChainMod --> Libs["Libs (bitcore-lib-* + bitcore-p2p*)"]
    ChainMod --> P2P["P2P Worker (e.g. BitcoinP2PWorker)"]
    ChainMod --> CSP["ChainStateProvider (e.g. InternalStateProvider)"]
    ChainMod --> Verify["VerificationPeer"]
    Child --> Routes["Express Routes: /api/:chain/:network & /web3/:chain/:network"]
    Routes --> CSP
    CSP --> Mongo[("MongoDB")]
    P2P --> Mongo
```

- **Entry & clustering**: `packages/bitcore-node/src/server.ts` forces IPv4-first DNS resolution and invokes `FullClusteredWorker` in `src/workers/all.ts`.
  - Primary process runs `Storage`, `Event`, `P2P`, and `Worker` (or `Api` directly when `--DEBUG true`).
  - Worker processes run `Storage`, `Event`, and `Api`.
  - Standalone worker entrypoints live under `src/workers/` (`api.ts`, `p2p.ts`, `pruning.ts`).
- **Config loading**: `packages/bitcore-node/src/config.ts` reads `bitcore.config.json` (or `--config` / `BITCORE_CONFIG_PATH`), defaulting to `BTC` mainnet if `chains` is empty. Supports `TRUSTED_<CHAIN>_<NETWORK>_PEER` env overrides.
- **Module auto-registration**: `packages/bitcore-node/src/modules/index.ts` maps default chain names (`BTC`, `BLK`, `ETH`, `MATIC`, `BCH`, `DOGE`, `LTC`, `XRP`, `SOL`) to module paths and supports custom `module` paths (e.g. `./moralis`, `./multiProvider`).
- **Chain module contract** (modeled after `src/modules/litecoin/index.ts` and `src/modules/dogecoin/index.ts`):
  1. `Libs.register(chain, libPkg, p2pPkg)`
  2. `P2P.register(chain, network, P2PWorker)`
  3. `ChainStateProvider.registerService(chain, network, stateProvider)`
  4. `Verification.register(chain, network, VerificationPeer)`
- **HTTP routes**: `src/routes/index.ts` mounts `address`, `block`, `fee`, `stats`, `tx`, `valid`, and `wallet` under `/api/:chain/:network` with alias mapping, CORS, caching, and rate limiting.
- **MongoDB models** (`src/models/`): `block`, `transaction`, `coin`, `wallet`, `walletAddress`, `cache`, `events`, `rateLimit`, `state`, `webhook`.

---

## Runtime Requirements vs. Local Environment

| Tool | Repo Requirement | Local Machine (2026-12-22) | Status |
| --- | --- | --- | --- |
| **Node.js** | `>=24.22.3 <27` (`.nvmrc`: `26.13.1`) | `v26.15.1` at `~/.nvm/versions/node/v26.15.1/bin/node` (not on the non-interactive tool `PATH`, which points at a missing `v26.15.0/bin`) | Satisfies semver range (patch differs from `.nvmrc`) |
| **npm** | `11.20.0` exact (`devEngines.onFail: "error"`) | `12.2.3` alongside v26.15.1 (needs its Node directory on `PATH`) | Will block `npm install` / `ci` / `run` unless switched or overridden |
| **Docker** | Used by Compose stack, `ci.sh`, and tests | `29.10.2` | Installed at `/opt/homebrew/bin/docker` |
| **MongoDB** | `mongo:3.6.23` (default port `27017`) | `mongod` not found | Run via Docker or install separately |
| **Node managers** | [`SETUP.md`](../SETUP.md) recommends `nvm`/`fnm`/`n` | `~/.nvm` exists (`nvm.sh` + Node v26.15.1) but is not loaded in non-interactive tool shells; `fnm`/`n` not found | `nvm` present, not active in tool shells |
| **Dependencies** | Root + `packages/insight` `node_modules` | Neither present | Fresh checkout; nothing installed |

---

## Notable Stack Risks & Quirks

- **EOL MongoDB stack**: [`docker-compose.yml`](../docker-compose.yml) uses `mongo:3.6.23-jessie`, [`docker-compose.test.base.yml`](../docker-compose.test.base.yml) uses `mongo:3.6.23`, and Node drivers are pinned to `mongodb@3.6.12` (`bitcore-node`) and `mongodb@3.5.9` (`bitcore-wallet-service`).
- **Hardcoded Insight API & older toolchain**: `packages/insight/src/utilities/constants.ts` hardcodes `SUPPORTED_CURRENCIES = ['BTC', 'BCH', 'ETH', 'DOGE', 'LTC']`, `API_ROOT = 'https://api.bitcore.io/api'`, and `API_ROOT_ETH = 'https://api-eth.bitcore.io/api'`. Insight still runs CRA 5 (`react-scripts` `5.0.1`) and TypeScript `4.6.3`.
- **Deprecated HTTP dependency**: Both `bitcore-node` and `bitcore-wallet-service` depend on `request@2.88.2`.
- **Connection URL bug**: `packages/bitcore-node/src/services/storage.ts:39` appends `?readPreference=${dbReadPreference}` instead of `&readPreference=${dbReadPreference}` after existing query parameters (`?socketTimeoutMS=...&noDelay=true`).
- **Lockfile / `allowScripts` limitation**: As documented in [`SETUP.md`](../SETUP.md), the root lockfile omits registry `resolved` URLs, which prevents version-pinned `npm approve-scripts` entries.
- **Package metadata / lockfile**: root `package-lock.json` has `node_modules/scryptsy@2.1.0` (via `bitcore-lib-ltc`); after adding the workspace/dependency, regenerate the lockfile under the pinned npm (e.g. `npm install --include=optional` or `npm install --package-lock-only --include=optional`), then install with `npm ci --include=optional` per [`SETUP.md`](../SETUP.md) (`npm ci` requires an up-to-date lockfile and cannot repair it).
- **Test Compose stack**: [`docker-compose.test.base.yml`](../docker-compose.test.base.yml) runs `mongo:3.6.23`, `ruimarinho/bitcoin-core:24`, `chainstack/erigon:2.60.8`, `ethereum/client-go:v1.16.7`, and a local `rippled` build. [`Dockerfile`](../Dockerfile) builds on `node:26.13.1-trixie` with headless Chrome and `npm@11.20.0`. No Blackcoin daemon service is configured yet.

---

## Where Blackcoin (`BLK`) Integrates (Upstream-Mergeable Strategy)

To keep future merges/rebases from upstream BitPay Bitcore painless:

- **Put ~95% of Blackcoin logic into new, BLK-only packages and directories** (do not fork `bitcore-lib`, `bitcore-p2p`, `modules/bitcoin/`, or `providers/chain-state/internal/` in place).
- **Keep edits to existing upstream files to minimal 1-line registry/config entries.**
- **Do not bulk-rename `bitcore` / `@bitpay-labs/*` to `blackcore`** across upstream files.
- **Target Blackcoin daemon repo**: `blackcoin-more-284`.

### 1. New (Isolated) Packages & Directories

| Location | Mirroring | Purpose |
| --- | --- | --- |
| `packages/bitcore-lib-blk/` | `packages/bitcore-lib/` *(not `bitcore-lib-ltc`)* | `index.js` (unique `_bitcoreBlk` versionGuard), `lib/networks.js` (`alias: 'mainnet'`/`dev`), `lib/address.js` (network check by address prefix/HRP, Taproot `toBuffer()`), `lib/privatekey.js` + `lib/hdprivatekey.js` + `lib/hdpublickey.js` (preserve explicit `regtest` network across constructors/factories/derivation/serialization; derive `HDPublicKey(xprv, network)`), `lib/crypto/hash.js` (raw LE `scrypt`), `lib/block/blockheader.js` (80B `toBuffer()`, `nFlags` wire-only preserving `BLOCK_PROOF_OF_STAKE`), `lib/block/block.js` (static + prototype `fromRaw`/`toRaw`, `vchBlockSig`), `lib/block/merkleblock.js` (invalid-node tracking on malformed proofs), `lib/transaction/transaction.js` (`nTime` for v1 read/write, `isCoinstake()`, `MAX_MONEY`, per-script dust + `IsUnspendable()`, `_hasWitnessInputs()` in `_estimateSize()`), `lib/transaction/sighashwitness.js`, `lib/script/script.js` + `lib/script/interpreter.js` (legacy parser fix, `MAX_SCRIPT_SIZE = 10000`, `OP_RETURN_STANDARD_SIZE = 223` full script size, TAPSCRIPT `OP_SUCCESSx` pre-scan), `lib/message.js`, `lib/uri.js`. |
| `packages/crypto-wallet-core/src/{derivation,transactions,validation}/blk/index.ts`, `src/message/blk.ts` | `.../ltc/index.ts`, `src/message/btc.ts` | SLIP-0044 (`10'` mainnet / `1'` testnet & regtest) derivation, v2 tx building/signing with `100 sat/B` fee-rate coin selection (multisig/P2WSH caller-managed), address/URI validation, and `'BlackCoin Signed Message:\n'` signing for `BLK`. |
| `packages/crypto-rpc/lib/blk/BlkRpc.ts` | `lib/btc/BtcRpc.ts` | Required `BtcRpc` subclass *(implemented & verified)*: `estimatesmartfee` is absent (`getmempoolinfo` → `minrelaytxfee` → `getnetworkinfo().relayfee`, converted to `sat/byte`), handles `coinbase` without recursing, and detects PoS coinstake in `getTransaction({ detail: true })` (`coinstake=true`, `reward`, `fee=0`, integer satoshis). |
| `packages/bitcore-node/src/modules/blackcoin/` | `src/modules/litecoin/` | *(implemented & verified)* `index.ts` (registers `Libs`, `P2P`, `ChainStateProvider`, `Verification`), `transaction.ts` (`BlackcoinTransactionModel`, `BlackcoinTransactionStorage`, `isCoinstakeTx`), `block.ts` (`BlackcoinBlock`, `BlackcoinBlockStorage`, `getBlackcoinBlockFee`), `p2p.ts` (protocol `70016`, 86B `BlackcoinHeadersMessage`, 7 per-command no-op messages, `MSG_WITNESS_TX`/`MSG_WITNESS_BLOCK` `GetData` upgrade, shared `configureBlackcoinP2P`, disk-format `multiThreadSync`, `processTransaction()`), and `VerificationPeer.ts` (`resync()` + coinstake `NEG_FEE` filter). |
| `packages/bitcore-node/src/providers/chain-state/blk/blk.ts` | `.../chain-state/ltc/ltc.ts` | *(implemented & verified)* `BLKStateProvider extends InternalStateProvider` (`constructor(chain = 'BLK')`, overrides `getFee()`, `getBlockFee()`, `isValid()`). |
| `blackcore.config.json` *(separate config file)* | `bitcore-test.config.json` | Avoid editing upstream `bitcore-test.config.json` / `docker-compose.yml`; use `BITCORE_CONFIG_PATH` and a compose override file. |

### 2. Minimal 1-Line Touches in Existing Upstream Files

- **Root**:
  - `package.json`: add `"packages/bitcore-lib-blk"` to `workspaces`.
  - `docker-compose.test.local.yml`: add `node_modules_bitcore_lib_blk` volume only if using the local Docker test runner.
- **`packages/crypto-wallet-core`**:
  - `package.json` (dependency on `@bitpay-labs/bitcore-lib-blk`)
  - `src/constants/chains.ts`, `src/constants/units.ts`
  - `src/derivation/index.ts`, `src/derivation/paths.ts`
  - `src/transactions/index.ts`, `src/validation/index.ts`, `src/message/index.ts`, `src/index.ts`
  - Tests: `test/address.test.ts`, `test/transactions.test.ts`, `test/validation.test.ts` (add message-signing cases as well)
- **`packages/crypto-rpc`**: *(Phase 3 complete)*
  - `lib/index.ts` (maps `BLK` to `BlkRpc` in `ChainRpc`, `RpcClasses`, and `TokenClasses.BLK.native`)
  - `lib/blk/BlkRpc.ts` and `test/blk.test.ts` (verified with Docker compile/unit tests and live `blackmored` RPC)
- **`packages/bitcore-node`**: *(Phase 4 complete — isolated inside `src/modules/blackcoin/` & `src/providers/chain-state/blk/`)*
  - `package.json` (dependency on `@bitpay-labs/bitcore-lib-blk`)
  - `src/modules/index.ts`: `BLK: './blackcoin'` (matches `BCH`/`DOGE`/`LTC`)
  - `src/modules/bitcoin/VerificationPeer.ts`, `src/models/transaction.ts`, `src/types/namespaces/Bitcoin/Transaction.ts`, `src/routes/api/fee.ts`: **untouched**
  - Unit tests: `test/unit/modules/blackcoin/blackcoin.test.ts` (16/16 passing after Phase 5 `MSG_WITNESS_BLOCK` fix; full `test/unit` 469 passing, 0 failing, 1 pending prior to that test)
  - `scripts/*`: skip unless running those migration scripts against BLK
- **Additional wallet/CLI packages** *(completed & verified)*:
  - `packages/bitcore-client`: `src/wallet.ts` (`BLK` in `chainLibs`, `baseUrls`, UTXO check, `p2pkh`/`p2sh`/`p2wpkh`/`p2tr` map, and `getHdKeyLib(chain)` helper using each lib's `HDPrivateKey` only when it supports `fromSeed`, `derive`, and `toObjectWithBufferPrivateKey`).
  - `packages/bitcore-cli`: `src/utils.ts` (`case 'blk':` in `getFeeUnit`, `amountFromSats`, `amountToSats`), `src/constants.ts` (`CHAIN_COLOR.blk`, `ADDRESS_TYPE.BLK` with `P2WPKH`/`P2PKH`/`P2TR` single-sig, `P2WSH`/`P2SH` multisig, `P2WPKH`/`P2PKH` TSS), and `src/prompts.ts` (`bech32Libs.blk`). **Important quirk (`src/utils.ts:235-272`)**: `Utils.showMnemonic()` opens the phrase via `external-editor`'s `edit()` (`$VISUAL`/`$EDITOR`, falling back to `vi`/`vim`); in minimal Docker images without an editor (e.g., `node:26.13.1-trixie`), wallet creation/join succeeds and saves the encrypted key in `~/.wallets/<name>.json`, but the mnemonic is **not displayed** — run with `EDITOR=cat bitcore-cli <walletName>` (or install `nano`/`less`). Note: `bitcore-cli <name> export` writes an encrypted JSON backup and does not print plaintext mnemonics.
  - `packages/bitcore-wallet-service`: new `src/lib/chain/blk/index.ts` (`BlkChain extends BtcChain`, forcing `v2` txs in `getBitcoreTx()`, implementing per-script dust thresholds: `9,800` P2WPKH, `11,000` P2WSH/P2TR, `18,000` P2SH, `18,200` P2PKH, `0` `OP_RETURN`, and overriding `getEstimatedSizeForSingleInput()` for `P2SH` multisig `OP_PUSHDATA1`/`OP_PUSHDATA2`/3-byte varint sizes) + `types/chain.d.ts` (`getDustThresholdForUtxo?`), `chain/index.ts` (`ChainProxy.getDustThresholdForUtxo`), `chain/btc/index.ts` (`getChangeDustThreshold` hook, `hasDistinctRegtestEncoding`-aware `validateAddress()` / `_isCorrectNetwork()`), `common/{constants,defaults,utils}.ts` (`NETWORKS.blk = ['livenet', 'testnet', 'regtest']`, `NETWORK_ALIASES.blk = { mainnet: 'livenet' }`, `NATIVE_SEGWIT_CHAINS`, `TAPROOT_CHAINS`, `FEE_LEVELS.blk` at `100000` sat/kvB, optional `(chain?, network?)` on `getAddressCoin`/`translateAddress`, `hasDistinctRegtestEncoding`, `parseAddress`, `resolveAddressNetwork`, `parseXPubKeyForNetwork` with `BitcoreLib` fallback for all 8 non-UTXO chains), `server.ts` (`_normalizeTxHistory()` per-output dust resolver, `joinWallet()`, `getAddressUtxos()`), `model/address.ts`, `model/wallet.ts`, `blockchainexplorers/v8.ts` (`BitcoreLibBlk` maps), `blockchainexplorer.ts` / `config.ts` (default V8 explorer entries for `livenet` and `testnet` only — override `url` for self-hosted `blackcore-node`, and supply explicit `blockchainExplorerOpts.blk.regtest: { url, apiPrefix: '/api' }` for regtest or `BlockChainExplorer()` throws `No url found for provider: v8:blk:regtest`), `emailservice.ts`, `pushnotificationsservice.ts` + `test/chain/blk.test.ts` (**12/12 passing**). Live BWS + BWC regtest E2E verified (`20/20` extended stress & edge-case tests passing across `P2PKH`, `P2SH` 2-of-3, `P2WPKH`, `P2WSH` 2-of-3, `P2TR`, `P2SH-P2WPKH`, Tapscript, `OP_RETURN` 220B/221B, dust boundaries, fan-in/fan-out, `sendMax`, and `941` live blocks incl. `749` PoS).
  - `packages/bitcore-wallet-client`: `src/lib/{api,credentials,key,payproV2,verifier}.ts` and `common/utils.ts` (SLIP-0044 `10'` mainnet / `1'` testnet & regtest, `isSegwit`, `Utils.getBitcoreLib(chain)`, `serverAssistedImport()` single-sig & multisig permutations + `Utils.isUtxoChain` `addressType` recovery, `xprivkey`-aware regtest key serialization, always-`v2` in `Utils.buildTx()`, address canonicalization) + `test/blk.test.ts` (**7/7 passing**).
- **Optional explorer app** (still deferred):
  - `packages/insight`: `package.json`, `custom.d.ts`, `src/utilities/{constants,helper-methods,search-helper-methods}.ts`, `src/components/currency-tile.tsx`.

### 3. Verified `blackcoin-more-284` Protocol & Wire Divergences

| Area | `blackcoin-more-284` Source | Behavior | Where to Implement |
| --- | --- | --- | --- |
| **Network params** | `src/kernel/chainparams.cpp` | Networks in scope: **`regtest`**, **`testnet`**, **`mainnet`** (`livenet`) only — no `testnet4`/signet/testnet3/testnet5. Ports: `35714` / `25714` / `15714` (RPC: `35715` / `25715` / `15715`). Magic bytes: `70352206` / `cdf2c0ef` / `70352205`. Base58 main: `PUBKEY=25`, `SCRIPT=85`, `SECRET=153`; test/regtest: `111`/`196`/`239`. Bech32 HRPs: `blrt` / `tblk` / `blk`. | `bitcore-lib-blk/lib/networks.js` |
| **Block header hash** | `src/primitives/block.cpp:14-26` | `GetHash()` uses double-SHA256 when `nVersion > 6`, otherwise `scrypt_1024_1_1_256`. | `bitcore-lib-blk/lib/block/blockheader.js` |
| **Header `nFlags`** | `src/primitives/block.h:32-33,40-44`, `src/chain.h:201-224`, `src/netmessagemaker.h:18`, `src/net_processing.cpp:4104` | `SER_POSMARKER` is enabled on all P2P messages (in and out). `uint32_t nFlags` is serialized on the wire after `nNonce`, excluded from `SER_GETHASH`/disk format and block hashes; bit 0 is `BLOCK_PROOF_OF_STAKE` (`chain.h:204`, checked at `validation.cpp:4198`). Parse/preserve it for wire round-trips. | `bitcore-lib-blk/lib/block/blockheader.js` (and `Block`) |
| **Block signature** | `src/primitives/block.h:103-106` | `CBlock` appends `vchBlockSig` after `vtx` in both disk and wire serialization. | `bitcore-lib-blk/lib/block/block.js` |
| **Transaction `nTime`** | `src/primitives/transaction.h:233-237, 279-280` | When `int32_t(version) < 2`, `uint32_t nTime` is serialized immediately after `version`. | `bitcore-lib-blk/lib/transaction/transaction.js` |
| **Protocol version** | `src/node/protocol_version.h:12-18`, `src/net_processing.cpp:4149-4154` | `PROTOCOL_VERSION = 70016`, `MIN_PEER_PROTO_VERSION = 70016`. Peers below `70016` are disconnected. Do **not** copy LTC's `70011` cap (`bitcore-p2p` defaults to `70001` in `builder.js:22`). | `modules/blackcoin/p2p.ts` |

### 4. P2P Audit: Why Custom P2P Handling Is Required (Without Forking `bitcore-p2p`)

1. **`headers` message is 86 bytes/entry (not 81)**:
   - `net_processing.cpp:4900-4922` responds to `getheaders` with `std::vector<CBlock> vHeaders` serialized under `SER_NETWORK | SER_POSMARKER`.
   - Each entry is: `80`B header + `4`B `nFlags` + `1`B `vtx` count (`0x00`) + `1`B `vchBlockSig` length (`0x00`).
   - Vanilla `packages/bitcore-p2p/lib/messages/commands/headers.js:40-46` only reads the header + 1 byte `txn_count === 0` + `utils.checkFinished(parser)`, so it fails on the first `headers` response.
   - `block` messages do **not** need a custom command: `commands/block.js:28-41` delegates directly to `this.Block.fromRaw`/`fromBuffer` and `toRaw`/`toBuffer`.
2. **Unsupported P2P commands trigger silent disconnect**:
   - At protocol version `70016`, `blackcoin-more-284` sends to a 70016 peer: `wtxidrelay` and `sendaddrv2` after `VERSION` and before `VERACK` (`net_processing.cpp:4199`, `:4208`), `sendcmpct(high_bandwidth=false, version=2)` after receiving `VERACK` (`:4358`, plus HB transitions at `:1622`/`:1629`), and—subject to its normal chainwork/IBD gates—`sendheaders` (`MaybeSendSendHeaders`, `:6177-6186`) and `feefilter` (`MaybeSendFeefilter`, `:6193-6217`).
   - Two additional commands are conditional: `addrv2` is sent only if we advertise `sendaddrv2` (`peer.m_wants_addrv2` set at `:4442`, send at `:6158-6159`; vanilla `bitcore-p2p` never sends it), and `sendtxrcncl` only if the daemon runs with `-txreconciliation` (default off: `DEFAULT_TXRECONCILIATION_ENABLE=false`, `net_processing.h:27`; sent only with tx relay active and not addr-fetch/`-blocksonly` at `net_processing.cpp:4237-4249`). Register no-ops for both defensively.
   - None exist in `packages/bitcore-p2p/lib/messages/builder.js:40-62`.
   - Unknown commands throw in `messages/index.js:100-105`, and `peer.js:171-176` catches all errors and silently calls `self.disconnect()` with no log output.
3. **Vanilla-friendly fix using `this.messages.add(...)`**:
   - Inside `packages/bitcore-node/src/modules/blackcoin/p2p.ts`, pass `protocolVersion: 70016` (keep `70016`; older `70012` is disconnected by `MIN_PEER_PROTO_VERSION = 70016`), `Block`, `BlockHeader`, and `Transaction` from `bitcore-lib-blk` into `new this.bitcoreP2p.Messages(...)`.
   - **Pass the `Network` object, not a string name**, to **both** `Messages` and `Pool`:
     - `const blkNetwork = this.bitcoreLib.Networks.get(this.network);`
     - `packages/bitcore-p2p/lib/pool.js:54-62` and `peer.js:61-74` resolve string names against **Bitcoin's** `Networks` (defaulting to port `8333` / BTC magic). Passing the `Network` instance (`constructor.name === 'Network'`) skips that lookup and preserves Blackcoin's port, DNS seeds, and magic bytes.
     - `Message.toBuffer()` (`messages/message.js:35`) uses `this.network.networkMagic`.
   - Call `this.messages.add(key, name, Command)` (`packages/bitcore-p2p/lib/messages/index.js:107-110`) to:
     - Override `'headers'` with `BlackcoinHeadersMessage` (parses `nFlags` + `vtx` `0x00` + `vchBlockSig` `0x00`); it must call `Message.call(this, options)` and set `this.command = 'headers'`.
     - Register per-command no-op handlers via a factory `makeNoopMessage(command)` (accepting `(arg, options)`, calling `Message.call(this, options)`, setting `this.command = command`, no-op `setPayload()`, returning `Buffer.alloc(0)` from `getPayload()`) for the 7 commands `wtxidrelay`, `sendaddrv2`, `sendcmpct`, `addrv2`, `sendheaders`, `feefilter`, and `sendtxrcncl`.
   - Share the P2P configuration helper between `BlackcoinP2PWorker` and `BlackcoinVerificationPeer`.
   - *(Note: `Pool.PeerEvents` in `pool.js:117-120` does not re-emit these 7 commands, which is fine since they are no-ops to prevent silent disconnects.)*
   - This avoids both modifying `packages/bitcore-p2p` and maintaining a separate `packages/bitcore-p2p-blk` package.

### 5. PoS / Coinstake & Block Format Audit (`bitcore-node`)

#### Findings

| Area | Source | Impact on Blackcoin PoS |
| --- | --- | --- |
| **CRITICAL: Dual block binary formats** | `src/modules/bitcoin/syncWorker.ts:59-64` vs. `blackcoin-more-284/src/netmessagemaker.h:18` & `src/rpc/blockchain.cpp:805-813` | RPC `getblock [hash, 0]` returns disk format (`SER_NETWORK`, **no** `nFlags`), while P2P `block` messages use `SER_NETWORK \| SER_POSMARKER` (**with** 4-byte `nFlags`). Feeding both into the same `new Block(buf)` causes a 4-byte offset error on one sync path. |
| **Negative `tx.fee` on coinstake** | `src/models/transaction.ts:354-360` | PoS `vtx[1]` (`IsCoinStake()`) mints stake reward + fees (`outputAmount > inputAmount`), so `fee = totalInputs - outputAmount` is **negative** on every PoS block. |
| **False `NEG_FEE` errors** | `src/modules/bitcoin/VerificationPeer.ts:270-278` | `if (tx.fee < 0)` flags `{ type: 'NEG_FEE', err: true }` on every PoS block. |
| **`block.reward` always `0` on PoS blocks** | `src/models/block.ts:136` | Reads `block.transactions[0].outputAmount`. In PoS blocks, `vtx[0]` is a dummy empty coinbase (`0`); the real reward is minted in `vtx[1]` (coinstake). |
| **Corrupted `getBlockFee()` (both copies)** | `src/models/block.ts:242-259` & `src/providers/chain-state/internal/internal.ts:723-742` | Only skips `if (tx.coinbase) continue;`. Including coinstake's negative `fee` makes `feeTotal`, `mean`, `median`, and `mode` negative. A 2-tx PoS block (coinbase + coinstake only) bypasses `transactions.length <= 1` and reports pure negative reward as fee. Guard `feeRates.length === 0` to avoid `NaN` from `0 / 0`. |
| **Empty coinstake `vout[0]` address** | `src/models/transaction.ts:505-514` & `packages/bitcore-lib/lib/script/script.js:1192-1199` | `IsCoinStake()` requires `vout[0].IsEmpty()` (`blackcoin-more-284/src/primitives/transaction.h:382-386`). `output.script.toAddress(network)` returns `false`, so `.toString(true)` writes literal `"false"` as `address` on every coinstake `vout[0]` coin. (P2PK outputs in `vout[1+]` are already handled at lines `507-513`.) |
| **No `coinstake` flag in MongoDB** | `src/models/transaction.ts:95, 374` | `TxOp` only stores `coinbase: boolean`. Without knowing which tx is `coinstake`, `getBlockFee()` and `VerificationPeer` cannot cleanly distinguish PoS mints from bad negative-fee txs when reading from MongoDB. |

#### Already PoS-Safe

- `streamSpendOps` (`src/models/transaction.ts:574`): skips only `tx.isCoinbase()`, so coinstake staked inputs are properly marked spent.
- `UtxoMultiThreadSync` (`src/modules/bitcoin/sync.ts`): no coinbase/coinstake assumptions; only manages height queues and delegates to `callbacks.deserializeBlock` / `callbacks.processBlock`.
- `VerificationPeer` deepScan (`src/modules/bitcoin/VerificationPeer.ts:223-234`): `p2pBlock.transactions.slice(1)` skips only `vtx[0]`, so coinstake inputs are verified.
- P2PK output address extraction (`src/models/transaction.ts:507-513`).
- Wallet tx fee transform (`src/providers/chain-state/internal/transforms.ts:120`): checks `if (transaction.fee > 0)`, so negative coinstake fees do not emit bogus `'fee'` rows.

#### Vanilla-Friendly Fixes

1. **`packages/bitcore-lib-blk/`**:
   - **`index.js`**: rename the cloned version guard global/message from `_bitcore`/`bitcore-lib` to a unique key (e.g. `global._bitcoreBlk`, `bitcore-lib-blk`); otherwise requiring both `@bitpay-labs/bitcore-lib` and `@bitpay-labs/bitcore-lib-blk` in one process (as `crypto-wallet-core` does) throws `More than one instance of bitcore-lib found`.
   - **`lib/address.js`**: `Address._transformBuffer` validates networks by comparing `networkObj.xpubkey` with the buffer-detected network's `xpubkey` (`address.js:295`). Blackcoin regtest reuses mainnet's `xpubkey` (`0x0488b21e`) while testnet/regtest share Base58 prefixes `111`/`196`; `_classifyFromVersion` returns the first-registered network for shared prefixes, and testnet/regtest have different `xpubkey` versions (`0x043587cf` vs `0x0488b21e`), so valid Base58 addresses for whichever of `testnet`/`regtest` is registered second are rejected when that network is passed explicitly. The `xpubkey` equality also accepts wrong-network bech32 pairs that share an xpubkey (e.g. `blk1...` under explicit `regtest`, or `blrt1...` under explicit `livenet`). Validate the explicit network against the actual encoding instead (`pubkeyhash`/`scripthash` byte for Base58, `bech32prefix` HRP for bech32) and test all three networks' Base58/bech32 addresses.
   - Add `tx.isCoinstake()` matching `blackcoin-more-284`: `vin.length > 0 && !vin[0].isNull() && vout.length >= 2 && vout[0].satoshis === 0 && vout[0].script.chunks.length === 0`.
   - Expose two explicit `Block` deserializers matching `bitcore-p2p`'s `commands/block.js:29-41` (which checks `Block.prototype.fromRaw`/`toRaw` before calling static `Block.fromRaw`):
     - `Block.fromBuffer(buf)` — **disk format** (no `nFlags`), matching RPC `getblock [hash, 0]`.
     - `Block.fromRaw(buf)` — **wire format** (with `nFlags` under `SER_POSMARKER`), matching P2P `block` messages.
   - Define static `Block.fromRaw` as the wire parser, `Block.prototype.toRaw` as the wire serializer, and a truthy `Block.prototype.fromRaw` marker; keep `BlockHeader.toBuffer()` at 80 bytes.
   - Replace flat BTC `DUST_AMOUNT = 546` using Blackcoin's `DUST_RELAY_TX_FEE = 100000` sat/kvB and Core's serialized-size formula (`policy.cpp:27-64`): **`18,200` P2PKH / `18,000` P2SH / `9,800` P2WPKH / `11,000` P2WSH & P2TR / `19,200` P2PK / `0` unspendable**; apply per-script in both dust checks and change-output creation.
2. **`packages/bitcore-node/src/modules/blackcoin/`** (fully isolated — leaves `modules/bitcoin/`, `models/transaction.ts`, and `types/namespaces/Bitcoin/Transaction.ts` untouched):
   - `p2p.ts`: default `blockModel = BlackcoinBlockStorage` in constructor (`P2pManager` does not pass it), apply shared `configureBlackcoinP2P` (protocol `70016`, `Network` object, 86B `headers`, 7 per-command no-op messages, `MSG_WITNESS_TX`/`MSG_WITNESS_BLOCK` `GetData` upgrade), recreate `multiThreadSync` with `Block.fromBuffer(...)` (disk format) and re-attach `INITIALSYNCDONE`, and override `processTransaction()` to call `BlackcoinTransactionStorage.batchImport()`.
   - `VerificationPeer.ts`: apply shared `configureBlackcoinP2P` and default `blockModel = BlackcoinBlockStorage` in constructor; override `resync()` to call `this.blockModel.processBlock(...)` and wrap `super.validateDataForBlock(blockNum, tipHeight, false)` to filter out `NEG_FEE` errors where `tx.coinstake === true` (re-logging remaining errors when `log` is `true`).
   - `block.ts` (`BlackcoinBlock extends BitcoinBlock`, exporting `BlackcoinBlockStorage = new BlackcoinBlock()`): override `processBlock()` to call `BlackcoinTransactionStorage.batchImport()`; in `getBlockOp()`, `await super.getBlockOp(params)` and overwrite `op.updateOne.update.$set.reward` for PoS blocks using `{ chain, network, mintTxid, mintIndex }` `CoinStorage` input mapping/lookup (log + fall back on missing coins). The formula `coinstake.outputAmount - coinstakeInputTotal` matches Blackcoin's `getblockstats` `block_info.coinstake` (`src/rpc/blockchain.cpp:903,1007-1012`) and `TxToUniv` coinstake `reward` (`src/core_write.cpp:257-265`). Share `getBlackcoinBlockFee()` skipping both `coinbase` and `coinstake` (with a `feeRates.length === 0` guard).
   - `transaction.ts` (`BlackcoinTransactionModel extends TransactionModel`, exporting `BlackcoinTransactionStorage = new BlackcoinTransactionModel()`, `IBlkTransaction`, `isCoinstakeTx`): wrap `super.streamMintOps()` to convert remaining literal `'false'` addresses (non-P2PK outputs only — P2PK recovery runs first inside `super`) to `''`, and wrap `super.streamTxOps()` to persist `coinstake` (including copying `parentTx.coinstake` when present in the parent-chain branch).
3. **`packages/bitcore-node/src/providers/chain-state/blk/blk.ts`** (isolated file):
   - Declare `constructor(chain: string = 'BLK') { super(chain); }`, override `getFee()` (BLK/kvB), `getBlockFee()` (delegates to `getBlackcoinBlockFee()`), and `isValid()` (strip `blackcoin:` before address validation).

### 6. `bitcore-lib` vs. `bitcore-lib-ltc` vs. `blackcoin-more-284` Primitives Audit

**Base `bitcore-lib-blk` on `bitcore-lib`, not `bitcore-lib-ltc`:**
- `bitcore-lib-ltc` is missing 5 modules present in `bitcore-lib` and supported by `blackcoin-more-284`: `lib/crypto/schnorr.js`, `lib/crypto/taggedhash.js`, `lib/transaction/input/taproot.js`, `lib/transaction/sighashschnorr.js`, and `lib/message.js`.
- All `bitcore-lib-ltc` adds for PoW hashing is `scryptsy: "2.1.0"` and `Hash.scrypt` (`packages/bitcore-lib-ltc/lib/crypto/hash.js:88-92`).
- **Byte-order trap**: `bitcore-lib-ltc`'s `Hash.scrypt` returns `BufferUtil.reverse(Scrypt(...))` (big-endian), whereas `BlockHeader._getHash()` expects **little-endian** (the `hash`/`id` getter reverses it). Return the raw little-endian `scrypt` output in `bitcore-lib-blk` (do **not** copy LTC's `BufferUtil.reverse(...)`).

| Area | `blackcoin-more-284` Behavior | Required in `bitcore-lib-blk` |
| --- | --- | --- |
| **Header hash** | `src/primitives/block.cpp:14-26`: double-SHA256 if `nVersion > 6`, else `scrypt_1024_1_1_256`. | Add `scryptsy: "2.1.0"`. Compute `sha256sha256(header80)` for `version > 6`, else raw little-endian `scrypt(header80, 1024, 1, 1, 32)`. |
| **`nFlags` (wire-only)** | `src/primitives/block.h:32-33,40-44`, `src/chain.h:201-224`: 4-byte `uint32_t` serialized only under `SER_POSMARKER`, omitted under `SER_GETHASH` and disk format; bit 0 is `BLOCK_PROOF_OF_STAKE`. | `Block.fromBuffer(buf)` (disk, no `nFlags`) and `Block.fromRaw(buf)` (wire, with `nFlags`). Exclude `nFlags` from `_getHash()`, preserve it in wire round-trips. |
| **`vchBlockSig`** | `src/primitives/block.h:103-106`: varlen bytes appended after `vtx`. | Read/write `vchBlockSig` after `vtx` in both disk and wire formats. |
| **`getDifficulty()`** | `src/rpc/blockchain.cpp:80-98`: same `0x0000ffff / (bits & 0x00ffffff)` and shift-to-`29` loop as LTC. | Port LTC's `getDifficulty()` formula (optionally omit LTC's `toFixed(19)` rounding). |
| **Address / key network detection** | `src/kernel/chainparams.cpp:171-175,285-289,664-668`: regtest reuses mainnet `xpub/xpriv` (`0x0488b21e`/`0x0488ade4`), while testnet/regtest share Base58 prefixes `111`/`196`/`239`; `packages/bitcore-lib/lib/address.js:295` rejects networks when `xpubkey` differs, and `PrivateKey`/`HDPrivateKey`/`HDPublicKey` infer networks from first-matching version bytes. | Patch `address.js` `_transformBuffer` to validate by actual encoding (Base58 version byte; bech32 `bech32prefix` HRP) and include `isPayToTaproot()` in `toBuffer()`. Preserve explicit `network` across `PrivateKey`, `HDPrivateKey`, and `HDPublicKey` constructors, factories (`fromWIF`/`fromString`/`null` seed), derivation, and `toObject()`; check private-extended versions before `_validateNetwork()` in `HDPublicKey.getSerializedError()`. |
| **Dust & `OP_RETURN` policy** | `src/policy/policy.h:55,74`, `src/policy/policy.cpp:27-64,86-88`, `src/script/script.h:39,560-562`: `DUST_RELAY_TX_FEE = 100000` sat/kvB, `MAX_OP_RETURN_RELAY = 223` (full serialized `scriptPubKey`, 220B payload max), `IsUnspendable()` (`OP_RETURN` or `size > 10000`) has threshold `0`. | `Transaction.DUST_RELAY_TX_FEE = 100000`, `DUST_AMOUNT = 18200` (P2PKH), per-script `_getDustThreshold()` returning `0` for `IsUnspendable()`, null-safe `_hasDustOutputs()`, `Script.MAX_SCRIPT_SIZE = 10000`, and `Script.OP_RETURN_STANDARD_SIZE = 223` checked against `this.toBuffer().length`. |
| **`MerkleBlock` malformed proofs** | Partial/truncated proofs must fail validation; single-tx proofs must still extract the match. | Track `opts.invalid` in `MerkleBlock._traverseMerkleTree()` (including flag exhaustion off-by-one); validate root in `hasTransaction()`, reject empty/invalid trees, return `false` from `validMerkleTree()`/`hasTransaction()`, and validate before extracting matches in `filterdTxsHash()` (`8151649ce`). |
| **`FutureDrift` block timestamps** | `src/validation.cpp`: `+15s` post-Protocol V2, `+10m` pre-V2, `+24h` on regtest (not Bitcoin's `+2h`). | Network-aware `BlockHeader.validTimestamp()` matching Blackcoin `FutureDrift` (`8151649ce`). |
| **Tx consensus checks & v1 size** | `src/consensus/tx_check.cpp`: checks stripped/non-witness size vs `MAX_BLOCK_SIZE` and rejects non-coinbase/non-coinstake txs with empty outputs. | `Transaction.verify()` uses stripped size and rejects empty outputs for regular txs; `_estimateSize()` adds 4B `nTime` for `version < 2` (`8151649ce`). |
| **RBF disabled** | `blackcoin-more` disables BIP125 Replace-By-Fee. | Never signal RBF (`sequenceNumber` stays `0xffffffff`) in CWC `BLKTxProvider`, BWS `BlkChain.getBitcoreTx()`, and BWC `Utils.buildTx()` even when `replaceByFee`/`enableRBF` is passed (`8151649ce`). |
| **`tx.CURRENT_VERSION`** | `src/primitives/transaction.h:319`: `2` (matches `bitcore-lib`). | Keep `CURRENT_VERSION = 2`. New v2 txs carry no `nTime`. |
| **`tx.nTime` (`version < 2`)** | `src/primitives/transaction.h:233-237` and `src/script/interpreter.cpp:1334-1337, 1611-1614`: `uint32_t nTime` after `version` when `int32_t(version) < 2`, including legacy and BIP143 SegWit v0 sighash. | Read/write `nTime` when `(version \| 0) < 2` in `Transaction` (including `toObject`/`fromObject`) and `sighashwitness.js` only (`sighash.js` inherits `nTime` via `txcopy.toBuffer()`). |
| **Coinstake** | `src/primitives/transaction.h:382-386`: `vin.size() > 0 && !vin[0].prevout.IsNull() && vout.size() >= 2 && vout[0].IsEmpty()`. | Add `Transaction.prototype.isCoinstake()`. |
| **`MAX_MONEY`** | `src/consensus/amount.h:27`: `INT64_MAX` (no 21M cap). | Relax any 21M cap validation in `Transaction`. |
| **Taproot (BIP341/342)** | Supported (`WITNESS_V1_TAPROOT`, `SCRIPT_VERIFY_TAPROOT`, `SignatureHashSchnorr` at `interpreter.cpp:1490`); `GetScriptOp` (`src/script/script.cpp:306-356`) does not consume trailing bytes at `OP_SUCCESSx`. | Inherited from `bitcore-lib`, except: remove Bitcore's `Script.fromBuffer`/`toBuffer` `Opcode.isOpSuccess` rest-of-buffer special case (breaks legacy scripts) and pre-scan raw TAPSCRIPT leaf bytes for `OP_SUCCESSx` (`Interpreter.scanTapscriptOpSuccess`) before parsing the script. |
| **P2MR / BIP360** | Not yet in `blackcoin-more-284/src/script/solver.cpp` (`solver.cpp:165` stops at witness v1) or `bitcore-lib`. | None needed yet. |
| **Message magic** | `src/common/signmessage.cpp:24`: `'BlackCoin Signed Message:\n'` (capital `C`). | Replace `'Bitcoin Signed Message:\n'` in `lib/message.js`. |
| **URI scheme** | `lib/uri.js:111,206`: scheme is `'bitcoin:'` in parse validation and `toString()` | Change both to `'blackcoin:'` in `lib/uri.js` (and keep `URI.parse`/`toString` round-trip tested). |
| **Maturity (bonus note)** | `src/kernel/chainparams.cpp`: `nCoinbaseMaturity = 500` (mainnet), `10` (testnet/regtest). | Audit against `bitcore-node` maturity assumptions in layer #3. |

#### Verified Network Parameters (`src/kernel/chainparams.cpp`, `src/chainparamsbase.cpp`)

Only three networks are in scope (rollout order: **`regtest` → `testnet` → `mainnet`**). Do **not** add `testnet3`, `testnet4`, `testnet5`, or `signet`.

| Field | `regtest` | `testnet` | `livenet` (`mainnet`) |
| --- | --- | --- | --- |
| **P2P port** | `35714` | `25714` | `15714` |
| **RPC port** | `35715` | `25715` | `15715` |
| **Magic bytes** | `0x70352206` | `0xcdf2c0ef` | `0x70352205` |
| **Base58 `pubkeyhash`** | `111` (`0x6f`) | `111` (`0x6f`) | `25` (`0x19`) |
| **Base58 `scripthash`** | `196` (`0xc4`) | `196` (`0xc4`) | `85` (`0x55`) |
| **Base58 `privatekey`** | `239` (`0xef`) | `239` (`0xef`) | `153` (`0x99`) |
| **`bech32prefix`** | `'blrt'` | `'tblk'` | `'blk'` |
| **`xpubkey` / `xprivkey`** | `0x0488b21e` / `0x0488ade4` | `0x043587cf` / `0x04358394` | `0x0488b21e` / `0x0488ade4` |
| **Genesis hash** | `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d` | `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d` | `000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563` |
| **DNS seeds** | `[]` *(configured; `chainparams.cpp:624` has placeholder `dummySeed.invalid.`)* | `dnsseed.blackcoin.nl`, `dnsseed2.blackcoin.nl`, `electrum1.blackcoin.nl`, `electrum2.blackcoin.nl` | same 4 |

Note: `regtest` shares its `xpubkey`/`xprivkey` versions with `livenet` while sharing Base58 prefixes with `testnet`; inherited `bitcore-lib` address network detection compares `xpubkey` (`lib/address.js:295`) and must be adjusted as above so explicit network validation works for both Base58 (including `testnet`/`regtest` shared-prefix ambiguity) and bech32 (`livenet`/`regtest` xpubkey collision). Regtest/mainnet HD extended keys also share serialization version bytes, so keep passing the network explicitly through `crypto-wallet-core` derivation/address construction rather than relying on version-byte auto-detection.

### 7. `crypto-rpc` & `bitcore-node/src/rpc.ts` vs. `blackcoin-more-284` RPC Audit

`blackcore` has **two separate UTXO RPC clients**:
1. `packages/bitcore-node/src/rpc.ts` — used at runtime by `bitcore-node` (`InternalStateProvider`, `PruningService`), alongside direct HTTP in `syncWorker.ts`. (`bitcore-node` does **not** use `crypto-rpc` for UTXO chains.)
2. `packages/crypto-rpc/lib/btc/BtcRpc.ts` — used by standalone/external consumers (e.g., `LtcRpc` is a 15-line subclass of `BtcRpc`).

#### Critical Finding: Zero Fee-Estimation RPCs in `blackcoin-more-284`

- `blackcoin-more-284/src/rpc/fees.cpp:30-32` has an empty `RegisterFeeRPCCommands(CRPCTable& t) {}` — neither `estimatesmartfee` nor `estimatefee` exists anywhere in `src/rpc/` or `src/wallet/rpc/`.
- Both `InternalStateProvider.getFee()` (`internal.ts:510-520`) and `BtcRpc.estimateFee()` (`BtcRpc.ts:242-250`) will fail with RPC `-32601 Method not found` unless overridden.
- Available fee sources in `blackcoin-more-284`:
  - `getnetworkinfo` → `relayfee` (`BLK/kvB`, `src/rpc/net.cpp:702`; help text at `:651`)
  - `getmempoolinfo` → `mempoolminfee` & `minrelaytxfee` (`BLK/kvB`, `src/rpc/mempool.cpp:681-682`; help at `:701-702`)

#### RPC Compatibility Matrix

| RPC Method | Caller | Exists in `blackcoin-more-284`? | Notes |
| --- | --- | --- | --- |
| `estimatesmartfee` | `internal.ts:510-520`, `BtcRpc.ts:242-250` | **No** | Must override `getFee()` / `estimateFee()`. |
| `estimatefee` | `rpc.ts:118-120` (BCH only) | **No** | N/A if `BLKStateProvider` overrides `getFee()`. |
| `getaddressesbyaccount` | `rpc.ts:106-108` (unused) | **No** | Removed legacy RPC; not called in `bitcore-node`. |
| `getblock` | `rpc.ts:80-82`, `syncWorker.ts:62`, `BtcRpc.ts:332-334` | **Yes** | Verbosity `0` returns disk format (no `nFlags`), unlike P2P `block`. |
| `getblockcount` | `pruning.ts:303`, `rpc.ts:76-78` | **Yes** | `rpc.ts:38` uses truthy `if (res.body.result)`, treating `0` as an error. |
| `getblockhash` / `getbestblockhash` / `getchaintips` | `rpc.ts`, `BtcRpc` | **Yes** | Matches Bitcoin Core. |
| `getrawtransaction` | `pruning.ts:163`, `BtcRpc.ts:313-322` | **Yes** | Verbosity `0`/`1`/`2` supported (`src/rpc/rawtransaction.cpp:261-277`). |
| `sendrawtransaction` | `internal.ts:528`, `BtcRpc.ts:324-326` | **Yes** | Argument `maxfeerate` in `BLK/kvB`; default `DEFAULT_MAX_RAW_TX_FEE_RATE = COIN/10 = 0.1 BLK/kvB` (`node/transaction.h:27`); explicit values `>= 1 BLK/kvB` are rejected by `ParseFeeRate` (`rpc/util.cpp:95-99`). `InternalStateProvider`/`BtcRpc` do not pass `maxfeerate`, so the 0.1 BLK/kvB default applies. |
| `decodescript` / `validateaddress` / `gettxout` | `rpc.ts`, `BtcRpc` | **Yes** | Matches Bitcoin Core. |
| `getblockchaininfo` / `getnetworkinfo` / `getmempoolinfo` | `BtcRpc`, fee fallback | **Yes** | Use `mempoolminfee` / `relayfee` for fee estimates. |
| `listtransactions` / `sendmany` / `signrawtransactionwithkey` / `walletpassphrase` / `walletlock` | `BtcRpc` wallet helpers | **Yes** | `walletpassphrase` adds optional 3rd param `stakingonly` (`src/rpc/client.cpp:73`; implemented at `src/wallet/rpc/encrypt.cpp:22,74`). |

#### Subtle Quirks & Vanilla-Friendly Fixes

- **`bitcore-node/src/rpc.ts:38`**: truthy `else if (res.body.result)` mishandles `0`, `false`, or `""` (e.g., `getblockcount` at genesis height `0`).
- **`BtcRpc.ts:279-288` (`getTransaction({ detail: true })`)**: computes `tx.fee = totalInputValue - totalOutputValue` without checking coinstake (returns negative `fee` on PoS coinstakes). Blackcoin's RPC `TxToUniv` already reports coinstake mints as `reward` instead of `fee` when undo data is present (`src/core_write.cpp:257-265`), and only exposes `fee` for non-coinstake txs.
- **No `feeModes` edit needed**: skip adding `BLK` to `src/routes/api/fee.ts` (no `CONSERVATIVE`/`ECONOMICAL` modes exist in `blackcoin-more-284`).
- **Isolated implementations**:
  - `packages/bitcore-node/src/providers/chain-state/blk/blk.ts`: override `getFee()` to read `getmempoolinfo` (`mempoolminfee` / `minrelaytxfee`) or `getnetworkinfo` (`relayfee`), cached with `CacheStorage.getGlobalAndRefresh` using the same key/TTL and `Event.lastBlockTime` stale marker as `internal.ts:513-519`, returning `{ feerate, blocks: target }` with `feerate` in `BLK/kvB`.
  - `packages/crypto-rpc/lib/blk/BlkRpc.ts` + 1 line in `lib/index.ts` *(implemented & verified)*: subclasses `BtcRpc` (mirroring `LtcRpc`), overrides `estimateFee()` to call `this.asyncCall('getmempoolinfo', [])` (fallback `minrelaytxfee`, then `this.asyncCall('getnetworkinfo', [])` `relayfee`) and convert `BLK/kvB` → sat/byte, and overrides `getTransaction({ detail: true })` to return early on `coinbase`, detect PoS coinstakes (`coinstake=true`, `reward`, `fee=0`), and use integer satoshis.

### 8. Remaining `bitcore-node` Paths Audit (`internal.ts`, `routes/api/*`, `services/*`)

| Area | Source | Status / Impact for Blackcoin (`BLK`) |
| --- | --- | --- |
| **Maturity NOT enforced** | `src/models/coin.ts:68-96`, `internal.ts:496-506`, `blackcoin-more-284/src/consensus/tx_verify.cpp:181-199` | `CoinStorage.getBalance()` counts all unspent coins with `mintHeight >= 0` as `confirmed`. `streamWalletUtxos()` returns `confirmations` and `coinbase`, leaving maturity checks to clients. `blackcoin-more-284` enforces `nCoinbaseMaturity = 500` on mainnet (`10` on testnet/regtest) for **both** `coin.IsCoinBase()` and `coin.IsCoinStake()` (after Protocol V3.1/V3.2), so wallets must treat both coinbase and coinstake coins with `< 500` confirmations as immature—making it worthwhile to persist `coinstake` on coins/txs. |
| **`/valid/:input` misses `blackcoin:`** | `internal.ts:693-696` | `extractAddress()` only strips `/^(bitcoincash:\|bchtest:\|bitcoin:)/i`. Override `isValid()` in `BLKStateProvider` to strip `blackcoin:`. |
| **`Validation.validateAddress()` coupling** | `internal.ts:683-686, 693-696`, `src/routes/api/wallet.ts:111` | Both `/valid/:input` and `POST /wallet/:pubKey` require `@bitpay-labs/crypto-wallet-core`'s `src/validation/blk/index.ts`. |
| **`PruningService` omits `protocol`** | `src/services/pruning.ts:105` | `new RPC(username, password, host, port)` drops `config.rpc.protocol` (breaks HTTPS RPC in pruning). Otherwise compatible (`getTransaction` handles `-5`, `getBlockHeight`). |
| **Low-impact upstream quirks** | `internal.ts:500, 535`, `src/routes/api/tx.ts:138, 172` | `if (c.mintHeight && c.mintHeight >= 0)` treats height `0` as falsy; `getCoinsForTx()` omits `{ chain, network }` in `findOne({ txid })`; `tx.ts` sets a 1-month cache header once `tip.height - tx.blockHeight > 100`. |

- **Already chain-agnostic (zero edits needed)**: `src/routes/api/{address,block,stats,tx,valid,wallet}.ts` (`tx.ts` only special-cases `SOL`), `src/services/socket.ts`, `src/services/event.ts`, and core `InternalStateProvider` queries.
- **Keep `internal.ts`, `routes/api/*`, and `services/*` vanilla**: declare `constructor(chain: string = 'BLK') { super(chain); }` and override just **3 methods** in `BLKStateProvider` (`packages/bitcore-node/src/providers/chain-state/blk/blk.ts`):
  1. `getFee()` — call `getmempoolinfo` / `getnetworkinfo`.
  2. `getBlockFee()` — skip both `coinbase` and `coinstake` + guard `feeRates.length === 0`.
  3. `isValid()` — strip `blackcoin:` before calling `Validation.validateAddress()`.

### 9. `crypto-wallet-core` Audit

The cleanest layer in the monorepo — small wrappers plus 1-line registry entries.

#### Two Important Deviations from Copying `LTC` Blindly

1. **Derivation path (`src/derivation/paths.ts`)**: `LTC` uses `default: "m/44'/2'/"`, whereas `blackcoin-more-284/src/wallet/walletutil.cpp:84` derives mainnet at **`10'` (SLIP-0044)** and testnet/regtest at **`1'`**. Mirror `BTC`/`BCH`:
   ```ts
   BLK: {
     mainnet: "m/44'/10'/",
     livenet: "m/44'/10'/",
     default: "m/44'/1'/"
   }
   ```
2. **Signed-message magic (`src/message/index.ts:8-12`)**: `btc`, `bch`, `doge`, and `ltc` all share `BtcMessage` (`src/message/` contains only `btc.ts`, `eth.ts`, `sol.ts`, and `xrp.ts`). Do **not** map `blk: new BtcMessage()` — add a flat `src/message/blk.ts` exporting `BlkMessage` using `BitcoreLibBlk.Message` (`'BlackCoin Signed Message:\n'`).

#### New Isolated Files
- `src/derivation/blk/index.ts` — extends `AbstractBitcoreLibDeriver` with `bitcoreLib = BitcoreLibBlk`.
- `src/transactions/blk/index.ts` — exports `BLKTxProvider extends BTCTxProvider` with `lib = BitcoreLibBlk` (override `create` to budget Blackcoin's 100 sat/B minimum fee via `feePerByte`; v2 txs carry no `nTime`).
- `src/validation/blk/index.ts` — implements `IValidation` using `BitcoreLibBlk.Address` and `BitcoreLibBlk.URI` (required by `bitcore-node`'s `/valid/:input` and `POST /wallet/:pubKey`).
- `src/message/blk.ts` — exports `BlkMessage` using `BitcoreLibBlk.Message`.

#### Minimal 1-Line Edits
- `package.json` (`@bitpay-labs/bitcore-lib-blk`), `src/index.ts` (export `BitcoreLibBlk`)
- `src/constants/chains.ts:2` (add `'blk'` to `UTXO_CHAINS` — auto-populates `CHAINS` & `MULTISIG_CHAINS`)
- `src/constants/units.ts` (`blk`: `toSatoshis: 100000000`, `full: 8/8`, `short: 6/2`)
- `src/derivation/paths.ts`, `src/derivation/index.ts`, `src/transactions/index.ts`, `src/validation/index.ts`, `src/message/index.ts`
- Tests: `test/address.test.ts`, `test/transactions.test.ts`, `test/validation.test.ts`

### 10. `packages/insight` Explorer UI *(Implemented — Running Locally on `:4000/insight/`)*

Insight is isolated outside the root workspace graph with its own lockfile and toolchain (`react@18.1.0`, `react-scripts@5.0.1`, `typescript@4.6.3`), served via `blackcore-insight-mainnet` (`127.0.0.1:4000:4000`, `302 / → /insight/` matching `<BrowserRouter basename={'/insight'}>` in `src/App.tsx:26`).

#### Implemented Wiring
- **Env-driven config (`src/utilities/constants.ts`)**: `REACT_APP_API_ROOT`, `REACT_APP_API_ROOT_ETH`, `REACT_APP_SUPPORTED_CURRENCIES`, `REACT_APP_SHOW_TESTNET_TILES`, `colorCodes.BLK`/`TBLK`, and CoinPaprika URLs.
- **Local logo (`src/assets/images/BLK.svg` + `getCurrencyLogo()`)**: wired across `currency-tile.tsx`, `chain-header.tsx`, `pill.tsx`, `sup-currency-logo.tsx`, and `pages/search.tsx`.
- **Search (`src/utilities/search-helper-methods.ts`)**: `BLK` mainnet (`B`/`b`, `blk1…`), testnet (`tblk1…`, shared `[2mn]`), 64-hex hashes, and heights.
- **Price feed (CoinPaprika, no key, `access-control-allow-origin: *`)**: live spot (`tickers/blk-blackcoin`) and 24h sparkline (`historical?start=<now-23h>&interval=1h`, returning **23** hourly points — matching upstream's hardcoded `'23 Hours'` dropdown in `chain-header.tsx:88`) wired for `BLK` mainnet with `[0]?.rate` guards and 5-decimal sub-\$1 formatting; Exchange Rate card is hidden on `testnet` (`tBLK`). `PriceMetadataSpan` (`graph-metadata-spans.tsx:30-42`) returns `null` when `!lastPrice || prices.length < 2 || !startPrice` and clamps with `Math.max(0, prices.length - hours)`. Caveats: free tier `20,000` req/month, HTTP `402` for `start` > 24h, outlier `ath_price` (`$629.69`) / low `volume_24h` (~`$4.49`).
- **PoS / Coinstake & upstream block-nav fixes**: `coinstake?: boolean` (`models.ts`), `POS REWARD` display instead of negative fees (`transaction-summary.tsx`, `transaction-details.tsx`), `Empty (PoS marker)` for `address === ''` (`transaction-details.tsx`, `getAddress()`), `isOpReturn` empty-script guard, `tx.outputs[0]?.mintHeight` guard (`block-details.tsx`), `coinstake` preservation (`pages/transaction.tsx`), and 2 upstream `block-details.tsx` fixes (`_summary.hash || block` before `/coins/100/1` + resetting `pageNumber` to `1` and clearing stale state on `[baseUrl, block]` change with `requestIdRef` gating for initial and `loadMore()` responses and scoped `nProgress.done()`).
- **Build note**: resized Colima to `4 CPUs / 6 GiB RAM` (`5.772 GiB` Docker limit) — Insight builds in `11s` (`main.9cdc85cf.js`). On default `2 GiB` VMs, pass `GENERATE_SOURCEMAP=false` and `NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=900"` to avoid OOM-killing `blackcore-mongo`.
- **`getLib()` note**: used only for generic `new lib.Script(vout.script)` decoding in `transaction-details.tsx`, so `@bitpay-labs/bitcore-lib-blk` does not need to be added to Insight's standalone lockfile.

### 11. Summary: Which `-blk` Packages Are Actually Needed

| Package | Needed? | Why / Version |
| --- | --- | --- |
| `packages/bitcore-lib-blk` | **Yes (only new `-blk` workspace package)** | Based on `bitcore-lib` (not `bitcore-lib-ltc`) + `scryptsy: "2.1.0"`. Pin `"version": "11.12.2"` to match the monorepo so npm workspaces link `"^11.11.2"` / `"11.12.2"` locally without `file:` references inside the root workspace. |
| `packages/bitcore-p2p-blk` | **No** | Keep `packages/bitcore-p2p` vanilla and register `headers` + the 7 no-op commands (`wtxidrelay`, `sendaddrv2`, `sendcmpct`, `addrv2`, `sendheaders`, `feefilter`, `sendtxrcncl`) via `this.messages.add(...)` inside `packages/bitcore-node/src/modules/blackcoin/p2p.ts`. |
| `bitcore-mnemonic-blk` / `bitcore-client-blk` / `bitcore-node-blk` | **No** | BIP39 mnemonics are chain-agnostic; `bitcore-client` uses `crypto-wallet-core`; Blackcoin plugs into `bitcore-node` via `src/modules/blackcoin/` and `src/providers/chain-state/blk/`. |

All other Blackcoin code lives in small per-chain subdirectories inside existing packages:
- `packages/crypto-wallet-core/src/{derivation,transactions,validation}/blk/index.ts` and `src/message/blk.ts`
- `packages/crypto-rpc/lib/blk/BlkRpc.ts`
- `packages/bitcore-node/src/modules/blackcoin/` (`index.ts`, `transaction.ts`, `block.ts`, `p2p.ts`, `VerificationPeer.ts`)
- `packages/bitcore-node/src/providers/chain-state/blk/blk.ts`

#### Upstream Merge & Drift Workflow

- **Why this layout merges cleanly**: `bitcore-lib`, `bitcore-p2p`, `modules/bitcoin/`, `models/transaction.ts`, `types/namespaces/Bitcoin/Transaction.ts`, `internal/`, `BtcRpc`, and `BTCTxProvider` remain completely untouched, so upstream bug fixes/perf improvements flow in via subclassing with only 1-line registry entries as potential conflict sites.
- **Silent drift to watch**: Because `bitcore-lib-blk` is copied from `bitcore-lib` (re-exporting individual modules breaks internal `require('./networks')` and `instanceof` checks), upstream fixes inside `packages/bitcore-lib` will **not** land in `bitcore-lib-blk` automatically. (This is the same drift that left `bitcore-lib-ltc` missing Schnorr/Taproot/`message.js`.)
- **On each upstream merge**:
  1. Check `git log <old>..<new> -- packages/bitcore-lib` to spot security, script, Taproot, or future BIP360/P2MR fixes worth porting.
  2. Keep `bitcore-lib-blk` diffs confined to the minimal files (`index.js`, `networks.js`, `address.js`, `privatekey.js`, `hdprivatekey.js`, `hdpublickey.js`, `crypto/hash.js`, `block/blockheader.js`, `block/block.js`, `block/merkleblock.js`, `transaction/transaction.js`, `transaction/sighashwitness.js`, `script/script.js`, `script/interpreter.js`, `message.js`, `uri.js`) so diffing against `packages/bitcore-lib` stays straightforward.
- **Revisit `bitcore-p2p-blk` only if** external npm consumers need standalone Blackcoin P2P support, or `blackcoin-more` diverges in framing beyond what `this.messages.add(...)` can override.

### 12. Rollout & Regtest Testing Plan

Target rollout order: **`regtest` → `testnet` → `mainnet`** (no `testnet3`, `testnet4`, `testnet5`, or `signet`).

- **Daemon binary**: `blackcoin-more-284/src/blackmored` is already built locally.
- **Regtest parameters**: P2P `35714`, RPC `35715`, magic `0x70352206`, bech32 `blrt`, `nLastPOWBlock = 0x7fffffff`, `nCoinbaseMaturity = 10`, Taproot `ALWAYS_ACTIVE` from height `0`.
- **Covered by regtest PoW blocks**: `70016` handshake + 7 no-op handlers (5 default commands plus conditional `addrv2`/`sendtxrcncl`), 86B `headers`, dual `block` formats (P2P `nFlags` vs. RPC `getblock [hash, 0]`), empty `vchBlockSig` and v2 coinbase (`generatetoaddress` creates v2 txs without `nTime`), Taproot, `getFee()` via `getmempoolinfo`/`getnetworkinfo`, `/valid/:input` (`blackcoin:`), address/UTXO/balance APIs, and single-/multi-thread sync.
- **PoS coinstake & v1 tx coverage gap**: `generatetoaddress` only mines PoW blocks and new regtest txs are v2. Live staking on regtest *(verified in Phase 5 — `191/191` blocks passing `BlackcoinVerificationPeer`, including PoS blocks from height `154`)* covers PoS `block.reward`, negative coinstake `tx.fee`, `coinstake: true`, `getBlockFee()`, `vchBlockSig`, and empty `vout[0]` `""` handling end-to-end; cover historical v1 `nTime`/legacy/BIP143 sighashes with Phase 1 unit vectors and real testnet/mainnet blocks.
- **P2P vs RPC witness-size fix**: upstream `bitcore-p2p` requests `MSG_BLOCK` (`2`) rather than `MSG_WITNESS_BLOCK` (`0x40000002`); `src/modules/blackcoin/p2p.ts` upgrades `TX`/`BLOCK` `getdata` requests to `MSG_WITNESS_TX`/`MSG_WITNESS_BLOCK` (zero upstream edits), achieving full P2P vs RPC parity across `size`, `reward`, `transactionCount`, `coinstake`, `fee`, `address`, and `feeData`.
- **Local prerequisites when running**: MongoDB (via Docker), `npm@11.20.0` (or running `blackcore` in Docker, since local `npm` is `12.2.3`), and `BITCORE_CONFIG_PATH` pointing to a separate `blackcore.regtest.config.json`.
- **Consumer-layer & `bwsKeys` regtest E2E *(verified)***: `bitcore-client`, `bitcore-cli`, `bitcore-wallet-client`, and `bitcore-wallet-service` are implemented and verified against `blackcore-node` + staked `blackmored -regtest`. Privileged Socket.IO room (`/BLK/regtest/wallets`, `bwsKeys`) and `x-reprocess` header authentication are live-verified: bad `bwsKey` rejected (`Authentication failed`), valid `bwsKey` received live mempool `coin`/`tx` and `block` push events (using leading-slash rooms matching `v8.ts:94` / `socket.ts:134-176`), and `POST /api/BLK/regtest/wallet/:pubKey` returned `401` on bad `x-reprocess` and `200` on valid `bwsKeys[0]` `x-reprocess`. Note: `bitcore-node` emits `coin`/`tx` events only at mempool height `< SpentHeightIndicators.minimum` (`-1`), so on an actively staking regtest node a tx mined before `blackmored`'s P2P `tx` `inv` trickle interval fires emits only `block`.
- **Phase 6 `testnet` validation *(core complete — see `agent/ClientTesting.md` & `agent/implementation_plan.md`)***: Synced real testnet (`192.168.0.207:25714/25715`, `/Blackcoin More:28.4.2/`, protocol `70016`, `-txindex=1`, tip `3,085,212`, no wallet loaded) from genesis `0` to `69,207` (`~1,025–1,085 blocks/min`, `threads: 4`), covering scrypt genesis (`version: 1`), v7 double-SHA256 PoW (`version: 7`), historical `v1` `nTime` spends (block `49`), real PoS blocks, and modern `version: 536870912` blocks. `BlackcoinVerificationPeer` passed **`402/402`** (`0..200`, `2000..2200`); `BlkRpc`, REST (`/block/0`, `/block/1`, `/fee/2`, `/valid/blackcoin:`), `bwsKeys`, `bcmonitor` (`blk.testnet` scoped), BWC (`P2WPKH` `tblk1q...`), `bitcore-client` (`p2wpkh` `tblk1q...`), `bitcore-cli` (`mytestnet` `1-of-1 [BIP44 P2WPKH]`), and `bitcore-lib-blk` all verified live. Clean from-scratch rebuild (`rm -rf build ts_build` + `npm ci --no-audit --no-fund`, `3,273` packages) passed **`9/9` compiled workspaces** (incl. `bitcore-contracts`). Node/BWS/clients containers were then removed and all `10` non-system MongoDB databases dropped. Open: live `tBLK` spends (needs funded wallet/faucet), indexing beyond `69,207` to tip `3,085,212`, and `packages/insight` (`BLK` + `tBLK` only).
- **Audit & hardening commit (`8151649ce`, `11.12.2`)**: Audited all 71 commits from `bdf5d3174` back through `0ce0b3e33` against `blackcoin-more-284`; fixed `FutureDrift` (`+15s` post-V2 / `+10m` legacy / `+24h` regtest), stripped tx size + empty-output checks in `Transaction.verify()`, 4B `nTime` in v1 `_estimateSize()`, `MerkleBlock` single-tx proof + root/flag validation, and disabled BIP125 RBF signaling across CWC/BWS/BWC. Recompiled `crypto-wallet-core`, `bitcore-wallet-service`, `bitcore-wallet-client`, and `bitcore-node` cleanly in Docker; targeted BLK suites passed **`29/29`** (`bitcore-lib-blk` full suite: `2,705 passing, 1 pending`). Live `blackcore-node-mainnet` resolves `@bitpay-labs/bitcore-lib-blk@11.12.2` and `@bitpay-labs/crypto-wallet-core@11.12.2`.
- **Phase 7 `mainnet` rollout *(in progress — stack live & cross-era spot-checks passed)***: Running on dedicated `blackcore-mainnet` Docker network against `192.168.0.207:15714/15715` (`/Blackcoin More:28.4.2/`, `70016`, `txindex` + `coinstatsindex` synced at `6,160,649`+, `listwallets: []`), with `blackcore-clients-mainnet` configured with `EDITOR=cat` and `BITCORE_CLI_NETWORK=mainnet`. Live smoke checks passed (`/block/0`, `/fee/2`, `/valid/blackcoin:`, BWC `blk1q…`, `bitcore-client` `blk1q…`). `BlkRpc` + `bitcore-lib-blk` cross-era spot-checks passed **12/12** across `0` (v1 scrypt genesis), `1`/`10,000` (v6 scrypt PoW), `10,001`/`10,002` (first PoS + v1 spends), `1M`/`2M`/`3M`/`4M` (v7/BIP-9 PoS v1), `5M` (BIP-9 PoS **v2**), tip `6,160,653` (PoS `536870916`, 30 txs, v2), `estimateFee()` → `100`, and missing tx → `null` (`headerHashMatch: true`, `parsedSize === size`, `powOk: true` on PoW). Test 2 verified `blackcore_mainnet` invariants at `0..4,000` (`4,001` blocks, `26,118` txs, `88,188` coins, all 5 error counts `0`) and `BlackcoinVerificationPeer` **`402/402 passed, 0 failed`** (`0..200`, `3,800..4,000`), plus the **real PoW→PoS transition** (first PoS block overall is `5,001`; `5,001..10,000` is hybrid PoW/PoS with `2,553` PoS blocks; `nLastPOWBlock = 10000`, first pure-PoS block is `10,001`; test DB synced through height `17,358`, `17,360` blocks, `77,893` txs, `9,912+` coinstakes, `255,940` coins, all 5 error counts `0`, `BlackcoinVerificationPeer` **`201/201 passed, 0 failed`** on `10,000..10,200`, block `10,001` `reward: 31,870,337` / coinstake `fee: -31,870,337` / empty `vout[0]: ""`). Test 3 verified `bwsKeys` Socket.IO auth (`bad`/`bad-sig` rejected, `valid` joined), `x-reprocess` (`401`/`200`), `allowRegtest` disabled (`Regtest is not allowed`), `validateAddress()` (**8/8**), and `parseXPubKeyForNetwork()`/`compareNetworks()` (**5/5**). Test 5 deep-verified all **30 txs / 62 outputs** in live tip block `6,160,653` (`9,628B`, `v2`, SegWit coinbase `149`/`122` `vsize`, coinstake `fee: -150,904,400` = `1.50 BLK + 28×32,300`, `0` txid/size/version/addr mismatches). Live **Protocol V2 (`v7`)** transition verified at `319,000` (`2014-08-03T08:13:45Z` = `nProtocolV2Time = 1407053625`, `v6`, `0x1d01e8de`) → `319,001` (`v7`, double-SHA256) → `319,002` (`posLimitV2` reset `0x1b00ffff`; `987` `v7` blocks indexed at `319,965`, `0` unprocessed / `0` bad fees). Note: **Protocol V3** fixed `1.5 BLK` (`COIN * 3 / 2`) + fees activates at **`nProtocolV3Time = 1444028400` (`2015-10-05T07:00:00Z`)**, not height `325,000`. Note: mainnet `nCoinbaseMaturity = 500`.
