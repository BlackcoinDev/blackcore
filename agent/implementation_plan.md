# Blackcore (`BLK`) Implementation Plan

> Based on the stack, P2P, PoS/coinstake, primitives, RPC, `bitcore-node`, `crypto-wallet-core`, and `insight` audits documented in [`architecture.md`](architecture.md).

## Goals & Constraints

- **Target repos**: `blackcore` (upstream BitPay Bitcore `11.12.1`) + `blackcoin-more-284` (`src/blackmored` already built locally).
- **Networks in scope (rollout order)**: **`regtest` → `testnet` → `mainnet` (`livenet`)** only. Do **not** add `testnet3`, `testnet4`, `testnet5`, or `signet`.
- **Keep upstream merges painless**:
  - Add only **one** new `-blk` workspace package: `packages/bitcore-lib-blk` (no `bitcore-p2p-blk`).
  - Put all other Blackcoin code in isolated `blk` / `blackcoin` subdirectories or subclasses.
  - Keep edits to existing upstream files to minimal 1-line registry/config entries.
  - Do **not** bulk-rename `bitcore` / `@bitpay-labs/*` to `blackcore`.
- **Protocol version**: Keep **`70016`** (older `70012` is disconnected by `blackcoin-more-284`).

---

## Phase 0 — Environment & Config Setup

1. **Execution environment (decided: Docker)**:
   - Run `npm ci` / compile / tests inside Docker (`Dockerfile` already pins `node:26.13.1` + `npm@11.20.0`; no local `nvm`/`fnm` needed).
2. **Start MongoDB** via Docker (default port `27017`; `mongod` is not installed locally).
3. **Create standalone config files** (leave upstream `bitcore-test.config.json` and `docker-compose.yml` untouched):
   - `blackcore.regtest.config.json` (used via `BITCORE_CONFIG_PATH`).
   - `docker-compose.blackcoin.yml` override if running in Compose.
4. **Do not install dependencies** until ready to execute Phase 1+.

---

## Phase 1 — `packages/bitcore-lib-blk` (New Workspace Package)

Copy from **`packages/bitcore-lib`** (not `bitcore-lib-ltc`, so Schnorr, Taproot, tagged hashes, and `message.js` are preserved).

### Package Metadata
- `package.json`:
  - `"name": "@bitpay-labs/bitcore-lib-blk"`
  - `"version": "11.12.1"` (matches monorepo so workspaces link locally via semver ranges)
  - Add dependency `"scryptsy": "2.1.0"` (already present in root `package-lock.json` via `bitcore-lib-ltc`; update lockfile in Docker with `--include=optional` per `SETUP.md`).
- Root `package.json`: add `"packages/bitcore-lib-blk"` to `workspaces` (1-line edit).
- Optional `docker-compose.test.local.yml`: add `node_modules_bitcore_lib_blk` volume (1-line edit).

### Minimal File Diffs vs. `packages/bitcore-lib`
1. **`lib/networks.js`**: define **only** `livenet` (`mainnet`), `testnet`, and `regtest`:
   - `regtest`: port `35714`, magic `0x70352206`, pubkey `111`, script `196`, privkey `239`, bech32 `'blrt'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `dnsSeeds: []`, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d`.
   - `testnet`: port `25714`, magic `0xcdf2c0ef`, pubkey `111`, script `196`, privkey `239`, bech32 `'tblk'`, xpub `0x043587cf`, xprv `0x04358394`, `blackcoin.nl` DNS seeds, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d`.
   - `livenet` (`mainnet`): port `15714`, magic `0x70352205`, pubkey `25`, script `85`, privkey `153`, bech32 `'blk'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `blackcoin.nl` DNS seeds, genesis `000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
2. **`lib/crypto/hash.js`**: add `Hash.scrypt(buf)` returning **raw little-endian** `scrypt(buf, buf, 1024, 1, 1, 32)` (do **not** copy LTC's `BufferUtil.reverse(...)`).
3. **`lib/block/blockheader.js`**:
   - Add optional `flags` (`uint32_t`, default `0`) with explicit disk (80B) vs. wire (84B, `SER_POSMARKER`) reader/writer methods.
   - `_getHash()`: double-SHA256 of the 80-byte disk header when `version > 6`, otherwise little-endian `Hash.scrypt(header80)`. Never include `flags` in hash.
   - Port `getDifficulty()` formula from LTC (identical to `blackcoin-more-284/src/rpc/blockchain.cpp:80-92`).
4. **`lib/block/block.js`**:
   - Read/write trailing varlen `blockSig` (`vchBlockSig`) after `transactions`.
   - Expose two explicit deserializers:
     - `Block.fromBuffer(buf)` — **disk format** (no `nFlags`), matching RPC `getblock [hash, 0]`.
     - `Block.fromRaw(buf)` — **wire format** (with `nFlags` under `SER_POSMARKER`), matching P2P `block` messages (`bitcore-p2p` prefers `fromRaw`).
   - Align `toBuffer()` / `toRaw()` consistently with `size` reporting.
5. **`lib/transaction/transaction.js`**:
   - Keep `CURRENT_VERSION = 2` and **always create/sign new transactions as v2** (never v1).
   - Keep **read/deserialization** (and txid/sighash) support for historical v1 transactions: when `(version | 0) < 2` (signed int32 comparison), read/write `uint32_t nTime` immediately after `version` so syncing/verifying historical `testnet`/`mainnet` blocks works.
   - Add `Transaction.prototype.isCoinstake()`: `inputs.length > 0 && !inputs[0].isNull() && outputs.length >= 2 && outputs[0].satoshis === 0 && outputs[0].script.chunks.length === 0`.
   - Relax Bitcoin's 21M `MAX_MONEY` cap to match `INT64_MAX` (`src/consensus/amount.h:27`) — set as the **string** `'9223372036854775807'` (not a JS number literal, which overflows `Number.MAX_SAFE_INTEGER` and rounds silently when passed to `new BN(Transaction.MAX_MONEY, 10)`).
   - Update `DUST_AMOUNT` to match Blackcoin's higher `DUST_RELAY_TX_FEE = 100000` sat/kvB (`src/policy/policy.h:55`, vs. BTC's `546` at 3 sat/vB).
6. **`lib/transaction/sighash.js` & `lib/transaction/sighashwitness.js`**:
   - Include `nTime` immediately after `version` when `(version | 0) < 2` (matches `src/script/interpreter.cpp:1334-1337, 1611-1614`).
7. **`lib/message.js`**: change magic string to `'BlackCoin Signed Message:\n'` (capital `C`).
8. **`lib/uri.js`**: change URI scheme to `blackcoin:`.

### Phase 1 Tests
- Header hash for both `nVersion <= 6` (scrypt, verified against known genesis/historical hash) and `nVersion > 6` (double-SHA256).
- Built-in mainnet genesis vector (`src/kernel/chainparams.cpp:45-46, 156-158`): `nVersion=1`, `nTime=1393221600`, `nBits=0x1e0fffff`, `nNonce=164482`, `vchBlockSig=[]`, v1 coinbase `nTime=1393221600`, `merkleRoot=12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90`, scrypt `hash=000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
- `Block.fromBuffer` (no `nFlags`) vs. `Block.fromRaw` (with `nFlags`), both with `vchBlockSig`.
- `Transaction` v1 (`nTime` round-trip, txid, legacy + BIP143 sighash) and v2 (no `nTime`, Taproot BIP341).
- `isCoinstake()` true/false edge cases, `MAX_MONEY > 21M`, `BlackCoin Signed Message:\n`, `blackcoin:` URI, and `regtest`/`testnet`/`mainnet` address encoding/decoding.

---

## Phase 2 — `packages/crypto-wallet-core`

### New Isolated Files
- `src/derivation/blk/index.ts` — extends `AbstractBitcoreLibDeriver` with `bitcoreLib = BitcoreLibBlk`.
- `src/transactions/blk/index.ts` — extends `BTCTxProvider` with `lib = BitcoreLibBlk` (use Blackcoin's `DEFAULT_MIN_RELAY_TX_FEE = 100000` sat/kvB / `100 sat/B` from `src/policy/policy.h:57` — do **not** copy LTC's `fee = 20000` sats, which is below min relay for a 226B tx; **always construct v2 transactions**, no `nTime`).
- `src/validation/blk/index.ts` — implements `IValidation` using `BitcoreLibBlk.Address` and `BitcoreLibBlk.URI`.
- `src/message/blk/index.ts` — uses `BitcoreLibBlk.Message` (do **not** reuse `BtcMessage`).

### Minimal 1-Line Edits
- `package.json`: add `@bitpay-labs/bitcore-lib-blk`.
- `src/index.ts`: import and export `BitcoreLibBlk`.
- `src/constants/chains.ts`: add `'blk'` to `UTXO_CHAINS`.
- `src/constants/units.ts`: add `blk` (`toSatoshis: 100000000`, `full: 8/8`, `short: 6/2`).
- `src/derivation/paths.ts`:
  ```ts
  BLK: {
    mainnet: "m/44'/10'/",
    livenet: "m/44'/10'/",
    default: "m/44'/1'/"
  },
  ```
- `src/derivation/index.ts`: `BLK: new BlkDeriver()`
- `src/transactions/index.ts`: `BLK: new BLKTxProvider()`
- `src/validation/index.ts`: `BLK: new BlkValidation()`
- `src/message/index.ts`: `blk: new BlkMessage()`

### Phase 2 Tests
- Add `BLK` cases to `test/address.test.ts`, `test/transactions.test.ts`, and `test/validation.test.ts` (including `m/44'/10'/` mainnet vs. `m/44'/1'/` testnet/regtest and `BlackCoin Signed Message:\n`).

---

## Phase 3 — `packages/crypto-rpc`

### New Isolated Files
- `lib/blk/BlkRpc.ts`: subclass `BtcRpc` (reusing `BitcoinRPC` from `bitcoind-rpc`):
  - Override `estimateFee()` to read `getmempoolinfo().mempoolminfee` (fallback `getnetworkinfo().relayfee`) and convert `BLK/kvB` → sat/byte.
  - Handle PoS coinstake transactions cleanly (e.g., `isCoinstake` check in `getTransaction({ detail: true })` so coinstake mints aren't treated as invalid negative-fee spends).
- `test/blk.test.ts`: unit tests for `estimateFee()` fallback, PoS coinstake handling, and `getBlock`/`getRawTransaction`/`validateAddress`.

### Minimal 1-Line Edit
- `lib/index.ts`: import `BlkRpc` and register `BLK: BlkRpc` in `RpcClasses` and `TokenClasses`.

---

## Phase 4 — `packages/bitcore-node`

### New Isolated Files
1. **`src/modules/blackcoin/index.ts`**:
   - Register `Libs.register(chain, '@bitpay-labs/bitcore-lib-blk', '@bitpay-labs/bitcore-p2p')`
   - Register `P2P.register(chain, network, BlackcoinP2PWorker)`
   - Register `ChainStateProvider.registerService(chain, network, new BLKStateProvider())`
   - Register `Verification.register(chain, network, BlackcoinVerificationPeer)`
2. **`src/modules/blackcoin/p2p.ts`** (`BlackcoinP2PWorker extends BitcoinP2PWorker`):
   - Resolve **`const blkNetwork = this.bitcoreLib.Networks.get(this.network)`** and pass the **`Network` object** (not a string!) to **both** `Messages` and `Pool`.
   - Instantiate `Messages` with `protocolVersion: 70016`, `network: blkNetwork`, `Block`, `BlockHeader`, `Transaction` from `bitcore-lib-blk`.
   - Call `this.messages.add(...)` to:
     - Override `'headers'` with `BlackcoinHeadersMessage` (parses 80B header + 4B `nFlags` + `0x00` `vtx` count + `0x00` `vchBlockSig` length = 86B/entry).
     - Register no-op `Message` handlers for `wtxidrelay`, `sendaddrv2`, `sendcmpct`, `addrv2`, `sendheaders`, and `feefilter`.
   - Pass `blockModel: BlackcoinBlockStorage`.
   - **Recreate `this.multiThreadSync`** (and re-attach its `once('INITIALSYNCDONE', ...)` listener) after `super(...)`, because `BitcoinP2PWorker`'s constructor initializes it with `deserializeBlock: (rawHex) => new this.bitcoreLib.Block(...)`. Use `this.bitcoreLib.Block.fromBuffer(Buffer.from(rawHex, 'hex'))` (disk format, no `nFlags`).
3. **`src/modules/blackcoin/block.ts`** (`BlackcoinBlock extends BitcoinBlock`):
   - In `getBlockOp()`: detect PoS blocks (`block.transactions.length > 1 && block.transactions[1].isCoinstake()`); look up the coinstake's input coins in `CoinStorage` (already persisted from prior blocks since `getBlockOp()` runs before `batchImport()`) and compute PoS `reward` from `coinstake.outputAmount - coinstakeInputTotal` (instead of dummy `vtx[0].outputAmount === 0`).
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake` transactions, and return zeros when `feeRates.length === 0` (guarding against `NaN`).
4. **`src/modules/blackcoin/VerificationPeer.ts`** (`extends VerificationPeer`):
   - Allow `tx.fee < 0` when `tx` is a coinstake (`tx.coinstake === true` or equivalent check) instead of emitting `NEG_FEE`.
5. **`src/providers/chain-state/blk/blk.ts`** (`BLKStateProvider extends InternalStateProvider`):
   - Override `getFee()`: call `getmempoolinfo` (`mempoolminfee` / `minrelaytxfee`) or `getnetworkinfo` (`relayfee`), cached with `CacheStorage.getGlobalAndRefresh`, returning `{ feerate, blocks: target }`.
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake`, guard `feeRates.length === 0`.
   - Override `isValid()`: strip `blackcoin:` URI prefix before calling `Validation.validateAddress()`.

### Minimal Upstream Edits
- `package.json`: add `@bitpay-labs/bitcore-lib-blk`.
- `src/modules/index.ts`: add `BLK: './blackcoin',` (or leave untouched initially and load via `"module": "./blackcoin"` in `blackcore.*.config.json`).
- **Wallets**: send/receive only (no staking support needed in wallets).
- **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, no custom floor/multiplier).
- **Optional apps**: `packages/insight`, `bitcore-wallet-service`, `bitcore-wallet-client`, and `bitcore-cli` are **deferred** for now.
- `src/models/transaction.ts` (2 small backward-compatible lines, kept for chain indexing accuracy — **not** wallet staking):
  - Guard `address` when `output.script.toAddress(network)` returns `false` (store `""` instead of literal `"false"`).
  - Persist `coinstake: typeof tx.isCoinstake === 'function' ? tx.isCoinstake() : false` so `getBlockFee()` and `VerificationPeer` can cleanly identify PoS coinstakes when indexing blocks from MongoDB.
- *(If even those 2 lines in `src/models/transaction.ts` are skipped, `BlackcoinBlock.getBlockFee()`, `BLKStateProvider.getBlockFee()`, and `BlackcoinVerificationPeer` would have to detect coinstakes heuristically via `fee < 0 && !coinbase`, which is less clean than storing `coinstake`.)*
- *(Do **not** edit `packages/bitcore-p2p`, `src/routes/api/fee.ts`, `src/providers/chain-state/internal/`, `src/services/socket.ts`, or `src/services/event.ts`.)*

---

## Phase 5 — `regtest` End-to-End Verification

1. Start MongoDB (Docker) and `blackcoin-more-284/src/blackmored -regtest` (P2P `35714`, RPC `35715`).
2. Start `bitcore-node` with `BITCORE_CONFIG_PATH=blackcore.regtest.config.json`.
3. Verify:
   - Peer stays connected at `70016` (no silent disconnect on `wtxidrelay` / `sendaddrv2` / `sendcmpct` / `addrv2` / `sendheaders` / `feefilter`).
   - `getheaders` / `headers` syncs 86B entries cleanly.
   - Single-thread sync (P2P `block` with `nFlags`) and multi-thread sync (`getblock [hash, 0]` without `nFlags`) produce identical DB state.
   - Mine PoW blocks via `generatetoaddress`; test legacy, P2SH, P2WPKH, and Taproot (`blrt1p...`) sends, mempool relay, and broadcasts (`POST /api/BLK/regtest/tx/send`).
   - Verify `/api/BLK/regtest/fee/2` returns `getmempoolinfo`/`getnetworkinfo` feerate (no `-32601`).
   - Verify `/api/BLK/regtest/valid/blackcoin:<addr>` returns `{ isValid: true, type: 'addr' }`.
   - Verify `VerificationPeer` passes cleanly on regtest blocks.
4. Run unit tests for PoS coinstake paths using a captured mainnet/testnet PoS block fixture (since `generatetoaddress` only mines PoW):
   - Negative `tx.fee` allowed on coinstake in `VerificationPeer`.
   - Non-zero PoS `block.reward`.
   - `getBlockFee()` excludes coinstake (including 2-tx coinbase+coinstake-only blocks).
   - Empty `vout[0]` stores `""` (not `"false"`).

---

## Phase 6 — `testnet` Validation

1. Configure `BLK.testnet` (P2P `25714`, RPC `25715`, `tblk1...`).
2. Sync real testnet blocks (including historical v1 `tx.nTime` transactions, `nVersion <= 6` scrypt headers, `nVersion > 6` double-SHA256 headers, and real PoS blocks).
3. Run `VerificationPeer` (`verify:db` / deep scan) across synced PoS and PoW ranges.
4. Spot-check API endpoints (`/block/:id`, `/block/:id/fee`, `/tx/:txid`, `/address/:addr/balance`, `/fee/2`).

---

## Phase 7 — `mainnet` Rollout

1. Configure `BLK.mainnet` (`livenet`, P2P `15714`, RPC `15715`, `blk1...`).
2. Initial sync using multi-thread RPC sync (`threads > 0`), then verify transition to live P2P sync.
3. Confirm wallet/client documentation notes **`nCoinbaseMaturity = 500`** for both `coinbase` and `coinstake` coins on mainnet.
4. Note `PruningService` limitation if using HTTPS RPC (`src/services/pruning.ts:105` omits `protocol`).

---

## Phase 8 (Deferred) — `packages/insight` Explorer UI

Deferred until after `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node` are running on `regtest`/`testnet`.

---

## Upstream Touchpoint Summary

| Existing File | Change Size |
| --- | --- |
| `package.json` | 1 line (`workspaces`) |
| `docker-compose.test.local.yml` *(optional)* | 1 line (`volumes`) |
| `packages/crypto-wallet-core/package.json` & 8 `src/` files | 1 line each |
| `packages/crypto-rpc/lib/index.ts` | 1–2 lines |
| `packages/bitcore-node/package.json` | 1 line |
| `packages/bitcore-node/src/modules/index.ts` | 1 line (or 0 if using config `"module"`) |
| `packages/bitcore-node/src/models/transaction.ts` | ~2 lines (`address` guard + `coinstake` flag) |

All other code lives in new, conflict-free directories.

### Ongoing Upstream Merge Checklist
1. Merge/rebase upstream Bitcore.
2. Run `git log <old>..<new> -- packages/bitcore-lib` and port any relevant crypto/script/Taproot/P2MR fixes into `packages/bitcore-lib-blk`.
3. Compile workspaces and re-run `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node` unit/regtest checks.

---

## Decided Defaults

1. **Dependency/build environment**: Docker (`node:26.13.1` + `npm@11.20.0`).
2. **Wallets**: send/receive only (no staking). Still keep PoS coinstake handling in `bitcore-node` indexing (`BlackcoinBlock`, `BLKStateProvider.getBlockFee()`, `BlackcoinVerificationPeer`, and the 2-line `transaction.ts` guard/`coinstake` flag) because the chain itself contains PoS blocks.
3. **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, fallback `relayfee` if needed) with no custom floor/multiplier.
4. **Scope**: focus on `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node`; defer `packages/insight`, BWS, BWC, and CLI.
