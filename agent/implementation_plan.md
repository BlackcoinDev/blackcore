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
  - `"version": "11.12.1"` (matches monorepo so workspaces link locally via semver ranges)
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
   - **`lib/block/merkleblock.js`**: track `opts.invalid` in `_traverseMerkleTree()` when flags/hashes are exhausted or child traversal returns `null`; return `false` from `validMerkleTree()` and `hasTransaction()`, and throw `errors.MerkleBlock.InvalidMerkleTree()` from `filterdTxsHash()`.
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
     - Override `'headers'` with `BlackcoinHeadersMessage` (parses count, then per entry 80B header + 4B `nFlags` + `0x00` `vtx` count + `0x00` `vchBlockSig` length = 86B/entry; accepts an empty count-0 response; calls `Message.call(this, options)` and sets `this.command = 'headers'`, storing flags on the header).
     - Register a **per-command subclass via a factory** `makeNoopMessage(command)` for the 7 commands `wtxidrelay`, `sendaddrv2`, `sendcmpct`, `addrv2`, `sendheaders`, `feefilter`, and `sendtxrcncl`. (`builder.js` constructs `new Command(obj, options)` where `options` has no `key`, so a single shared class cannot know its command name.) Each generated class must accept `(arg, options)`, call `Message.call(this, options)` (to set `this.network`), set `this.command = command` (for `peer.js`'s `this.emit(message.command, message)`), define a no-op `setPayload()`, and return `Buffer.alloc(0)` from `getPayload()`. `wtxidrelay`, `sendaddrv2`, `sendcmpct`, `sendheaders`, `feefilter` are sent by default at protocol 70016 (subject to the daemon's normal chainwork/IBD gates); `addrv2` requires us to advertise `sendaddrv2` and `sendtxrcncl` requires daemon `-txreconciliation` (default off), so those two handlers are defensive.
   - Extract a **shared helper** (e.g. `configureBlackcoinP2P(worker)`) that sets `messages`/`pool`/protocol/network/custom commands, and use it from both `BlackcoinP2PWorker` and `BlackcoinVerificationPeer` (otherwise the verification peer keeps vanilla Bitcoin `Messages`/`Pool` and cannot connect to `blackmored`).
   - **Keep `multiThreadSync` on disk-format parsing**: base `BitcoinP2PWorker` initializes it with `deserializeBlock: (rawHex) => new this.bitcoreLib.Block(...)`, so `Block(buf)` must stay disk-format/no-`nFlags`-compatible. To make this explicit, recreate `this.multiThreadSync` with `deserializeBlock: (rawHex) => this.bitcoreLib.Block.fromBuffer(Buffer.from(rawHex, 'hex'))` after `super(...)` (and re-attach its `once('INITIALSYNCDONE', ...)` listener).
3. **`src/modules/blackcoin/block.ts`** (`BlackcoinBlock extends BitcoinBlock`, exporting `BlackcoinBlockStorage = new BlackcoinBlock()`):
   - In `getBlockOp()`: `const op = await super.getBlockOp(params)` and overwrite `op.updateOne.update.$set.reward` when the block is PoS (`block.transactions.length > 1 && block.transactions[1].isCoinstake?.()`). For each coinstake input map `prevTxId → mintTxid` and `outputIndex → mintIndex`, query `CoinStorage` scoped by **`{ chain, network, mintTxid, mintIndex }`** (avoiding cross-chain txid collisions on multi-chain DBs), and sum `value`. Guaranteed persisted during sequential sync: both the single-thread P2P sync loop (`p2p.ts` awaits each `processBlock`) and `UtxoMultiThreadSync.processOrderedBlocks()` commit blocks in height order, and `getBlockOp()` runs before `batchImport()`. If any input coin is missing (e.g., `syncStartHeight`, incomplete DB, or reorg repair), log a warning and fall back to leaving `reward` as the base value instead of producing a wrong/negative/`NaN` reward; add a unit test fixture for missing inputs. The resulting `outputAmount - inputTotal` matches Blackcoin's `getblockstats` `block_info.coinstake` (`src/rpc/blockchain.cpp:903,1007-1012`).
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake` transactions, and return zeros when `feeRates.length === 0` (guarding against `NaN`).
4. **`src/modules/blackcoin/VerificationPeer.ts`** (`extends VerificationPeer`):
   - Run the shared P2P configuration helper after `super(...)` (as above), and declare `constructor({ chain, network, chainConfig, blockModel = BlackcoinBlockStorage })` passing `blockModel` to `super({ chain, network, chainConfig, blockModel })` (base `VerificationPeer` has no constructor; verification scripts/tests only pass `{ chain, network, chainConfig }`), since `VerificationPeer` extends `BitcoinP2PWorker` and inherits vanilla Bitcoin `Messages`/`Pool`.
   - **Preferred minimal upstream guards** (2 backward-compatible lines in `src/modules/bitcoin/VerificationPeer.ts`, avoiding a ~200-line copy of `validateDataForBlock`):
     - `resync()` line 122: `await this.blockModel.processBlock(...)` instead of `BitcoinBlockStorage.processBlock(...)`, so `BlackcoinBlock` is used; the other `BitcoinBlockStorage` references at lines 94, 123, 129, 155, 184-185 are collection reads/updates and are fine.
     - `validateDataForBlock()` line 271: change `if (tx.fee < 0)` to `if (tx.fee < 0 && !tx.coinstake)` so coinstake mints don't emit `NEG_FEE` (harmless for other chains absent `coinstake`).
     - *Fallback if upstream `VerificationPeer.ts` must remain untouched:* override both `resync()` and `validateDataForBlock()` in `BlackcoinVerificationPeer` using `BlackcoinBlockStorage` — not recommended due to duplicated-method drift.
5. **`src/providers/chain-state/blk/blk.ts`** (`BLKStateProvider extends InternalStateProvider`):
   - Override `getFee()`: call `this.getRPC(chain, network).asyncCall('getmempoolinfo', [])` (`mempoolminfee` / `minrelaytxfee`) or `asyncCall('getnetworkinfo', [])` (`relayfee`), cached with `CacheStorage.getGlobalAndRefresh(cacheKey, refresh, 5 * CacheStorage.Times.Minute, Event.lastBlockTime(chain, network))` mirroring `internal.ts:510-521`, returning `{ feerate, blocks: target }` with **`feerate` in BLK/kvB** (matches `estimatesmartfee` / the `/fee/:target` API contract; leave `defaultFeeMode` unset in `blackcore.*.config.json`). The sat/byte conversion belongs only in `BlkRpc.estimateFee()`.
   - Override `getBlockFee()`: skip both `coinbase` and `coinstake`, guard `feeRates.length === 0`.
   - Override `isValid()`: `isValidAddress`/`extractAddress` are private in `internal.ts:683-696`, so reproduce the short public dispatch (64-hex block/tx, address check, numeric block index), strip any `blackcoin:` scheme (case-insensitive) and `?query` only for the address check, then call `Validation.validateAddress()`.

### Minimal Upstream Edits
- `package.json`: add `@bitpay-labs/bitcore-lib-blk`.
- `src/modules/index.ts`: add `BLK: './blackcoin',` (or leave untouched initially and load via `"module": "./blackcoin"` in `blackcore.*.config.json`).
- **Wallets**: send/receive only (no staking support needed in wallets).
- **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, no custom floor/multiplier).
- **Optional apps**: `packages/insight`, `bitcore-wallet-service`, `bitcore-wallet-client`, and `bitcore-cli` are **deferred** for now.
- `src/modules/bitcoin/VerificationPeer.ts` (2 small backward-compatible lines, preferred over duplicating methods in the Blackcoin subclass):
  - `resync()` line 122: `this.blockModel.processBlock(...)` instead of `BitcoinBlockStorage.processBlock(...)`.
  - `validateDataForBlock()` line 271: `if (tx.fee < 0 && !tx.coinstake)` instead of `if (tx.fee < 0)`.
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
  - Persist `coinstake: typeof tx.isCoinstake === 'function' ? tx.isCoinstake() : false` (including copying it in the `streamTxOps` parent-chain branch; add `coinstake?: boolean` to `TxOp.updateOne.update.$set` and `IBtcTransaction` in `src/models/transaction.ts` for `strict: true` TS compilation) so `getBlockFee()` and `BlackcoinVerificationPeer` can cleanly identify PoS coinstakes from MongoDB.
  - *Optional follow-up:* persist `coinstake` on `Coin` docs as well if coin-level API/maturity handling is ever required (wallets are send/receive only for now, so not needed for the initial scope).
- `src/types/namespaces/Bitcoin/Transaction.ts` (1 line): add optional `isCoinstake?: () => boolean;` (or use a type guard in `modules/blackcoin/` so `strict: true` compiles).
- *(Do **not** edit `packages/bitcore-p2p`, `src/routes/api/fee.ts`, `src/providers/chain-state/internal/`, `src/services/socket.ts`, or `src/services/event.ts`.)*

### Phase 4 Status (Completed & Verified — Isolated in `modules/blackcoin/`)
- Kept upstream `src/modules/bitcoin/VerificationPeer.ts`, `src/models/transaction.ts`, and `src/types/namespaces/Bitcoin/Transaction.ts` **completely untouched** (matching `BCH`/`DOGE`/`LTC` — only `package.json`, `package-lock.json`, and 1-line `src/modules/index.ts` are touched outside Blackcoin folders).
- Implemented isolated Blackcoin files:
  - `packages/bitcore-node/src/modules/blackcoin/index.ts` (registers `Libs`, `P2P`, `ChainStateProvider`, `Verification`).
  - `packages/bitcore-node/src/modules/blackcoin/transaction.ts` (`BlackcoinTransactionModel`, `BlackcoinTransactionStorage`, `isCoinstakeTx`, `IBlkTransaction`; wraps `super.streamMintOps()` to convert non-P2PK `'false'` → `''` and wraps `super.streamTxOps()` to persist `coinstake`).
  - `packages/bitcore-node/src/modules/blackcoin/block.ts` (`BlackcoinBlock`, `BlackcoinBlockStorage`, shared `getBlackcoinBlockFee`; overrides `processBlock()` to use `BlackcoinTransactionStorage.batchImport()` and `getBlockOp()` for PoS `reward`).
  - `packages/bitcore-node/src/modules/blackcoin/p2p.ts` (`BLACKCOIN_PROTOCOL_VERSION = 70016`, `BLACKCOIN_NOOP_COMMANDS`, `makeNoopMessage`, `createBlackcoinHeadersMessage`, `configureBlackcoinP2P`, `BlackcoinP2PWorker` with disk-format `multiThreadSync` and `processTransaction()` using `BlackcoinTransactionStorage`).
  - `packages/bitcore-node/src/modules/blackcoin/VerificationPeer.ts` (`BlackcoinVerificationPeer` sharing `configureBlackcoinP2P`, defaulting `blockModel = BlackcoinBlockStorage`, overriding `resync()`, and filtering coinstake `NEG_FEE` in `validateDataForBlock()` without duplicating upstream checks).
  - `packages/bitcore-node/src/providers/chain-state/blk/blk.ts` (`BLKStateProvider` defaulting `chain = 'BLK'`, overriding `getFee()`, `getBlockFee()`, `isValid()`).
  - `packages/bitcore-node/test/unit/modules/blackcoin/blackcoin.test.ts` (15 unit tests using real `mainnet_pos_2tx` fixture).
- Compiled cleanly in Docker (`node:26.13.1-trixie`, TypeScript `5.9.3`, `strict: true`).
- Unit tests in Docker: `blackcoin.test.js` (**15/15 passing**) and full `build/test/unit/**/*.test.js` (**469 passing, 0 failing, 1 pending**).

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
| `packages/bitcore-node/src/modules/bitcoin/VerificationPeer.ts` | 2 lines (`this.blockModel.processBlock` in `resync()`; `!tx.coinstake` guard in `validateDataForBlock()`) |
| `packages/bitcore-node/src/models/transaction.ts` | ~5 lines (P2PK-safe `addressObj` guard + `coinstake` field & `TxOp`/`IBtcTransaction` type) |
| `packages/bitcore-node/src/types/namespaces/Bitcoin/Transaction.ts` | 1 line (optional `isCoinstake?: () => boolean`) |

All other code lives in new, conflict-free directories.

### Ongoing Upstream Merge Checklist
1. Merge/rebase upstream Bitcore.
2. Run `git log <old>..<new> -- packages/bitcore-lib` and port any relevant crypto/script/Taproot/P2MR fixes into `packages/bitcore-lib-blk`.
3. Compile workspaces and re-run `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node` unit/regtest checks.

---

## Decided Defaults

1. **Dependency/build environment**: Docker (`node:26.13.1` + `npm@11.20.0`).
2. **Wallets**: send/receive only (no staking). Still keep PoS coinstake handling in `bitcore-node` indexing (`BlackcoinBlock`, `BLKStateProvider.getBlockFee()`, `BlackcoinVerificationPeer`, and the small `transaction.ts`/type guard/`coinstake` edits) because the chain itself contains PoS blocks.
3. **Fee estimation**: return raw `mempoolminfee` (`getmempoolinfo`, fallback `relayfee` if needed) with no custom floor/multiplier.
4. **Scope**: focus on `bitcore-lib-blk`, `crypto-wallet-core`, `crypto-rpc`, and `bitcore-node`; defer `packages/insight`, BWS, BWC, and CLI.
