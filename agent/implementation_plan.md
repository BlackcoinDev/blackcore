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
1. **`lib/networks.js`**: define **only** `livenet` (`alias: 'mainnet'`), `testnet`, and `regtest` (each must carry its `alias` so `Networks.get('mainnet')` resolves from `bitcore-node` configs):
   - `regtest`: port `35714`, magic `0x70352206`, pubkey `111`, script `196`, privkey `239`, bech32 `'blrt'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `dnsSeeds: []`, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d`.
   - `testnet`: port `25714`, magic `0xcdf2c0ef`, pubkey `111`, script `196`, privkey `239`, bech32 `'tblk'`, xpub `0x043587cf`, xprv `0x04358394`, `blackcoin.nl` DNS seeds, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d`.
   - `livenet` (`alias: 'mainnet'`): port `15714`, magic `0x70352205`, pubkey `25`, script `85`, privkey `153`, bech32 `'blk'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `blackcoin.nl` DNS seeds, genesis `000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
2. **`lib/crypto/hash.js`**: add `Hash.scrypt(buf)` returning **raw little-endian** `scrypt(buf, buf, 1024, 1, 1, 32)` (do **not** copy LTC's `BufferUtil.reverse(...)`).
3. **`lib/block/blockheader.js`**:
   - Add optional `flags` (`uint32_t`, default `0`) with explicit disk (80B) vs. wire (84B, `SER_POSMARKER`) reader/writer methods.
   - **`toBuffer()` must always emit the 80-byte disk header** (never `nFlags`), so hashing/merkle calculations are unaffected; only the explicit wire helper emits the extra 4-byte flag.
   - `_getHash()`: double-SHA256 of the 80-byte disk header when `version > 6`, otherwise little-endian `Hash.scrypt(header80)`. Never include `flags` in hash.
   - Port `getDifficulty()` formula from LTC (identical to `blackcoin-more-284/src/rpc/blockchain.cpp:80-92`).
4. **`lib/block/block.js`**:
   - Read/write trailing varlen `blockSig` (`vchBlockSig`) after `transactions`.
   - Expose two explicit deserializers:
     - `Block.fromBuffer(buf)` — **disk format** (no `nFlags`), matching RPC `getblock [hash, 0]`.
     - `Block.fromRaw(buf)` — **wire format** (with `nFlags` under `SER_POSMARKER`), matching P2P `block` messages (`bitcore-p2p` prefers `fromRaw`).
   - **Define `fromRaw`/`toRaw` on `Block.prototype` as well as statically.** `bitcore-p2p`'s `commands/block.js:29-41` checks `this.Block.prototype.fromRaw` / `toRaw` to select wire parsing, then invokes the static `Block.fromRaw(payload)`. If only the static method exists, the prototype check is false and P2P blocks silently fall back to disk `fromBuffer`.
   - Align `toBuffer()` / `toRaw()` consistently with `size` reporting.
5. **`lib/transaction/transaction.js`**:
   - Keep `CURRENT_VERSION = 2` and **always create/sign new transactions as v2** (never v1).
   - Keep **read/deserialization** (and txid/sighash) support for historical v1 transactions: when `(version | 0) < 2` (signed int32 comparison), read/write `uint32_t nTime` immediately after `version` so syncing/verifying historical `testnet`/`mainnet` blocks works.
   - Add `Transaction.prototype.isCoinstake()`: `inputs.length > 0 && !inputs[0].isNull() && outputs.length >= 2 && outputs[0].satoshis === 0 && outputs[0].script.chunks.length === 0`.
   - Relax Bitcoin's 21M `MAX_MONEY` cap to match `INT64_MAX` (`src/consensus/amount.h:27`) — set as the **string** `'9223372036854775807'` (not a JS number literal, which overflows `Number.MAX_SAFE_INTEGER` and rounds silently when passed to `new BN(Transaction.MAX_MONEY, 10)`).
   - Replace BTC's flat `DUST_AMOUNT = 546` to match Blackcoin's `DUST_RELAY_TX_FEE = 100000` sat/kvB (`src/policy/policy.h:55`). Core's formula (`src/policy/policy.cpp:28-42`) is `182 * dustRelayFee / 1000` for P2PKH = **18,200 sats**, and `98 * dustRelayFee / 1000` for P2WPKH = **9,800 sats** (not `546 * 100`; do not use a flat `54,600`). Either compute per output script type in `_hasDustOutputs` or choose a deliberate conservative constant and keep change/dust logic consistent.
6. **`lib/transaction/sighashwitness.js` (only — do NOT duplicate in `sighash.js`)**:
   - `lib/transaction/sighash.js:84-87` builds the legacy preimage via `txcopy.toBuffer()`, so once `Transaction.toBufferWriter` writes `nTime` for `(version | 0) < 2`, legacy sighash **already includes `nTime`**. Writing `nTime` again in `sighash.js` would corrupt historical v1 sighashes.
   - Only `sighashwitness.js` needs explicit `nTime` insertion immediately after `version` when `(version | 0) < 2` (matches `src/script/interpreter.cpp:1611-1614`).
7. **`lib/message.js`**: change magic string to `'BlackCoin Signed Message:\n'` (capital `C`).
8. **`lib/uri.js`**: change URI scheme to `blackcoin:`.

### Phase 1 Tests
- Header hash for both `nVersion <= 6` (scrypt, verified against known genesis/historical hash) and `nVersion > 6` (double-SHA256).
- Built-in mainnet genesis vector (`src/kernel/chainparams.cpp:45-46, 156-158`): `nVersion=1`, `nTime=1393221600`, `nBits=0x1e0fffff`, `nNonce=164482`, `vchBlockSig=[]`, v1 coinbase `nTime=1393221600`, `merkleRoot=12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90`, scrypt `hash=000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
- `Block.fromBuffer` (no `nFlags`) vs. `Block.fromRaw` (with `nFlags`), both with `vchBlockSig`; confirm `Block.prototype.fromRaw`/`toRaw` exist (so `bitcore-p2p` selects wire format) and `BlockHeader.toBuffer()` is 80B while the wire header is 84B.
- Dust thresholds: P2PKH `18200` sats, P2WPKH `9800` sats at `DUST_RELAY_TX_FEE = 100000`.
- `Transaction` v1 (`nTime` round-trip, txid, **legacy sighash vector confirming `nTime` is written exactly once via `toBuffer()`**, and BIP143 sighash) and v2 (no `nTime`, Taproot BIP341).
- `isCoinstake()` true/false edge cases, `MAX_MONEY > 21M`, `BlackCoin Signed Message:\n`, `blackcoin:` URI, and `regtest`/`testnet`/`mainnet` address encoding/decoding (including `Networks.get('mainnet')` alias resolution).

---

## Phase 2 — `packages/crypto-wallet-core`

### New Isolated Files
- `src/derivation/blk/index.ts` — extends `AbstractBitcoreLibDeriver` with `bitcoreLib = BitcoreLibBlk`.
- `src/transactions/blk/index.ts` — extends `BTCTxProvider` with `lib = BitcoreLibBlk`. `bitcore-lib`'s `Transaction.FEE_PER_KB = 100000` (`transaction.js:84`) already equals Blackcoin's `100 sat/B` (`DEFAULT_MIN_RELAY_TX_FEE = 100000` sat/kvB, `src/policy/policy.h:57`). Default `feeRate` to `100` sat/byte (or rely on `Transaction.FEE_PER_KB`) rather than passing an absolute `fee` — do **not** copy LTC's `fee = 20000` sats. **Always construct v2 transactions** (no `nTime`).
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
- `lib/index.ts`: import `BlkRpc`; register `BLK: BlkRpc` in `RpcClasses` and `BLK: { native: BlkRpc }` in `TokenClasses` (or omit `TokenClasses` if BLK tokens are out of scope — never put a bare constructor in `TokenClasses`).

---

## Phase 4 — `packages/bitcore-node`

### New Isolated Files
1. **`src/modules/blackcoin/index.ts`**:
   - Register `Libs.register(chain, '@bitpay-labs/bitcore-lib-blk', '@bitpay-labs/bitcore-p2p')`
   - Register `P2P.register(chain, network, BlackcoinP2PWorker)`
   - Register `ChainStateProvider.registerService(chain, network, new BLKStateProvider())` (`BLKStateProvider` must declare `constructor(chain: string = 'BLK') { super(chain); }`, mirroring `LTCStateProvider`, because `InternalStateProvider` immediately calls `this.chain.toUpperCase()`).
   - Register `Verification.register(chain, network, BlackcoinVerificationPeer)`
2. **`src/modules/blackcoin/p2p.ts`** (`BlackcoinP2PWorker extends BitcoinP2PWorker`):
   - Default `blockModel = BlackcoinBlockStorage` in `BlackcoinP2PWorker`'s constructor before calling `super({ chain, network, chainConfig, blockModel })` — `P2pManager.start()` (`src/services/p2p.ts:77-81`) only passes `{ chain, network, chainConfig }`, so without this default, P2P indexing silently falls back to `BitcoinBlockStorage`.
   - Resolve **`const blkNetwork = this.bitcoreLib.Networks.get(this.network)`** and pass the **`Network` object** (not a string!) to **both** `Messages` and `Pool`.
   - Instantiate `Messages` with `protocolVersion: 70016`, `network: blkNetwork`, `Block`, `BlockHeader`, `Transaction` from `bitcore-lib-blk`.
   - Call `this.messages.add(key, name, Command)` (**3-argument signature**; see `messages/index.js:107-110`) to:
     - Override `'headers'` with `BlackcoinHeadersMessage` (parses 80B header + 4B `nFlags` + `0x00` `vtx` count + `0x00` `vchBlockSig` length = 86B/entry).
     - Register a **per-command subclass via a factory** `makeNoopMessage(command)` for `wtxidrelay`, `sendaddrv2`, `sendcmpct`, `addrv2`, `sendheaders`, and `feefilter`. (`builder.js` constructs `new Command(obj, options)` where `options` has no `key`, so a single shared class cannot know its command name.) Each generated class must accept `(arg, options)`, call `Message.call(this, options)` (to set `this.network`), set `this.command = command` (for `peer.js`'s `this.emit(message.command, message)`), define a no-op `setPayload()`, and return `Buffer.alloc(0)` from `getPayload()`.
   - Extract a **shared helper** (e.g. `configureBlackcoinP2P(worker)`) that sets `messages`/`pool`/protocol/network/custom commands, and use it from both `BlackcoinP2PWorker` and `BlackcoinVerificationPeer` (otherwise the verification peer keeps vanilla Bitcoin `Messages`/`Pool` and cannot connect to `blackmored`).
   - **Recreate `this.multiThreadSync`** (and re-attach its `once('INITIALSYNCDONE', ...)` listener) after `super(...)`, because `BitcoinP2PWorker`'s constructor initializes it with `deserializeBlock: (rawHex) => new this.bitcoreLib.Block(...)`. Use `this.bitcoreLib.Block.fromBuffer(Buffer.from(rawHex, 'hex'))` (disk format, no `nFlags`).
3. **`src/modules/blackcoin/block.ts`** (`BlackcoinBlock extends BitcoinBlock`):
   - In `getBlockOp()`: call `super.getBlockOp(params)` and overwrite `op.updateOne.update.$set.reward` when the block is PoS (`block.transactions.length > 1 && block.transactions[1].isCoinstake()`). Query coinstake input coins in `CoinStorage` scoped by **`{ chain, network, mintTxid, mintIndex }`** (avoiding cross-chain txid collisions on multi-chain DBs). Guaranteed persisted during sequential sync because `UtxoMultiThreadSync.processOrderedBlocks()` commits blocks in height order and `getBlockOp()` runs before `batchImport()`. If any input coin is missing (e.g., `syncStartHeight`, incomplete DB, or reorg repair), log a warning and fall back to leaving `reward` as the base value instead of producing a wrong/negative/`NaN` reward; add a unit test fixture for missing inputs.
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake` transactions, and return zeros when `feeRates.length === 0` (guarding against `NaN`).
4. **`src/modules/blackcoin/VerificationPeer.ts`** (`extends VerificationPeer`):
   - Run the shared P2P configuration helper after `super(...)` (as above), since `VerificationPeer` extends `BitcoinP2PWorker` and inherits vanilla Bitcoin `Messages`/`Pool`.
   - Override `resync()` (or the block-processing path) because base `VerificationPeer.resync()` at `VerificationPeer.ts:122` calls **`BitcoinBlockStorage.processBlock(...)` directly instead of `this.blockModel.processBlock(...)`**, which would bypass `BlackcoinBlock`. Use `BlackcoinBlockStorage.processBlock(...)`. (The other `BitcoinBlockStorage` references at lines 94, 123, 129, 155, 184-185 are collection reads/updates and are fine.)
   - Allow `tx.fee < 0` when `tx` is a coinstake (`tx.coinstake === true` or equivalent check) instead of emitting `NEG_FEE`.
5. **`src/providers/chain-state/blk/blk.ts`** (`BLKStateProvider extends InternalStateProvider`):
   - Override `getFee()`: call `getmempoolinfo` (`mempoolminfee` / `minrelaytxfee`) or `getnetworkinfo` (`relayfee`), cached with `CacheStorage.getGlobalAndRefresh`, returning `{ feerate, blocks: target }` with **`feerate` in BLK/kvB** (matches `estimatesmartfee` / the `/fee/:target` API contract; leave `defaultFeeMode` unset in `blackcore.*.config.json`). The sat/byte conversion belongs only in `BlkRpc.estimateFee()`.
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake`, guard `feeRates.length === 0`.
   - Override `isValid()`: `isValidAddress`/`extractAddress` are private in `internal.ts:683-695`, so reproduce the short public dispatch (64-hex block/tx, address check, numeric block index) and strip `blackcoin:` only for the address check before calling `Validation.validateAddress()`.

### Minimal Upstream Edits
- `package.json`: add `@bitpay-labs/bitcore-lib-blk`.
- `src/modules/index.ts`: add `BLK: './blackcoin',` (or leave untouched initially and load via `"module": "./blackcoin"` in `blackcore.*.config.json`).
- **Wallets**: send/receive only (no staking support needed in wallets).
- **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, no custom floor/multiplier).
- **Optional apps**: `packages/insight`, `bitcore-wallet-service`, `bitcore-wallet-client`, and `bitcore-cli` are **deferred** for now.
- `src/models/transaction.ts` (small backward-compatible edits, kept for chain indexing accuracy — **not** wallet staking):
  - Guard `address` **without breaking existing P2PK recovery** (current line `507` checks `address === 'false'` as the sentinel to enter P2PK recovery):
    ```ts
    const addressObj = output.script.toAddress(network);
    if (addressObj) {
      address = addressObj.toString(true);
    } else if (output.script.classify() === 'Pay to public key') {
      // keep existing P2PK address computation from output.script.chunks[0].buf
    }
    ```
  - Persist `coinstake: typeof tx.isCoinstake === 'function' ? tx.isCoinstake() : false` (and add `coinstake?: boolean` to `TxOp.updateOne.update.$set` and `ITransaction` for `strict: true` TS compilation) so `getBlockFee()` and `BlackcoinVerificationPeer` can cleanly identify PoS coinstakes from MongoDB.
  - *Optional follow-up:* persist `coinstake` on `Coin` docs as well if coin-level API/maturity handling is ever required (wallets are send/receive only for now, so not needed for the initial scope).
- `src/types/namespaces/Bitcoin/Transaction.ts` (1 line): add optional `isCoinstake?: () => boolean;` (or use a type guard in `modules/blackcoin/` so `strict: true` compiles).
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
| `packages/bitcore-node/src/models/transaction.ts` | ~5 lines (P2PK-safe `addressObj` guard + `coinstake` field & `TxOp`/`ITransaction` type) |
| `packages/bitcore-node/src/types/namespaces/Bitcoin/Transaction.ts` | 1 line (optional `isCoinstake?: () => boolean`) |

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
