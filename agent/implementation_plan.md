# Blackcore (`BLK`) Implementation Plan

> Based on the stack, P2P, PoS/coinstake, primitives, RPC, `bitcore-node`, `crypto-wallet-core`, and `insight` audits documented in [`architecture.md`](architecture.md).

## Goals & Constraints

- **Target repos**: `blackcore` (upstream BitPay Bitcore `11.12.2`) + `blackcoin-more-284` (`src/blackmored` already built locally).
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
   - Run `npm ci` / compile / tests inside Docker (`Dockerfile` already pins `node:26.13.1` + `npm@11.20.0`). Local Node v26.15.1/npm 12.2.3 exist under `~/.nvm/versions/node/v26.15.1`, but are not on the non-interactive tool `PATH` and npm 12.2.3 violates `devEngines` (requires exact `11.20.0`).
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
  - `"version": "11.12.2"` (matches monorepo so workspaces link locally via semver ranges)
  - Add dependency `"scryptsy": "2.1.0"` (already present in root `package-lock.json` via `bitcore-lib-ltc`; after adding the workspace/dependency, update the lockfile in Docker with `npm install --include=optional` or `npm install --package-lock-only --include=optional`, then install/verify with `npm ci --include=optional` per `SETUP.md`).
- Root `package.json`: add `"packages/bitcore-lib-blk"` to `workspaces` (1-line edit).
- Optional `docker-compose.test.local.yml`: add `node_modules_bitcore_lib_blk` volume (1-line edit).

### Minimal File Diffs vs. `packages/bitcore-lib`
1. **`lib/networks.js`**: define **only** `livenet` (`alias: 'mainnet'`), `testnet` (`alias: 'testnet'`), and `regtest` (`alias: 'dev'`), so `Networks.get('mainnet')` resolves from `bitcore-node` configs:
   - `regtest`: port `35714`, magic `0x70352206`, pubkey `111`, script `196`, privkey `239`, bech32 `'blrt'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `dnsSeeds: []`, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d` (source has placeholder `dummySeed.invalid.`; intentionally omit it).
   - `testnet`: port `25714`, magic `0xcdf2c0ef`, pubkey `111`, script `196`, privkey `239`, bech32 `'tblk'`, xpub `0x043587cf`, xprv `0x04358394`, `blackcoin.nl` DNS seeds, genesis `0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d`.
   - `livenet` (`alias: 'mainnet'`): port `15714`, magic `0x70352205`, pubkey `25`, script `85`, privkey `153`, bech32 `'blk'`, xpub `0x0488b21e`, xprv `0x0488ade4`, `blackcoin.nl` DNS seeds, genesis `000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
2. **`index.js`**: change the copied version-guard global and messages from `global._bitcore` / `bitcore-lib` to a unique key (e.g. `global._bitcoreBlk` / `bitcore-lib-blk`) or remove the guard. `crypto-wallet-core` imports both `@bitpay-labs/bitcore-lib` and `@bitpay-labs/bitcore-lib-blk` in the same process; leaving `_bitcore` makes the second require throw `More than one instance of bitcore-lib found`. Update the copied `test/index.js` assertion accordingly.
3. **`lib/address.js`**: `Address._transformBuffer` validates networks with `networkObj.xpubkey !== bufferVersion.network.xpubkey` (base `address.js:295`). Blackcoin regtest reuses mainnet's xpub version `0x0488b21e` while testnet/regtest share Base58 version bytes `111`/`196`/`239`; `_classifyFromVersion` returns the first-registered network for shared prefixes, and testnet/regtest have different xpub versions (`0x043587cf` vs `0x0488b21e`), so valid Base58 addresses for whichever of `testnet`/`regtest` is registered second are rejected when that network is passed explicitly. `xpubkey` equality also can accept wrong-network bech32 (`blk1...` under `regtest`; `blrt1...` under `livenet`). Replace the mismatch check with actual encoding matching for the requested network (Base58 `pubkeyhash`/`scripthash` byte; bech32 `bech32prefix` HRP), include `this.isPayToTaproot()` in `Address.prototype.toBuffer()`, and add validation/round-trip tests for all three networks (Base58 testnet/regtest are inherently ambiguous by prefix, so pass the network explicitly).
3b. **`lib/privatekey.js`, `lib/hdprivatekey.js`, `lib/hdpublickey.js`**: because `regtest` shares `privatekey: 239` with `testnet` and `xpubkey`/`xprivkey` (`0x0488b21e`/`0x0488ade4`) with `livenet`, validate explicit `network` directly against the requested network's version bytes and preserve it across constructors, factories (`PrivateKey.fromWIF`/`fromString`, `new HDPrivateKey(null, network)`, `HDPublicKey.fromString(arg, network)`), `_buildFromObject`/`_buildFromSerialized`/`_buildFromPrivate`/`_buildFromBuffers`, derivation, and `toObject()`. In `HDPublicKey.getSerializedError()`, check private-extended versions (`livenet`, `testnet`, `regtest`) **before** `_validateNetwork()` so `new HDPublicKey(xprv, network)` derives cleanly instead of throwing `InvalidNetwork`.
4. **`lib/crypto/hash.js`**: add `Hash.scrypt(buf)` returning **raw little-endian** `scrypt(buf, buf, 1024, 1, 1, 32)` (do **not** copy LTC's `BufferUtil.reverse(...)`).
5. **`lib/block/blockheader.js`**:
   - Add optional `flags` (`uint32_t`, default `0`) with explicit disk (80B) vs. wire (84B, `SER_POSMARKER`) reader/writer methods; preserve `flags` on wire parse/serialization. Bit 0 is `CBlockIndex::BLOCK_PROOF_OF_STAKE` (`chain.h:201-224`).
   - **`toBuffer()` must always emit the 80-byte disk header** (never `nFlags`), so hashing/merkle calculations are unaffected; only the explicit wire helper emits the extra 4-byte flag.
   - `_getHash()`: double-SHA256 of the 80-byte disk header when `version > 6`, otherwise little-endian `Hash.scrypt(header80)`. Never include `flags` in hash.
   - Port `getDifficulty()` formula from LTC (same bits/shift logic as `blackcoin-more-284/src/rpc/blockchain.cpp:80-98`; optionally omit LTC's `toFixed(19)` rounding).
6. **`lib/block/block.js`**:
   - Read/write trailing varlen `blockSig` (`vchBlockSig`) after `transactions` in both disk and wire formats.
   - Expose two explicit deserializers:
     - `Block.fromBuffer(buf)` — **disk format** (no `nFlags`), matching RPC `getblock [hash, 0]`.
     - `Block.fromRaw(buf)` — **wire format** (with `nFlags` under `SER_POSMARKER`), matching P2P `block` messages (`bitcore-p2p` prefers `fromRaw`).
   - **Define static `Block.fromRaw(buf)` (wire parser) and `Block.prototype.toRaw()` (wire serializer), plus truthy `Block.prototype.fromRaw` marker.** `bitcore-p2p`'s `commands/block.js:28-41` checks `this.Block.prototype.fromRaw` / `toRaw` to select wire parsing, then invokes the static `Block.fromRaw(payload)` and instance `block.toRaw()`. If the prototype properties are absent, the P2P path silently falls back to disk `fromBuffer`/`toBuffer`. Keep the native `new Block(buf)` / `Block._fromBufferReader` disk-format (no `nFlags`) so the base worker's `multiThreadSync` callback and RPC path remain correct.
   - Align `toBuffer()` / `toRaw()` consistently with `size` reporting.
   - **`lib/block/merkleblock.js`**: track `opts.invalid` in `_traverseMerkleTree()` when flags/hashes are exhausted (fixing off-by-one) or child traversal returns `null`; validate root in `hasTransaction()`, reject empty/invalid trees, support single-tx proof extraction, and validate before extracting matches in `filterdTxsHash()` (`8151649ce`).
   - **`lib/block/blockheader.js` (`FutureDrift`)**: network-aware `validTimestamp()` matching Blackcoin More (`+15s` post-Protocol V2, `+10m` legacy, `+24h` regtest) instead of Bitcoin's `+2h` (`8151649ce`).
   - **Consensus checks & RBF disabled (`8151649ce`)**: `Transaction.verify()` compares stripped/non-witness size against `MAX_BLOCK_SIZE` and rejects empty-output non-coinbase/non-coinstake txs; `_estimateSize()` adds 4B `nTime` for `version < 2`; BIP125 RBF signaling is disabled across CWC `BLKTxProvider`, BWS `BlkChain.getBitcoreTx()`, and BWC `Utils.buildTx()` (`sequenceNumber` stays `0xffffffff`).
7. **`lib/transaction/transaction.js`**:
   - Keep `CURRENT_VERSION = 2` and **always create/sign new transactions as v2** (never v1).
   - Keep **read/deserialization** (and txid/sighash) support for historical v1 transactions: when `(version | 0) < 2` (signed int32 comparison), read/write `uint32_t nTime` immediately after `version` so syncing/verifying historical `testnet`/`mainnet` blocks works.
   - Add `Transaction.prototype.isCoinstake()`: `inputs.length > 0 && !inputs[0].isNull() && outputs.length >= 2 && outputs[0].satoshis === 0 && outputs[0].script.chunks.length === 0`.
   - Include `nTime` in `Transaction.toObject`/`fromObject` for `(version | 0) < 2` (preserve v1 object round-trips; v2 omits it).
   - Relax Bitcoin's 21M `MAX_MONEY` cap to match `INT64_MAX` (`src/consensus/amount.h:27`) — set as the **string** `'9223372036854775807'` (not a JS number literal, which overflows `Number.MAX_SAFE_INTEGER` and rounds silently when passed to `new BN(Transaction.MAX_MONEY, 10)`).
   - Replace BTC's flat `DUST_AMOUNT = 546` to match Blackcoin's `DUST_RELAY_TX_FEE = 100000` sat/kvB (`src/policy/policy.h:55`). Core's `GetDustThreshold` (`src/policy/policy.cpp:27-64`, `feerate.cpp:23-37` uses `ceil`) returns `0` for `IsUnspendable()` scripts (first byte `OP_RETURN` or length `> MAX_SCRIPT_SIZE = 10000`, `src/script/script.h:39,560-562`), else `ceil(100000 * (serializedOutputSize + (67 if witness program else 148)) / 1000)`: P2PKH `18,200`, P2SH `18,000`, P2WPKH `9,800`, P2WSH/P2TR `11,000`, P2PK `19,200` (not `546 * 100`; do not use a flat `54,600` or flat `9,800` for all witness types). Add a per-script helper (`Transaction.prototype._getDustThreshold(script)`), make `_hasDustOutputs()` threshold-only and null-safe (for outputs with unparseable `_script === null`), and use `_getDustThreshold` in both `_hasDustOutputs` and `_updateChangeOutput`.
8. **`lib/transaction/sighashwitness.js` (only — do NOT duplicate in `sighash.js`)**:
   - `lib/transaction/sighash.js:84-87` builds the legacy preimage via `txcopy.toBuffer()`, so once `Transaction.toBufferWriter` writes `nTime` for `(version | 0) < 2`, legacy sighash **already includes `nTime`**. Writing `nTime` again in `sighash.js` would corrupt historical v1 sighashes.
   - Only `sighashwitness.js` needs explicit `nTime` insertion immediately after `version` when `(version | 0) < 2` (matches `src/script/interpreter.cpp:1611-1614`).
9. **`lib/message.js`**: change magic string to `'BlackCoin Signed Message:\n'` (capital `C`).
10. **`lib/uri.js`**: change both protocol checks/emissions (`uri.js:111` parse validation and `:206` `toString()` `protocol`) from `'bitcoin:'` to `'blackcoin:'`.
11. **`lib/script/script.js` & `lib/script/interpreter.js`**:
    - Remove inherited Bitcore `Script.fromBuffer`/`toBuffer` `Opcode.isOpSuccess` special-casing that consumes the rest of the buffer; Blackcoin Core's `GetScriptOp` (`src/script/script.cpp:306-356`) parses each opcode individually, and the inherited behavior rejects legacy scripts containing unexecuted `0x50`/`0x62`/`0x7e-0xfe` bytes.
    - Set `Script.MAX_SCRIPT_SIZE = 10000` and `Script.OP_RETURN_STANDARD_SIZE = 223` (`src/policy/policy.h:74`, `src/policy/policy.cpp:86-88`), checking full serialized script length (`this.toBuffer().length <= Script.OP_RETURN_STANDARD_SIZE`, i.e. 220B payload max) in `isDataOut()`.
    - In `Interpreter.verifyWitnessProgram`'s `TAPSCRIPT` branch, call a raw-byte pre-scan (`Interpreter.scanTapscriptOpSuccess`) before `new Script(scriptPubKeyBuf)`; return success (or `SCRIPT_ERR_DISCOURAGE_OP_SUCCESS`) when `OP_SUCCESSx` appears before any invalid push, and `SCRIPT_ERR_BAD_OPCODE` on a malformed push before any success.

### Phase 1 Status (Completed & Verified)
- Root `package.json` includes `packages/bitcore-lib-blk` workspace and `test:bitcore-lib-blk` script; `package-lock.json` refreshed.
- Replaced Bitcoin fixtures with `test/data/blackcoind/` (`key_io_valid/invalid.json`, `blocks.json` with 7 real mainnet/testnet blocks + 5 `gettxoutproof` merkleblocks, `chain_txs.json` with 7 real on-chain v1/v2 signed txs, `blackmored`-verified `blk1p...` `bip341_wallet_vectors.json`, `script_tests.json`, and chain-agnostic DER vectors); removed `test/data/bitcoind/` and obsolete Bitcoin fixtures.
- `npm run test:bitcore-lib-blk` passes in Docker (`node:26.13.1-trixie`, `npm@11.20.0`): **2,701 passing, 0 failing, 1 pending**, sufficient coverage (`94.10%` bytes, `93.69%` statements, `87.86%` branches, `95.05%` functions, `90.27%` lines).
- Non-blocking note: `test/script/interpreter.js` skips only the exact 30 legacy v1 non-`nTime` signature vectors and 22 witness v1 non-`nTime` signature vectors (all 14 non-signature witness `OK` vectors run and pass, plus v2 P2WPKH, P2SH(P2WPKH), Taproot BIP341 key-path, BIP342 script-path `OP_CHECKSIG`, `OP_SUCCESSx` pre-scan, malformed-push-before-`OP_SUCCESSx`, and upgradable leaf version tests).

### Phase 1 Tests
- Header hash for both `nVersion <= 6` (scrypt, verified against known genesis/historical hash) and `nVersion > 6` (double-SHA256).
- Built-in mainnet genesis vector (`src/kernel/chainparams.cpp:45-46, 156-158`): `nVersion=1`, `nTime=1393221600`, `nBits=0x1e0fffff`, `nNonce=164482`, `vchBlockSig=[]`, v1 coinbase `nTime=1393221600`, `merkleRoot=12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90`, scrypt `hash=000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563`.
- `Block.fromBuffer` (no `nFlags`) vs. `Block.fromRaw` (with `nFlags`, including `BLOCK_PROOF_OF_STAKE` bit 0 round-trip), both with `vchBlockSig`; confirm `Block.prototype.fromRaw`/`toRaw` exist (so `bitcore-p2p` selects wire format) and `BlockHeader.toBuffer()` is 80B while the wire header is 84B.
- Dust thresholds at 100,000 sat/kvB: P2PKH `18200`, P2SH `18000`, P2WPKH `9800`, P2WSH/P2TR `11000`, P2PK `19200`, unspendable `0`; verify `_hasDustOutputs` and change-output logic use the per-script helper.
- `Transaction` v1 (`nTime` round-trip including `toObject`/`fromObject`, txid, **legacy sighash vector confirming `nTime` is written exactly once via `toBuffer()`**, and BIP143 sighash) and v2 (no `nTime`, Taproot BIP341; `sighashschnorr` intentionally omits `nTime`, matching `interpreter.cpp:1490-1577`).
- `isCoinstake()` true/false edge cases, `MAX_MONEY > 21M`, `BlackCoin Signed Message:\n`, `blackcoin:` URI parse/`toString` round-trip, and `regtest`/`testnet`/`mainnet` address encoding/decoding (including `Networks.get('mainnet')` alias resolution, explicit network validation for Base58/bech32 across all three networks after the `address.js` fix, bech32 HRPs `blrt`/`tblk`/`blk`, and rejecting wrong-network encodings).
- Coexistence test in one Node process: `require('@bitpay-labs/bitcore-lib')` and `require('@bitpay-labs/bitcore-lib-blk')` both load successfully (unique versionGuard global).
- Script vector suite: run `test/data/blackcoind/script_tests.json` (including non-witness vectors) and `chain_txs.json`; skip only the documented Bitcoin Core v1-without-`nTime` signature/BIP-143 vectors, and pass `gulp test:node` coverage thresholds (bytes/statements/functions 90%, branches 80%, lines 80%).

---

## Phase 2 — `packages/crypto-wallet-core`

### New Isolated Files
- `src/derivation/blk/index.ts` — extends `AbstractBitcoreLibDeriver` with `bitcoreLib = BitcoreLibBlk`.
- `src/transactions/blk/index.ts` — exports `BLKTxProvider extends BTCTxProvider` with `lib = BitcoreLibBlk`. `bitcore-lib`'s `Transaction.FEE_PER_KB = 100000` (`transaction.js:84`) already equals Blackcoin's `100 sat/B` (`DEFAULT_MIN_RELAY_TX_FEE = 100000` sat/kvB, `src/policy/policy.h:57`). Override `create` to default `feeRate` to `100` sat/byte (or let `_estimateFee` fall back to `Transaction.FEE_PER_KB`) and budget that fee in coin selection — do **not** copy LTC's absolute `fee = 20000` sats. Because `BTCTxProvider.selectCoins` only budgets an explicit absolute `fee` (not `feeRate`), select UTXOs for `recipients + estimated fee` and call `tx.feePerByte(...)` (LTC's `tx.feePerKb(Number(feeRate) * 1000)` is numerically equivalent but less direct). **Always construct v2 transactions** (no `nTime`). Multisig/P2WSH creation remains caller-managed via `bitcore-lib-blk` (matching `BTCTxProvider`). Note: `bitcore-lib-blk`'s `Transaction._estimateSize()` uses `_hasWitnessInputs()` so unsigned witness transactions (P2WPKH, P2WSH, Taproot, nested P2SH-P2WSH, nested P2SH-P2WPKH) include the 2-WU SegWit marker/flag (`+0.5` vbyte) and do not underfund min-relay fees.
- `src/validation/blk/index.ts` — implements `IValidation` using `BitcoreLibBlk.Address` and `BitcoreLibBlk.URI`.
- `src/message/blk.ts` — exports `BlkMessage` using `BitcoreLibBlk.Message` (do **not** reuse `BtcMessage`; matching existing flat `message/*.ts` layout).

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

### Phase 2 Status (Completed & Verified)
- Implemented `src/derivation/blk/index.ts`, `src/transactions/blk/index.ts`, `src/validation/blk/index.ts`, `src/message/blk.ts`, and `test/blk.test.ts`; wired `BLK`/`blk` into `package.json`, `src/index.ts`, `src/constants/{chains,units}.ts`, `src/derivation/{paths,index}.ts`, `src/transactions/index.ts`, `src/validation/index.ts`, and `src/message/index.ts`; refreshed `package-lock.json`.
- Fixed SegWit unsigned size estimation in `packages/bitcore-lib-blk/lib/transaction/transaction.js` (`_hasWitnessInputs()` in `_estimateSize()`) so P2WPKH, P2WSH, Taproot, nested P2SH-P2WSH, and nested P2SH-P2WPKH always meet requested `feeRate` (including default `100 sat/B`).
- `npm run test -w @bitpay-labs/crypto-wallet-core` passes in Docker (`node:26.13.1-trixie`, `npm@11.20.0`): **335 passing, 0 failing, 3 pending**, sufficient coverage (`79.95%` bytes, `78.18%` statements, `73.66%` branches, `72.70%` functions, `81.39%` lines).
- `npm run test:bitcore-lib-blk` re-verified after `_hasWitnessInputs()` fix: **2,701 passing, 0 failing, 1 pending**, sufficient coverage (`94.10%` bytes, `93.69%` statements, `87.86%` branches, `95.05%` functions, `90.27%` lines).

### Phase 2 Tests
- Standalone `test/blk.test.ts` covers `BitcoreLib`/`BitcoreLibBlk` coexistence, SLIP-0044 paths (`m/44'/10'/` mainnet/livenet, `m/44'/1'/` testnet/regtest) and P2PKH/P2SH/P2WPKH/P2TR derivation across all 3 networks, strict network/HRP & `blackcoin:` URI validation, v2 multi-UTXO default `100 sat/B` fee budgeting, insufficient-funds rejection, `P2WPKH`/`P2SH-P2WPKH` (via `Transactions.create`) + `P2WSH` (via `bitcore-lib-blk` directly) fee-rate verification, explicit `fee`/`feeRate`, and `'BlackCoin Signed Message:\n'` message hashing/signing.

---

## Phase 3 — `packages/crypto-rpc`

### New Isolated Files
- `lib/blk/BlkRpc.ts`: subclass `BtcRpc` (inheriting its `BitcoinRPC` client from `lib/btc/bitcoin.ts`, which wraps `bitcoind-rpc`):
  - Override `estimateFee()` to call `await this.asyncCall('getmempoolinfo', [])` and read `mempoolminfee` (fallback `minrelaytxfee`, then `await this.asyncCall('getnetworkinfo', [])` `relayfee`); convert `BLK/kvB` → sat/byte (`Math.round(rate * 1e8) / 1e3`, mirroring `BtcRpc.ts:242-250`). Use the lowercase `bitcoind-rpc` method aliases (`getmempoolinfo`/`getnetworkinfo`; note the camel method is `getMemPoolInfo`, not `getMempoolInfo`).
  - Handle PoS coinstake transactions cleanly in `getTransaction({ detail: true })`: detect coinstake from the verbose RPC JSON using the same structure as `CTransaction::IsCoinStake()` (`vin.length > 0` with `vin[0]` non-coinbase, `vout.length >= 2`, `vout[0].value === 0` and empty `vout[0].scriptPubKey`), then set `tx.coinstake = true`, `tx.reward = totalOutputValue - totalInputValue`, and `tx.fee = 0` (or omit `fee`) instead of writing a negative `tx.fee` (Blackcoin's RPC `TxToUniv` uses `reward` instead of `fee` when undo data is present at `core_write.cpp:257-265`).
- `test/blk.test.ts`: unit tests for `estimateFee()` mempoolminfee/fallback conversion, coinstake JSON handling (no negative fee), and `getBlock`/`getRawTransaction`/`validateAddress`.

### Minimal 1-Line Edit
- `lib/index.ts`: import `BlkRpc`; register `BLK: BlkRpc` in `RpcClasses` and `BLK: { native: BlkRpc }` in `TokenClasses` (or omit `TokenClasses` if BLK tokens are out of scope — never put a bare constructor in `TokenClasses`).

### Phase 3 Status (Completed & Verified)
- Implemented `packages/crypto-rpc/lib/blk/BlkRpc.ts`, registered `BLK` in `packages/crypto-rpc/lib/index.ts` (`ChainRpc`, `RpcClasses.BLK`, `TokenClasses.BLK.native`), and added `packages/crypto-rpc/test/blk.test.ts`.
- Compiled cleanly in Docker (`node:26.13.1-trixie`, TypeScript `6.0.3`): `npm run compile -w @bitpay-labs/crypto-rpc` exit `0`.
- Unit tests in Docker: `blk.test.js` (**8/8 passing**), `cryptoRpcConfig.test.js` (**5/5 passing**), `packageConsumers.test.js` (**36/36 ESM/CJS/encapsulation passing**; the 2 TypeScript-consumer fixture tests hit a Colima virtiofs `EACCES` on `mkdtempSync` inside Docker and pass **2/2** when run directly with host Node against the compiled `ts_build`).
- Live verification against `blackmored` mainnet RPC (`192.168.0.208:15715`, block `6159794`):
  - `estimateFee()` → `100` sat/byte (from `mempoolminfee: 0.001`).
  - `getTransaction({ detail: true })` on coinbase → `coinstake: false, fee: 0, unconfirmedInputs: false`.
  - `getTransaction({ detail: true })` on PoS coinstake (`tx[1]`) → `coinstake: true, reward: 151130500, fee: 0, unconfirmedInputs: false` (`1.5 BLK` + `0.01130500 BLK` fees).
  - `getTransaction({ detail: true })` on normal spend (`tx[2]`) → `coinstake: false, fee: 32300, unconfirmedInputs: false`.
  - `getTransaction({ detail: true })` on missing txid → `null`.
- Review passed with no high-confidence bugs found.

---

## Phase 4 — `packages/bitcore-node` (Isolated in `src/modules/blackcoin/` & `src/providers/chain-state/blk/`)

Design matches `BCH`/`DOGE`/`LTC`: keep `src/modules/bitcoin/VerificationPeer.ts`, `src/models/transaction.ts`, `src/types/namespaces/Bitcoin/Transaction.ts`, `packages/bitcore-p2p`, `src/routes/api/fee.ts`, `src/providers/chain-state/internal/`, `src/services/socket.ts`, and `src/services/event.ts` **untouched**. Only `package.json` (`@bitpay-labs/bitcore-lib-blk`) and 1-line `src/modules/index.ts` (`BLK: './blackcoin'`) are edited outside Blackcoin directories.

- `src/modules/blackcoin/index.ts`: registers `Libs` (`@bitpay-labs/bitcore-lib-blk`, `@bitpay-labs/bitcore-p2p`), `BlackcoinP2PWorker`, `BLKStateProvider`, and `BlackcoinVerificationPeer`.
- `src/modules/blackcoin/transaction.ts`: `BlackcoinTransactionModel extends TransactionModel` (`BlackcoinTransactionStorage`), `IBlkTransaction`, `isCoinstakeTx()`; wraps `super.streamMintOps()` (non-P2PK literal `'false'` → `''` after P2PK recovery) and `super.streamTxOps()` (persists `coinstake`, including copying `parentTx.coinstake` in parent-chain branch).
- `src/modules/blackcoin/block.ts`: `BlackcoinBlock extends BitcoinBlock` (`BlackcoinBlockStorage`) overriding `processBlock()` to use `BlackcoinTransactionStorage.batchImport()` and `getBlockOp()` for PoS `reward` via `{ chain, network, mintTxid, mintIndex }` `CoinStorage` lookups (log + fallback on missing coins); exports shared `getBlackcoinBlockFee()` skipping both `coinbase` and `coinstake` with a `feeRates.length === 0` guard.
- `src/modules/blackcoin/p2p.ts`: `configureBlackcoinP2P()` (`protocolVersion: 70016`, `Network` object to `Messages` & `Pool`, 3-arg `messages.add` for 86B `BlackcoinHeadersMessage` and per-command `makeNoopMessage` for the 7 commands, `MSG_WITNESS_TX`/`MSG_WITNESS_BLOCK` `GetData` upgrade) and `BlackcoinP2PWorker` (defaults `blockModel = BlackcoinBlockStorage`, recreates disk-format `multiThreadSync` with `Block.fromBuffer` + `INITIALSYNCDONE`, overrides `processTransaction()` to call `BlackcoinTransactionStorage.batchImport()`).
- `src/modules/blackcoin/VerificationPeer.ts`: shares `configureBlackcoinP2P()`, defaults `blockModel = BlackcoinBlockStorage`, overrides `resync()` to call `this.blockModel.processBlock(...)`, and wraps `super.validateDataForBlock(blockNum, tipHeight, false)` to filter out `NEG_FEE` errors when `tx.coinstake === true` (re-logging remaining errors if `log` is `true`).
- `src/providers/chain-state/blk/blk.ts`: `BLKStateProvider extends InternalStateProvider` (`constructor(chain = 'BLK')`) overriding `getFee()` (cached `BLK/kvB`: `mempoolminfee` → `minrelaytxfee` → `getnetworkinfo().relayfee`), `getBlockFee()` (delegates to `getBlackcoinBlockFee()`), and `isValid()` (strips `blackcoin:` before address validation).

### Phase 4 Status (Completed & Verified — Isolated in `modules/blackcoin/`)
- Compiled cleanly in Docker (`node:26.13.1-trixie`, TypeScript `5.9.3`, `strict: true`).
- Unit tests in Docker: `blackcoin.test.js` (**15/15 passing** in Phase 4, **16/16 passing** after Phase 5 `MSG_WITNESS_BLOCK` test) and full `build/test/unit/**/*.test.js` (**469 passing, 0 failing, 1 pending** prior to the Phase 5 test).

---

## Phase 5 — `regtest` End-to-End Verification

1. Start MongoDB (Docker) and `blackcoin-more-284/src/blackmored -regtest` (P2P `35714`, RPC `35715`).
2. Start `bitcore-node` with `BITCORE_CONFIG_PATH=blackcore.regtest.config.json`.
3. Verify:
   - Peer stays connected at `70016` (no silent disconnect on `wtxidrelay` / `sendaddrv2` / `sendcmpct` / `addrv2` / `sendheaders` / `feefilter` / `sendtxrcncl`; conditional `addrv2`/`sendtxrcncl` are covered defensively).
   - `getheaders` / `headers` syncs 86B entries cleanly.
   - Single-thread sync (P2P `block` with `nFlags`) and multi-thread sync (`getblock [hash, 0]` without `nFlags`) produce identical DB state.
   - Mine PoW blocks via `generatetoaddress`; test legacy, P2SH, P2WPKH, and Taproot (`blrt1p...`) sends, mempool relay, and broadcasts (`POST /api/BLK/regtest/tx/send`).
   - Verify `/api/BLK/regtest/fee/2` returns `getmempoolinfo`/`getnetworkinfo` feerate (no `-32601`).
   - Verify `/api/BLK/regtest/valid/blackcoin:<addr>` returns `{ isValid: true, type: 'addr' }`.
   - Verify `VerificationPeer` passes cleanly on regtest blocks.
4. Run unit tests for PoS coinstake paths using a captured mainnet/testnet PoS block fixture (since `generatetoaddress` only mines PoW):
   - Negative `tx.fee` allowed on coinstake in `VerificationPeer`.
   - Non-zero PoS `block.reward` and `op.updateOne.update.$set.reward` storage.
   - `getBlockFee()` excludes coinstake (including 2-tx coinbase+coinstake-only blocks).
   - Empty `vout[0]` stores `""` (not `"false"`).
   - Non-empty `vchBlockSig` and parsed `nFlags` (`BLOCK_PROOF_OF_STAKE`) on PoS block disk/wire round-trips.

### Phase 5 Status (Completed & Verified on Live Staked Regtest)
- Verified against live `blackmored -regtest` on `host.docker.internal` (`35714`/`35715`, protocol `70016`, `170`→`191` blocks, **both PoW and live staked PoS blocks starting at height `154`**) with MongoDB `4.4` and `bitcore-node` in Docker using standalone `blackcore.regtest.config.json`.
- **Single-thread P2P sync (`threads: 0`)**: synced `0..177` in `~0.4s`, stayed connected at `70016`, streamed new staked PoS blocks live, `falseAddrs: 0` (`emptyVout0Addrs: ['']`), `badRewards: 0`, `badFeeData: 0`, `unprocessed: 0`, `negNonCoinstake: 0`. `BlackcoinVerificationPeer` passed **`179/179` (`failed: 0`)**.
- **Multi-thread RPC sync (`threads: 2`)**: synced `187` blocks in `~0.48s` and transitioned cleanly to live P2P sync; `mtFalseAddrs: 0`, `mtCoinstakes: 29`. `BlackcoinVerificationPeer` passed **`191/191` (`failed: 0`)**.
- **REST API & live v2 tx broadcast** (`POST /api/BLK/regtest/tx/send` via `crypto-wallet-core` `BLKTxProvider` at `100 sat/B`, confirmed in staked PoS block `187`, `reward: 150121100`):
  - `P2PKH` (`68b8dce4...`, `fee: 22000`), `P2WPKH` (`765589b1...`, `fee: 14100`), `P2SH-P2WPKH` (`dae2c8c9...`, `fee: 16400`), `P2TR` `blrt1p...` key-path (`eaf642f0...`, `fee: 13000`).
  - Live `P2WSH` 2-of-2 multisig (`f50da7a5...`, `fee: 16900`, mempool `size: 334`) and `P2TR` BIP-342 Tapscript `OP_CHECKSIG` script-path (`7cb2bee6...`, `fee: 20000`, mempool `size: 219`) broadcast via API, accepted by `blackmored`, and indexed with exact witness-inclusive sizes via `MSG_WITNESS_TX`.
  - `/fee/2` → `{ feerate: 0.001, blocks: 2 }`, `/valid/blackcoin:blrt1q...` → `addr`, `/valid/blackcoin:blk1q...` → `invalid`, `/block/0`, `/block/tip`, `/block/187`, `/block/187/fee`, `/tx/:txid`, `/address/:addr/balance` all HTTP `200`.
- **E2E Finding Fixed (`MSG_WITNESS_BLOCK` / `MSG_WITNESS_TX`)**: upstream `bitcore-p2p` requests `MSG_BLOCK = 2` (non-witness) instead of `MSG_WITNESS_BLOCK = 0x40000002`, so P2P-synced sizes previously omitted SegWit witness bytes (`113` vs `222` on P2WPKH tx `765589b1...`). Fixed entirely inside `src/modules/blackcoin/p2p.ts` by upgrading `TX`/`BLOCK` `getdata` requests to `MSG_WITNESS_TX` (`0x40000001`) / `MSG_WITNESS_BLOCK` (`0x40000002`) — zero upstream edits. Re-verified with `blackcoin.test.js` (**16/16 passing**) and fresh live P2P sync (`0..199` in `~0.56s`): **0 diffs** in `hash`, `size`, `reward`, `transactionCount`, `tx.size`, `tx.fee`, `tx.coinstake`, `feeData.feeTotal`, `mean`, and `median` across all `188` multi-thread-synced blocks (`0..187`; `height 185` differed only on `mode` tie-break order across 4 unique rates; `188..193` were synced by the pre-fix container after switching to live P2P).

---

## Phase 6 — `testnet` Validation

1. Configure `BLK.testnet` (P2P `25714`, RPC `25715`, `tblk1...`).
2. Sync real testnet blocks (including historical v1 `tx.nTime` transactions, `nVersion <= 6` scrypt headers, `nVersion > 6` double-SHA256 headers, and real PoS blocks).
3. Run `VerificationPeer` (`verify:db` / deep scan) across synced PoS and PoW ranges.
4. Spot-check API endpoints (`/block/:id`, `/block/:id/fee`, `/tx/:txid`, `/address/:addr/balance`, `/fee/2`).

### Phase 6 Status (Core Validation Complete — Teardown Done)
- **Target daemon**: `192.168.0.207` (`25714` P2P / `25715` RPC, `/Blackcoin More:28.4.2/`, protocol `70016`, `-txindex=1`, tip `3,085,212`, `initialblockdownload: false`, **no wallet loaded**).
- **Clean testnet sync & invariants**: synced from genesis (`0`) to **`69,207`** (`~1,025–1,085 blocks/min` at `threads: 4`), covering scrypt genesis (`0`, `version: 1`, `size: 186`, `reward: 0`), double-SHA256 v7 PoW (`1`, `version: 7`, `size: 174`, `reward: 1000000000000`), historical `v1` `nTime` spends (block `49`: `reward: 150040000`, `feeData.feeTotal: 40000`, empty `vout[0]` addrs `["", "", ""]`), real PoS blocks, and modern `version: 536870912` blocks. MongoDB invariants verified at `3,048` blocks: `unprocessed: 0`, `falseAddrs: 0`, `badRewards: 0`, `negNonCoinstake: 0`, `badFeeData: 0`.
- **`BlackcoinVerificationPeer` & `BlkRpc`**:
  - `BlackcoinVerificationPeer` on real testnet ranges `0..200` and `2000..2200`: **`402/402 passed, 0 failed`**.
  - `BlkRpc` live against `192.168.0.207:25715`: `estimateFee()` → `100`, genesis (`version: 1`), block `1` (`version: 7`, `txVersion: 1`, `txTime: 1538682334`), block `49` coinstake (`coinstake: true`, `reward: 150040000`) & v1 spend (`fee: 40000`, `txTime: 1538815647`), tip `3,085,212` coinstake (`reward: 150000000`, `fee: 0`), missing tx → `null`.
- **REST API, BWS, `bwsKeys`, BWC, `bitcore-client`, `bitcore-cli` *(all live-verified while syncing; `allowRegtest` unset)***:
  - REST: `/block/0`, `/block/1`, `/fee/2` → `{"feerate":0.001,"blocks":2}` (`blocks` echoes URL target; `feerate` stays at Blackcoin's `0.001` BLK/kB consensus floor), `/valid/blackcoin:` accepts `tblk1...` (`{"isValid":true,"type":"addr"}`) and rejects `blrt1...`, `blk1...`, and extended/modified addresses (`{"isValid":false,"type":"invalid"}`).
  - BWS (`blackcore-bws-testnet`, `BWS_CONFIG_PATH`): `bws.js` + `messagebroker.js` (`127.0.0.1:3380`) + `bcmonitor.js` (scoped to **`blk.testnet` only** via launcher so `_.merge` does not connect to BitPay public APIs) connected cleanly to both `wallets V8 (blk/testnet)` and `block V8 (blk/testnet)`. `bwsKeys` verified (bad key rejected; valid key joined `/BLK/testnet/wallets`; `x-reprocess` `401`/`200`). `Regtest is not allowed` confirmed.
  - BWC: created live `P2WPKH` wallet (`useNativeSegwit: true, segwitVersion: 0, n: 1`) → `tblk1qz8c4xqq3wjtdrkymv593wcz2vf0lrcpzj7csys`, balance `0`.
  - `bitcore-client`: created live `p2wpkh` wallet directly against `bitcore-node:3000/api` → `tblk1q8gk5z3dy7zv9ywe7synlrk58elz4hrne4ldzqa`, `/balance` HTTP `200` (`8 ms`).
  - `bitcore-cli` (`11.12.1`): interactive creation of `BLK Testnet` `1-of-1 [BIP44 P2WPKH]` (`mytestnet`), `status` returned `complete` / `0 BLK`, mnemonic recovered via `new Key({ seedType: "object", seedData: w.key })`.
  - `bitcore-lib-blk`: verified `livenet`/`testnet`/`regtest` Bech32 prefixes (`blk`/`tblk`/`blrt`) and distinct `xpubkey` bytes (`testnet: 0x043587cf`, `regtest: 0x0488b21e`).
- **Operational quirks documented** (full guide in `agent/ClientTesting.md`): `bitcore-cli` `EDITOR=cat` mnemonic display workaround, `BWC` `useNativeSegwit: true` + `n: 1` + `new Key({ seedType: "object", seedData: w.key })`, `bitcore-client` lowercase `addressType` + `password` + `TextFile` storage + `deriveAddress()`, stale `syncingNode:BLK:testnet` lock after container recreate, `bcmonitor` scoping, and optional BWS worker requirements (`emailservice` rejects `mailer: "dummy"`, `pushnotificationsservice` requires auth key, `fiatrateservice` polls BitPay public APIs).
- **Clean from-scratch rebuild & unit tests (`HEAD = 1b3ab783f`, Node `v26.13.1`, npm `11.20.0`)**:
  - Deleted all 8 `packages/*/build` and `packages/*/ts_build` dirs and ran fresh `npm ci --no-audit --no-fund` (`3,273` packages, exit `0`, **`9/9` compiled workspaces OK** incl. `bitcore-contracts` `hardhat compile` / 7 Solidity files with `solc 0.8.34`).
  - Fresh ephemeral `--rm --exit` Docker unit tests: `bitcore-lib-blk` (**55**), `crypto-wallet-core` (**8**), `crypto-rpc` (**8**), `bitcore-node` (**16**), `bitcore-client` (**4**), `bitcore-wallet-client` (**7**), `bitcore-wallet-service` (**25**), `bitcore-cli` `utils.test.js` (**114**). *(Note: `bitcore-client` `compile` uses `tsconfig.prod.json`, so `ts_build/test` is emitted only by `npm run build` / `npm test`.)*
- **Environment teardown**: stopped and removed `blackcore-clients-testnet`, `blackcore-bws-testnet`, and `blackcore-node-testnet`, and dropped all `10` non-system MongoDB databases from `blackcore-mongo` (`admin`, `config`, `local` remain).
- **Remaining unverified / next**: live `tBLK` spends (requires a funded wallet / faucet — `192.168.0.207` had no wallet loaded), indexing beyond `69,207` to tip `3,085,212` (spot-checking modern SegWit/Taproot blocks in a dedicated test environment), and wiring `packages/insight` (`BLK` + `tBLK` only).

---

## Phase 7 — `mainnet` Rollout

1. Configure `BLK.mainnet` (`livenet`, P2P `15714`, RPC `15715`, `blk1...`).
2. Initial sync using multi-thread RPC sync (`threads > 0`), then verify transition to live P2P sync.
3. Confirm wallet/client documentation notes **`nCoinbaseMaturity = 500`** for both `coinbase` and `coinstake` coins on mainnet.
4. Note `PruningService` limitation if using HTTPS RPC (`src/services/pruning.ts:105` omits `protocol`).

### Phase 7 Status (In Progress — Tests 1, 2, 3, 5, PoS `10,001` & Protocol V2 `319,001` Passed; Syncing Toward Protocol V3)
- **Target daemon**: `192.168.0.207` (`15714` P2P / `15715` RPC, `/Blackcoin More:28.4.2/`, protocol `70016`, `chain: "main"`, `txindex` + `coinstatsindex` synced at `6,160,649`+, `initialblockdownload: false`, `listwallets: []`).
- **Docker stack (`blackcore-mainnet` network)**: `blackcore-mongo` (`blackcore_mainnet` + `bws_mainnet`), `blackcore-node-mainnet` (`:3000`, `threads: 4`, syncing from genesis), `blackcore-bws-mainnet` (`:3232`, `messagebroker.js` + `bcmonitor.js` scoped to `blk.livenet` only + `bws.js`), and `blackcore-clients-mainnet` (`EDITOR=cat`, `BITCORE_CLI_CHAIN=blk`, `BITCORE_CLI_NETWORK=mainnet`, `bitcore-cli` `11.12.1`).
- **Live smoke checks passed**: `/block/0` (`000001faef25dec4…`, `version: 1`, `size: 186`), `/fee/2` (`{"feerate":0.001,"blocks":2}`), `/valid/blackcoin:` (`blk1q…` valid; `tblk1q…`/`blrt1q…` invalid), `BWC` (`livenet` `P2WPKH` `blk1qza4ma5llee58f4evgvts3xmlw667v2seqq48yn`, balance `0`), `bitcore-client` (`mainnet` `p2wpkh` `blk1qvp2qgqup883v477dfkwyyh273sknvj7rwgs0f8`, balance `0`).
- **Test 1 — `BlkRpc` + `bitcore-lib-blk` cross-era spot-checks *(all 12 checks passed, `headerHashMatch: true`, `parsedSize === size`, `powOk: true` on PoW, missing tx → `null`, `estimateFee()` → `100` sat/vB)***:
  - `0` (2014 scrypt genesis, PoW, `v1`, `186B`, `vchBlockSig: 0B`), `1` (scrypt PoW, `v6`, `174B`), `10,000` (last PoW, scrypt, `v6`, `212B`).
  - `5,001` (first PoS overall — hybrid PoW/PoS era `5,001..10,000` contains `2,553` PoS blocks), `10,000` (last PoW block, scrypt, `v6`, `212B`).
  - `10,001` (first pure-PoS block, scrypt, `v6`, 8 txs, `4,408B`, `vchBlockSig: 70B`, `tx1 vout[0]: ""`, `tx2` v1 spend `558B`), `10,002` (PoS, `v6`, 3 txs, `1,004B`, `vchBlockSig: 71B`, `tx2` v1 spend `524B`).
  - `1,000,000` (`v7` double-SHA256 PoS, `v1` tx, `400B`, `70B` sig), `2,000,000` (`536870912` BIP-9 PoS, `v1` tx, `446B`, `71B` sig), `3,000,000` (`v7` PoS, `v1` tx, `401B`, `71B` sig), `4,000,000` (`536870912` PoS, `v1` tx, `403B`, `71B` sig).
  - `5,000,000` (`536870912` PoS, **`v2` tx / `nTime: 0`**, `395B`, `71B` sig), **tip `6,160,653`** (`536870916` PoS, **30 txs, `v2` tx**, `9,628B`, `70B` sig, `tx1 vout[0]: ""` `283B`, `tx2` `323B`).
- **Test 2 — `BlackcoinVerificationPeer` + MongoDB invariants *(passed on `0..4,000`)***:
  - `blackcore_mainnet` (`4,001` blocks, `26,118` txs, `88,188` coins, `v1–v6` scrypt PoW): `unprocessed: 0`, `falseAddrs: 0`, `badRewards: 0`, `negNonCoinstake: 0`, `badFeeData: 0`.
  - `BlackcoinVerificationPeer` on real mainnet ranges `0..200` and `3,800..4,000`: **`402/402 passed, 0 failed`** (`exit 0`).
  - **PoS transition verified (`10,000..10,200`; DB synced through height `17,358`)**: `BlackcoinVerificationPeer` **`201/201 passed, 0 failed`** (`exit 0`); `blackcore_mainnet` (`17,360` blocks, `77,893` txs, `9,912+` coinstake txs, `255,940` coins) has `unprocessed: 0`, `falseAddrs: 0`, `badRewards: 0`, `negNonCoinstake: 0`, `badFeeData: 0`. First PoS block overall is **`5,001`** (`2fac9021…`, coinstake `2f27bd6d…`, `fee: -48,055,753`); `5,001..10,000` is the hybrid PoW/PoS era (`2,553` PoS blocks); last PoW block is **`10,000`** (`nLastPOWBlock = 10000`); first **pure-PoS** block is **`10,001`** (`version: 6`, `size: 4,408`, `transactionCount: 8`, `reward: 31,870,337`, `feeData.feeTotal: 2,060,000`, coinstake `749ae4f8…` `fee: -31,870,337`, exact negative mirror of `reward`, empty `vout[0]` `""`, `value: 0`).
- **Test 3 — `bwsKeys`, `x-reprocess`, and cross-network guards *(passed live, `allowRegtest` unset)***:
  - Socket.IO `/BLK/mainnet/wallets`: bad `bwsKey` → `failure: Authentication failed`; valid `bwsKey` + bad sig → `failure: Authentication failed`; valid `bwsKey` + valid sig → joined cleanly. *(Use default Socket.IO transport matching `v8.ts`.)*
  - `POST /api/BLK/mainnet/wallet/:pubKey`: bad `x-reprocess` → HTTP `401` (`Authentication failed`); valid `bwsKeys[0]` `x-reprocess` → HTTP `200`.
  - Regtest guard: `createWallet` with `network: 'regtest'` → `BADREQUEST: Regtest is not allowed for this environment`.
  - `ChainService.get('blk').validateAddress()` on `livenet` (**8/8**): accepts `P2PKH` (`B…`), `P2SH` (`b…`), `P2WPKH` (`blk1q…`), `P2TR` (`blk1p…`); rejects `test P2PKH` (`mjLHr…`), `test P2SH` (`2N3ag…`), `test P2WPKH` (`tblk1q…`), and `regtest P2WPKH` (`blrt1q…`) with `INCORRECT_ADDRESS_NETWORK`.
  - `Utils.parseXPubKeyForNetwork()` / `compareNetworks()` (**5/5**): `testXpub` on `livenet` → `null`, `mainXpub` on `livenet` → `'livenet'`, `livenet` vs `testnet`/`regtest` → `false`, `livenet` vs `livenet` → `true`.
- **Test 5 — Deep tip block `6,160,653` parity (`30` txs, `62` outputs, `version: 536870916`) *(passed — 0 mismatches)***:
  - `headerHashMatch: true`, `rpcSize === parsedSize === 9,628`, `txCountRpc === txCountParsed === 30` (all `v2`), `txidMismatches: 0`, `sizeMismatches: 0`, `versionMismatches: 0`, `addrMismatches: 0`.
  - Output types: `30` `pubkeyhash`, `30` `nulldata` (`OP_RETURN`), `2` `nonstandard`.
  - `tx[0]` (SegWit commitment coinbase `89ce02290bda…`): `size: 149`, `vsize: 122`, `hasWitness: true`, `outSats: 0`, `getTxSizeMatch: true`.
  - `tx[1]` (PoS coinstake `c2b5cd9bb81f…`): `size: 283`, `fee: -150,904,400` (`1.50 BLK` + `28 × 32,300` fees — exact to the sat), `getTxSizeMatch: true`.
  - `tx[2..4]` (spends): each `size: 323`, `vsize: 323`, `fee: 32,300` (`100 sat/B`), `getTxSizeMatch: true`.
- **Protocol V2 (`v7`) transition verified live (`319,000` → `319,001`)**:
  - Verified against `blackcoin-more-262/src/kernel/chainparams.cpp:94-117`, `src/consensus/params.h:121`, and `src/validation.cpp:1672-1675,2450-2457`:
    - `nProtocolV2Time = 1407053625` (`2014-08-03T08:13:45Z`): last `v6` block **`319,000`** (`fde1e196…`, `bits: 0x1d01e8de`); first `v7` block **`319,001`** (`36a15462…`, `reward: 34,092,425` sats, `processed: true`); `posLimitV2` (`0x000000000000ffff...`, compact `0x1b00ffff` / `453,050,367`) difficulty reset activates at **`319,002`** (raising retargeted difficulty to `~1.2M` by `320,016`).
    - At tip `319,965` (`2014-08-04T01:40:32Z`): `987` `v7` blocks indexed (`0` unprocessed), `395` with user txs (`0` bad/non-positive `feeData`); across `300,000..314,633`, `3,598/3,598` multi-tx blocks (`transactionCount > 2`) have `feeTotal > 0` (`0` negative, `0` zero).
  - **Protocol V3 (fixed `1.5 BLK` = `COIN * 3 / 2` + fees)** activates by timestamp at **`nProtocolV3Time = 1444028400` (`2015-10-05T07:00:00Z`)**, **not** at height `325,000` (PoS v2 still uses variable coin-age rewards).

---

## Additional Packages Completed (`bitcore-client`, `bitcore-cli`, BWS, BWC)

- **`packages/bitcore-client`**: added `BLK` (`BitcoreLibBlk`, `p2pkh`/`p2sh`/`p2wpkh`/`p2tr`) in `src/wallet.ts` + `getHdKeyLib(chain)` helper (uses each lib's `HDPrivateKey` only when it supports `fromSeed`, `derive`, and `toObjectWithBufferPrivateKey`, keeping `BTC`/`BCH`/`LTC`/`DOGE` and non-UTXO chains compatible) + `test/unit/wallet.blk.test.ts` (**4/4 passing**). Compiled clean (`test:types` pass), **95/95 existing passing** in Docker, and live Taproot wallet smoke test passed against `http://127.0.0.1:3000/api` (derived `blrt1p...` receive & change addresses and queried balance).
- **`packages/bitcore-cli`**: added `case 'blk':` in `src/utils.ts` (`getFeeUnit`, `amountFromSats`, `amountToSats`), `CHAIN_COLOR.blk` & `ADDRESS_TYPE.BLK` in `src/constants.ts`, and `bech32Libs.blk` in `src/prompts.ts`. Compiled clean and smoke-tested (`100 sat/B`, `1.5` ↔ `150000000n`). *(Interactive prompt tests require a TTY.)* **Important quirk (`src/utils.ts:235-272`)**: `Utils.showMnemonic()` calls `external-editor`'s `edit()` (`$VISUAL`/`$EDITOR`, falling back to `vi`/`vim`). In minimal Docker images without an editor (e.g., `node:26.13.1-trixie`), wallet creation/join completes and saves the encrypted wallet to `~/.wallets/<name>.json` without displaying the phrase; use `EDITOR=cat bitcore-cli <walletName>` (or install `nano`/`less`). `bitcore-cli <name> export` writes an encrypted JSON backup and does not print the plaintext mnemonic.
- **`packages/bitcore-wallet-client` (BWC)**: added `blk` (`BitcoreLibBlk`, SLIP-0044 `10'` mainnet / `1'` testnet & regtest, `isSegwit`, `Utils.getBitcoreLib(chain)`, `serverAssistedImport()` single-sig & multisig permutations + `Utils.isUtxoChain` `addressType` recovery, `xprivkey`-aware regtest key serialization in `Key`, `payproV2`, `verifier`, `credentials.isComplete()`, and always-`v2` in `Utils.buildTx()`) + `test/blk.test.ts` (**7/7 passing**). Compiled clean, **850 passing, 0 failing, 12 pending** in Docker (plus 24/24 non-UTXO `Key.createCredentials()` smoke check across `eth`/`matic`/`arb`/`base`/`op`/`arc`/`xrp`/`sol`). *(Note: `key.createCredentials()` / `bwc.createWallet()` require `useNativeSegwit: true, segwitVersion: 0` for `P2WPKH`/`P2WSH` or `segwitVersion: 1` for `P2TR`; passing only `addressType: 'P2WPKH'` silently falls back to `P2PKH`.)*
- **`packages/bitcore-wallet-service` (BWS)**: added isolated `src/lib/chain/blk/index.ts` (`BlkChain extends BtcChain`, forcing `v2` txs in `getBitcoreTx()`, implementing per-script dust thresholds: `9,800` P2WPKH, `11,000` P2WSH/P2TR, `18,000` P2SH, `18,200` P2PKH, `0` `OP_RETURN`, and overriding `getEstimatedSizeForSingleInput()` for `P2SH` multisig `OP_PUSHDATA1`/`OP_PUSHDATA2`/3-byte varint sizes) and registered `BLK`/`blk` in `chain/index.ts`, `common/{constants,defaults,utils}.ts` (`NETWORKS.blk = ['livenet', 'testnet', 'regtest']`, `NATIVE_SEGWIT_CHAINS`, `TAPROOT_CHAINS`, `FEE_LEVELS.blk` at `100000` sat/kvB, optional `(chain?, network?)` on `getAddressCoin`/`translateAddress`, `hasDistinctRegtestEncoding`, `parseAddress`, `resolveAddressNetwork`, `parseXPubKeyForNetwork` with `BitcoreLib` fallback for non-UTXO chains), `types/chain.d.ts` (`getDustThresholdForUtxo?`), `chain/btc/index.ts` (`getChangeDustThreshold` hook, `hasDistinctRegtestEncoding`-aware `validateAddress()` / `_isCorrectNetwork()`), `server.ts` (`_normalizeTxHistory()` per-output dust resolver, `joinWallet()`, `getAddressUtxos()`), `model/address.ts`, `model/wallet.ts`, `blockchainexplorers/v8.ts` (`BitcoreLibBlk` maps), `blockchainexplorer.ts`, `config.ts` (default V8 explorer entries for `livenet` and `testnet` only — override `url` for self-hosted `blackcore-node`, and add `blockchainExplorerOpts.blk.regtest` explicitly for regtest), `emailservice.ts`, and `pushnotificationsservice.ts` + `test/chain/blk.test.ts` (**12/12 passing**). Compiled clean (full BWS suite prior to the final `validateAddress()`/`P2SH` fixes: **2,999 passing, 0 failing, 21 pending**; all `test/chain/*.test.js` + `model/address.test.js`: **117/117 passing**).
- **Review fixes (committed on `v11` — 4 BLK-specific + 5 split upstream-generic commits)**:
  - BLK-specific (`e87e71866`, `eb5cca1bc`, `c907c6b6e`, `1b3ab783f`): `BlockHeader.validProofOfWork()` uses `this._getHash()` for `version > 6` double-SHA256 (`blockheader.js`: **9/9 passing**), `BlkChain` per-script dust thresholds, `BlkChain.getEstimatedSizeForSingleInput()` `P2SH` multisig sizing (`1b3ab783f`), and regression tests covering `BTC`/`BCH`/`LTC`/`DOGE` `Wallet.create()`, all 8 non-UTXO chains in `joinWallet()`, `allowRegtest: true` rejecting `tpub`/`tblk...`, `_normalizeTxHistory()` keeping valid SegWit/Taproot/P2SH receipts, and `P2SH` multisig input boundaries up to 15-of-15.
  - Upstream-generic, chain-agnostic (`386725f69` `bitcore-client`, `b24ff0be2` `bwc`, `a3adf3deb` BWS dust thresholds, `f8a4e941e` BWS distinct regtest encodings, `fc0c07e9f` BWS `getAddressCoin`/`translateAddress`): zero `'blk'`/`'BLK'` branches in vanilla files. *(Note: if submitting any generic commit as a standalone upstream PR, equivalent tests should be added to the upstream test files.)*
- **Extended live regtest stress & edge-case suite *(20/20 passing against `blackmored -regtest`, `941` blocks / `749` PoS)***:
  - Fixed `P2SH` multisig `bad-txns-fee-not-enough` by overriding `BlkChain.getEstimatedSizeForSingleInput()` (accounting for `OP_PUSHDATA1` for `> 75B`, `OP_PUSHDATA2` for `> 255B` / `8+` key redeem scripts, and 3B `scriptSig` varint for `> 252B`, with regression assertions for `2-of-2`, `2-of-3`, `3-of-3`, `3-of-5`, `8-of-8`, and `15-of-15`); verified live `P2SH 2-of-3` (`fee=37000`, `vsize=369`, `v=2`).
  - Verified all address types (`P2PKH`, `P2SH` 2-of-3, `P2WPKH`, `P2WSH` 2-of-3, `P2TR`, `P2SH-P2WPKH`, BIP-342 Tapscript `OP_CHECKSIG`), `OP_RETURN` `220B`/`221B` boundary, exact per-script dust rejections/receipts (`9800`/`11000`/`18000`/`18200`), `15,900` sat P2WPKH change retention, `allowRegtest: true` guards (`tblk1`/`tpub`/`blk1`/`B...`/`b...`), 25-output fan-out, 25-UTXO fan-in, `sendMax` incl. `9,800` sat P2WPKH UTXO, `25/25` parallel REST reads (`22ms`), `bitcore-client` regtest create/derive across all 4 types, and MongoDB invariants (`unprocessed: 0`, `falseAddrs: 0`, `badRewards: 0`, `negNonCoinstake: 0`, `badFeeData: 0`).
- **Live BWS + BWC regtest E2E (Docker `blackcore-bws` on `:3232` → `blackcore-node` `:3000` → `blackmored` `:35715`, `allowRegtest: true`, `blockchainExplorerOpts.blk.regtest: { url: 'http://blackcore-node:3000', apiPrefix: '/api' }`)**:
  *(Note: BWS `src/config.ts` and `src/lib/blockchainexplorer.ts` define `blk` defaults only for `livenet` and `testnet`; regtest fails with `No url found for provider: v8:blk:regtest` unless `blockchainExplorerOpts.blk.regtest.url` is configured.)*
  - `P2WPKH` single-sig (`blrt1q8a4d...`): create → fund `2M` sats → balance → txp → sign → broadcast `08aee78b...` (`onChainVersion: 2`, `fee: 14100`).
  - `P2TR` Taproot single-sig (`blrt1pjvpc...`): full lifecycle → broadcast `fbcd228b...` (`onChainVersion: 2`, `fee: 14200`).
  - `P2WSH` 2-of-2 multisig (`blrt1q5a8l...`): create → join → fund `2M` sats → dual-sign → broadcast `405718f0...` (`onChainVersion: 2`, `fee: 18100`).
- **Live `bwsKeys` Socket.IO `wallets` room + `x-reprocess` E2E (Docker `blackcore-node` `:3000` ↔ `blackcore-bws` client → `blackmored` `:35715`, ephemeral regtest key)**:
  - Unauthorized `bwsKey` joining `/BLK/regtest/wallets` rejected (`Authentication failed`).
  - Authorized `bwsKey` joined `/BLK/regtest/wallets` cleanly (0 failures) alongside `/BLK/regtest/inv`.
  - `POST /api/BLK/regtest/wallet/:pubKey`: invalid `x-reprocess` rejected with HTTP `401`; valid `bwsKeys[0]` `x-reprocess` accepted with HTTP `200` (wallet `038aa3d8...`, address `blrt1q34q2...`).
  - Live push events received on `/BLK/regtest/wallets` and `/BLK/regtest/inv`: `coin` (`25000000` sats, `walletsCount: 1`), `tx` (`aba0b87b...`, `walletsCount: 1`), and `block` (`8a3f430e...`). *(Note: `bitcore-node` only emits `coin`/`tx` events at mempool height `< SpentHeightIndicators.minimum`, so on an actively staking regtest node a tx mined before `blackmored`'s P2P trickle `inv` fires emits only `block`.)*

### Full 71-Commit Audit & Fix Verification (`11.12.2`, `HEAD = 8151649ce`)
- Audited commits `bdf5d3174`..`0ce0b3e33` against `blackcoin-more-284` and applied 5 verified fixes in **`8151649ce`** (`FutureDrift`, stripped tx size + empty-output checks, v1 `nTime` in `_estimateSize()`, `MerkleBlock` single-tx proof + root/flag validation, and disabling BIP125 RBF across CWC/BWS/BWC).
- Clean Docker compile (`crypto-wallet-core`, `bitcore-wallet-service`, `bitcore-wallet-client`, `bitcore-node`) exited `0`; targeted compiled BLK suites passed **`29/29`** (`bitcore-lib-blk` full suite: `2,705 passing, 1 pending`).
- Live `blackcore-node-mainnet` resolves `@bitpay-labs/bitcore-lib-blk@11.12.2` and `@bitpay-labs/crypto-wallet-core@11.12.2` and is syncing past **`345,102`** (`2014-08-23T12:38:08Z`, `version: 7`, `feeTotal: 10000`).

---

## Phase 8 — `packages/insight` Explorer UI *(Implemented & Running Locally)*

Scope decision: **`mainnet` (`BLK`) and `testnet` (`tBLK`) only** (matching upstream Insight — no `rBLK` tile), configured via `REACT_APP_*` env vars with local `BLK.svg` icon fallback, `BLK` search regexes, PoS coinstake fee/empty-address guards, and CoinPaprika spot price + 24h sparkline (skipped on `testnet`).

### Phase 8 Status (Implemented & Live Against Mainnet)
- **Installed & built in Docker** (`node:26.13.1-trixie`): `npm run insight:install -- --no-audit --no-fund` (`1,653` packages); built with `GENERATE_SOURCEMAP=false`, `NODE_OPTIONS="--openssl-legacy-provider"`, `REACT_APP_API_ROOT=http://127.0.0.1:3000/api`, `REACT_APP_SUPPORTED_CURRENCIES=BLK`, `REACT_APP_SHOW_TESTNET_TILES=false` (prevents red `tBLK` tile while only mainnet is running; flip to `true` when both networks are served under the same API root).
  - **Build & VM sizing gotcha:** initial un-capped Webpack build on Colima's default `2 GiB` VM triggered the OOM killer on `blackcore-mongo` (`Exited (137)` at height `33,181`). Resized Colima to **`4 CPUs / 6 GiB RAM`** (`colima stop && colima start --cpu 4 --memory 6`, Docker limit `5.772 GiB`): Insight now builds cleanly in **`11s`** (`main.9cdc85cf.js`). On `2 GiB` VMs, keep `--max-old-space-size=900`.
- **Files changed in `packages/insight`**:
  - `src/assets/images/BLK.svg`: local Blackcoin emblem (avoids 5 `bitpay.com` 404s).
  - `src/utilities/constants.ts`: env-driven `REACT_APP_API_ROOT`, `REACT_APP_API_ROOT_ETH`, `REACT_APP_SUPPORTED_CURRENCIES`, `REACT_APP_SHOW_TESTNET_TILES`, `colorCodes.BLK`/`TBLK`, CoinPaprika URLs.
  - `src/utilities/helper-methods.ts`: `getCurrencyLogo()`, `getName()` (`'Blackcoin'`), empty `address === ''` handling in `getAddress()`, and `!url` guard in `urlSafetyCheck()`.
  - `src/utilities/search-helper-methods.ts`: `BLK` mainnet (`B`/`b`, `blk1…`), testnet (`tblk1…`, shared `[2mn]`), 64-hex hashes, and block heights.
  - `src/pages/index.tsx`, `src/components/currency-tile.tsx`, `src/components/chain-header.tsx`, `src/components/pill.tsx`, `src/components/icons/sup-currency-logo.tsx`, `src/pages/search.tsx`: optional `network` prop for `BLK`/`tBLK` tiles, local logo helper, `[0]?.rate` guard, CoinPaprika spot + 24h sparkline (skipped on `testnet`).
  - `src/components/block-details.tsx`: fixed **2 upstream Insight bugs** causing *"There are no transactions involving this block."* — (1) resolve `_summary.hash || block` before calling `/block/:blockHash/coins/100/:pg` (endpoint expects hash, not numeric height); (2) always fetch page `1` and reset `pageNumber` (`setPageNumber(2)` after fetch) when `[baseUrl, block]` changes, clearing stale `summary`/`tip`/`transactionList`/`error`/`isLoadingMoreData` and gating initial + `loadMore()` responses with `requestIdRef` (with `nProgress.done()` scoped to the active request plus cleanup).
  - `src/utilities/models.ts`, `src/pages/transaction.tsx`, `src/components/transaction-summary.tsx`, `src/components/transaction-details.tsx`: `coinstake` detection, `POS REWARD` chip/summary instead of negative fees, `Empty (PoS marker)` label for empty `vout[0]`, and `isOpReturn` empty-script guard.
  - **Minor API note observed**: `bitcore-node` returned `"locktime": -1` vs `blackmored` RPC `"locktime": 0` on historical `v1` tx `31fee1df…` (block `5,000`, `196B`, `fee: 10,000`); harmless display difference worth checking if strict parity is wanted.
- **Serving locally (`blackcore-insight-mainnet`, `127.0.0.1:4000:4000`)**: `App.tsx:26` sets `<BrowserRouter basename={'/insight'}>`, so `http://127.0.0.1:4000/` returns `302` → **`http://127.0.0.1:4000/insight/`** (verified HTTP `200` on `/insight/`, `/BLK/mainnet/blocks`, `main.js`, `api :3000`, and `bws :3232`).
- **CoinPaprika price feed**:
  - Spot price: `GET https://api.coinpaprika.com/v1/tickers/blk-blackcoin` (`quotes.USD.price`, `access-control-allow-origin: *`, `max-age=30`, `20,000` req/month).
  - 24h sparkline: `GET https://api.coinpaprika.com/v1/tickers/blk-blackcoin/historical?start=<now-23h>&interval=1h` (returns **23** hourly points; free plan returns HTTP `402` if `start` > 24h ago; matches upstream Insight's hardcoded `'23 Hours'` dropdown in `chain-header.tsx:88`, clamped via `Math.max(0, priceList.length - hours)`).
  - Caveats: Exchange Rate card is hidden on `testnet`, do not display `ath_price` (outlier `$629.69`; low `volume_24h` ~$4.49), `PriceMetadataSpan` guards short arrays (`!lastPrice || prices.length < 2 || !startPrice`) and clamps with `Math.max(0, prices.length - hours)`, and cache behind Nginx/HAProxy for higher traffic.
- **Still open**: test `tBLK` tile when both mainnet & testnet APIs are up together, optionally make `basename`/`homepage` configurable for root `/` hosting on `explorer.blackcoin.dev`, and verify **Protocol V3** fixed `1.5 BLK` blocks once mainnet sync passes `nProtocolV3Time = 1444028400` (`2015-10-05T07:00:00Z`; Protocol V2 `v7` already verified live at `319,000` → `319,001`).

---

## Upstream Touchpoint Summary

| Existing File | Change Size |
| --- | --- |
| `package.json` | 1 line (`workspaces`) |
| `docker-compose.test.local.yml` *(optional)* | 1 line (`volumes`) |
| `packages/crypto-wallet-core/package.json` & 8 `src/` files | 1 line each |
| `packages/crypto-rpc/lib/index.ts` | 1–2 lines |
| `packages/bitcore-node/package.json` | 1 line |
| `packages/bitcore-node/src/modules/index.ts` | 1 line (`BLK: './blackcoin'`) |
| `packages/bitcore-client/src/wallet.ts` | BLK registration + `getHdKeyLib(chain)` (`386725f69`) |
| `packages/bitcore-cli/src/{constants,prompts,utils}.ts` | BLK registry/color/address-type entries |
| `packages/bitcore-wallet-client/src/lib/{api,credentials,key,payproV2,verifier}.ts`, `common/utils.ts` | BLK wiring + generic UTXO/regtest fixes (`b24ff0be2`) |
| `packages/bitcore-wallet-service/src/{config,lib/*,types/chain.d.ts}` | BLK wiring + 3 split generic commits (`a3adf3deb`, `f8a4e941e`, `fc0c07e9f`) |

All other Blackcoin code lives in new, conflict-free directories (`packages/bitcore-lib-blk/`, `crypto-wallet-core/.../blk/`, `crypto-rpc/lib/blk/`, `bitcore-node/src/modules/blackcoin/`, `bitcore-node/src/providers/chain-state/blk/`, and `bitcore-wallet-service/src/lib/chain/blk/`).

### Ongoing Upstream Merge Checklist
1. Merge/rebase upstream Bitcore.
2. Run `git log <old>..<new> -- packages/bitcore-lib` and port any relevant crypto/script/Taproot/P2MR fixes into `packages/bitcore-lib-blk`.
3. Compile workspaces and re-run `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node` unit/regtest checks.

---

## Decided Defaults

1. **Dependency/build environment**: Docker (`node:26.13.1` + `npm@11.20.0`).
2. **Wallets**: send/receive only (no staking). Still keep PoS coinstake handling in `bitcore-node` indexing (isolated inside `src/modules/blackcoin/`: `transaction.ts`, `block.ts`, `VerificationPeer.ts`, plus `BLKStateProvider.getBlockFee()`) because the chain itself contains PoS blocks.
3. **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, fallback `relayfee` if needed) with no custom floor/multiplier.
4. **Scope**: `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, `bitcore-node`, `bitcore-client`, `bitcore-cli`, `bitcore-wallet-client`, and `bitcore-wallet-service` implemented & verified on regtest; `packages/insight` implemented and running locally against mainnet (`mainnet`/`testnet` scope only).
