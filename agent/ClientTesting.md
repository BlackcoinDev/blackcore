# Blackcoin Client & Testnet Testing Guide

Practical reference for testing all Blackcoin (`BLK`) client tools, SDKs, REST endpoints, and services against the live Docker **testnet** stack while `blackcore-node-testnet` syncs.

> [!NOTE]
> All commands below are verified against `blackcore` branch `v11` (`HEAD = 1b3ab783f`) and `blackmored` testnet node `192.168.0.207` (`25714` P2P / `25715` RPC, `/Blackcoin More:28.4.2/`, protocol `70016`, `-txindex=1`, no wallet loaded on the daemon).

---

## 1. Running Testnet Stack

| Container | Ports | Role / Status |
|---|---|---|
| `blackcore-mongo` | `127.0.0.1:27017` | Persistent MongoDB (`mongo:4.4`) holding `blackcore_testnet` and `bws_testnet` |
| `blackcore-node-testnet` | `3000` | `bitcore-node` indexer, REST API, Socket.IO (`Chain: BLK \| Network: testnet`, 4 sync threads, `~1,080 blocks/min`) |
| `blackcore-bws-testnet` | `3232` | `bws.js` API + `messagebroker.js` (`127.0.0.1:3380`) + `bcmonitor.js` (scoped to **`blk.testnet` only**) |
| `blackcore-clients-testnet` | — | Persistent interactive toolbox container (`sleep infinity`) with `bitcore-cli`, `bitcore-wallet-client`, and `bitcore-client` |

### Docker network naming note
The Docker bridge network is still named `blackcore-regtest` (reused from Phase 5 regtest). **Everything running on it is configured for `BLK testnet`**, not regtest:
- Peer/RPC: `192.168.0.207:25714` / `25715`
- MongoDB DBs: `blackcore_testnet` and `bws_testnet`
- `bitcore-node`: `Chain: BLK | Network: testnet`
- BWS: `allowRegtest` is **unset** (`Regtest is not allowed`)
- `blackcore-clients-testnet`: `BITCORE_CLI_CHAIN=blk`, `BITCORE_CLI_NETWORK=testnet`

### Pre-configured env vars inside `blackcore-clients-testnet`
- `BITCORE_CLI_HOST=http://blackcore-bws-testnet:3232/bws/api`
- `BITCORE_CLI_CHAIN=blk`
- `BITCORE_CLI_NETWORK=testnet`
- `BITCORE_CLI_DIR=/root/.wallets`
- `BWS_URL=http://blackcore-bws-testnet:3232/bws/api`
- `BITCORE_NODE_URL=http://blackcore-node-testnet:3000/api`
- `bitcore-cli` symlinked to `/usr/local/bin/bitcore-cli` (`11.12.1`)

### Enter the persistent container
```sh
docker exec -it blackcore-clients-testnet bash
```
Expected prompt: `root@<container-id>:/app#`

> [!TIP]
> Wallets saved in `/root/.wallets` live only inside `blackcore-clients-testnet`. Mount a host directory or Docker volume to `/root/.wallets` if you want them to survive removing that container.

---

## 2. Important Quirks, Gotchas & Features

### `bitcore-cli`
1. **Mnemonic is NOT displayed in minimal Docker images (`Utils.showMnemonic()`, `packages/bitcore-cli/src/utils.ts:235-272`)**
   - Uses `external-editor`'s `edit()`, which launches `$VISUAL` / `$EDITOR` (falling back to `vi`/`vim`).
   - `node:26.13.1-trixie` has neither env var set nor `vi`/`vim`/`nano` installed, so wallet creation/join succeeds and saves the encrypted mnemonic in `/root/.wallets/<name>.json`, **without displaying the phrase**.
   - **Workaround for new wallets:** prefix with `EDITOR=cat`:
     ```sh
     EDITOR=cat bitcore-cli <walletName>
     ```
   - `bitcore-cli <walletName> export` writes an encrypted JSON backup file; it does **not** display the plaintext mnemonic.
2. **Command syntax is `bitcore-cli <walletName> [command]`, NOT `bitcore-cli create`.**
   - Running `bitcore-cli mytestnet` when `mytestnet` does not exist opens the interactive Create/Join prompt.
3. **Interactive Mocha tests stall without a TTY**
   - `packages/bitcore-cli/test/prompts.test.ts` uses `@clack/prompts` and hangs in non-TTY Docker runs. Run `build/test/utils.test.js` directly for non-interactive verification.
4. **Blackcoin features wired**
   - `ADDRESS_TYPE.BLK`: single-sig (`P2WPKH`, `P2PKH`, `P2TR`), multisig (`P2WSH`, `P2SH`), TSS (`P2WPKH`, `P2PKH`).
   - `getFeeUnit('blk')` → `'sat/kB'`, `amountFromSats`/`amountToSats`, `CHAIN_COLOR.blk`, and `bech32Libs.blk` (`blk`/`tblk`/`blrt` prompt hints).

### `bitcore-wallet-client` (BWC)
1. **Native SegWit requires `useNativeSegwit: true` + `segwitVersion`**
   - Passing only `addressType: 'P2WPKH'` silently falls back to legacy **`P2PKH`** (`m/44'/1'/0'`, `m...`/`n...` address).
   - Always pass:
     - `P2WPKH` / `P2WSH`: `useNativeSegwit: true, segwitVersion: 0`
     - `P2TR`: `useNativeSegwit: true, segwitVersion: 1`
2. **`key.createCredentials()` requires `n` explicitly**
   - Omitting `n` throws `Error: Invalid n` (pass `n: 1` for single-sig).
3. **BWC is a library, not a daemon**
   - It has no listening port or background mode; it connects to `BWS_URL` when invoked by a script, app, or `bitcore-cli`.

### `bitcore-client`
1. **Exact `Wallet.create()` parameters**
   - `addressType` must be **lowercase**: `pubkeyhash | p2pkh | scripthash | p2sh | witnesspubkeyhash | p2wpkh | taproot | p2tr`.
   - `password` is required (otherwise `SHA512` throws `ERR_INVALID_ARG_TYPE`).
   - `Storage` requires `storageType: 'TextFile' | 'Level' | 'Mongo'` and `errorIfExists: false`; for `TextFile`, ensure the parent directory already exists (`fs.mkdirSync(..., { recursive: true })`).
2. **`nextAddressPair()` requires unlocked keys**
   - Calling `nextAddressPair()` directly after `Wallet.create()` throws `TypeError: Cannot read properties of undefined (reading 'masterKey')`. Use `wallet.deriveAddress(0, false)` or unlock the wallet first.
3. **Direct connection to `bitcore-node`**
   - Talks straight to `http://blackcore-node-testnet:3000/api` (no BWS needed). Works while syncing because `allowCreationBeforeCompleteSync: true` is set in `blackcore.testnet.config.json`.

### `bitcore-wallet-service` (BWS)
1. **Rate limits**
   - Wallet creation: `15.00 req/h` per IP.
   - Fee estimation: `60.00 req/h` per IP.
2. **Environment variable for config**
   - BWS reads `BWS_CONFIG_PATH` (not `BWS_CONFIG_LOCATION`).
3. **`bcmonitor.js` scoping & config merge**
   - `src/config.ts` uses `_.merge(defaultConfig, bwsConfig)`. Running raw `bcmonitor.js` tries to open WebSockets to BitPay's public APIs for BTC/BCH/ETH/XRP/etc.
   - Our `start-bws-testnet.sh` launcher scopes `bcmonitor` to **`blk.testnet` only**.
4. **Expected benign log messages**
   - `Error connecting to V8 (blk/testnet)` during startup or `blackcore-node-testnet` restart: normal Socket.IO retry until `blackcore-node` Socket Service is up (followed by `Connected to block V8` and `Connected to wallets V8`).
   - `warn :: Moralis missing credentials`: EVM-only integration, unrelated to BLK.
   - `error :: ... _tryImportSignature / _tryImportPublicKey / _tryVerifyMessage` in `test/utils.test.ts`: **intentional negative-path unit tests** (every one passes with `✔`).
5. **Why optional BWS workers are not running by default**
   - `emailservice.js`: rejects `mailer: "dummy"` (`Unknown emailOpts.mailer: dummy`); accepts only `nodemailer`, `sendgrid`, or `mailersend` (could run locally with `nodemailer` + `jsonTransport: true`).
   - `pushnotificationsservice.js`: refuses to start without `authorizationKey` or `authorizationKeyBraze`.
   - `fiatrateservice.js`: polls external BitPay fiat-rate APIs for `BITPAY_SUPPORTED_COINS` (BLK is not listed there).
6. **Per-script dust thresholds (`BlkChain`)**
   - `P2WPKH`: `9,800` sat
   - `P2WSH` / `P2TR`: `11,000` sat
   - `P2SH`: `18,000` sat
   - `P2PKH`: `18,200` sat
   - `OP_RETURN`: `0` sat
   - Default BLK fee rate: `100,000 sat/kvB` (`100 sat/vB`), enforced by Blackcoin More as a **consensus** check (`bad-txns-fee-not-enough`).
   - `P2SH` multisig sizing accounts for `OP_PUSHDATA1` (`> 75B`), `OP_PUSHDATA2` (`> 255B`, i.e. `8+` keys), and 3-byte `scriptSig` varint (`> 252B`), tested up to `15-of-15`.

### `bitcore-node` & Docker Lifecycle
1. **Stale `syncingNode:BLK:testnet` lock after recreating container**
   - Recreating `blackcore-node-testnet` assigns a new container hostname. The preserved MongoDB `state` document still holds the dead container's hostname (`syncingNode:BLK:testnet`), so the new container logs `<old-id>:... is the syncing node for BLK testnet` and waits.
   - **Fix:** clear the lock and restart `blackcore-node-testnet`:
     ```sh
     docker exec blackcore-mongo mongo --quiet blackcore_testnet --eval 'db.state.updateOne({}, {$unset: {"syncingNode:BLK:testnet": ""}})'
     docker restart blackcore-node-testnet
     ```
   - Expected log after restart: `This worker is now the syncing node for BLK testnet` → `MT Syncing...` resuming from the last persisted height.
2. **Preserve MongoDB volumes when stopping/recreating**
   - Never run `docker rm -v` or `docker volume rm`.
   - Persistent volumes:
     - `263f88ce3f62dc0e2d7992f1a59fe69e121ae0f7cd43c4f46bf1b0c86ac59fe2` → `/data/db`
     - `20b32a515ca0fc56d0b59edf811f8955b60f71f02183a190f2b6a44bb884fa19` → `/data/configdb`
3. **Distinct Blackcoin `testnet` vs `regtest` encodings**
   - Testnet: `tpub`/`tprv`, Bech32 `tblk1...`
   - Regtest: `xpub`/`xprv` (same version bytes as mainnet), Bech32 `blrt1...`
   - Mainnet: `xpub`/`xprv`, Bech32 `blk1...`
   - Base58 `testnet`/`regtest` share version bytes (`111`/`196`), so `Utils.getAddressCoin(addr, chain?, network?)` accepts explicit context.
4. **Always pass `--exit` and `--rm` to Docker Mocha runs**
   - Without `--exit`, BWC/BWS test containers stay alive (`Up ...`) after finishing due to open handles. Without `--rm`, exited containers pile up.
5. **Node 26 deprecation notice**
   - `DEP0169` (`url.parse()`) warnings come from dependencies on Node `26.13.1` and do not indicate failures.

---

## 3. `bitcore-cli` Tests (Run Inside `blackcore-clients-testnet`)

### Check CLI version and help
```sh
bitcore-cli --version
bitcore-cli --help
bitcore-cli mytestnet --help
```
**Expected outcome:**
- `--version` prints `11.12.1`
- `--help` prints global usage (`bitcore-cli <walletName> [command] [options] | list [options]`) and `default: "/root/.wallets"`
- `mytestnet --help` shows host `default: "http://blackcore-bws-testnet:3232/bws/api"` and all wallet subcommands (`status`, `address`, `addresses`, `balance`, `history`, `txproposals`, `transaction`, `scan`, `utxos`, `derive`, `export`, `preferences`, `sign`, `register`, `clearcache`, `flags`)

### Create a new BLK testnet P2WPKH wallet (showing mnemonic)
```sh
EDITOR=cat bitcore-cli mytestnet2
```
Interactive choices:
1. `Create Wallet`
2. Chain: `blk` *(pre-filled)*
3. Network: `testnet` *(pre-filled)*
4. Multi-party wallet: `No`
5. Address type: `P2WPKH` (or `P2PKH` / `P2TR`)
6. Password + confirm
7. `Yes, show it to me`

**Expected outcome:**
- `◆  BLK testnet wallet created`
- Mnemonic block prints to terminal (because of `EDITOR=cat`)
- `└  ✔ Wallet mytestnet2 created successfully!`
- Wallet saved to `/root/.wallets/mytestnet2.json`

### Recover the plaintext mnemonic from an already-created wallet
*(Run directly in your own terminal — do not paste your password or mnemonic into logs/chat.)*
```sh
read -s -p "Password: " PASS; echo
PASS="$PASS" node -e '
const fs = require("fs");
const { Key } = require("./packages/bitcore-wallet-client/ts_build/src").default;
const w = JSON.parse(fs.readFileSync("/root/.wallets/mytestnet.json", "utf8"));
const k = new Key({ seedType: "object", seedData: w.key });
console.log(k.get(process.env.PASS).mnemonic);
'
unset PASS
```
**Expected outcome:** prints the 12-word mnemonic phrase and clears `PASS` from the shell environment.

### Everyday wallet subcommands
```sh
bitcore-cli list
bitcore-cli mytestnet status
bitcore-cli mytestnet address
bitcore-cli mytestnet addresses
bitcore-cli mytestnet balance
bitcore-cli mytestnet history
bitcore-cli mytestnet utxos
bitcore-cli mytestnet scan
bitcore-cli mytestnet derive
bitcore-cli mytestnet sign
bitcore-cli mytestnet txproposals
bitcore-cli mytestnet transaction
bitcore-cli mytestnet export
bitcore-cli mytestnet register
bitcore-cli mytestnet clearcache
```
**Expected outcomes:**
- `list`: shows `mytestnet` (and any other wallets in `/root/.wallets`)
- `address`: generates a `tblk1q...` address for `P2WPKH`, `tblk1p...` for `P2TR`, `2...` for `P2SH`/`P2WSH`, or `m...`/`n...` for `P2PKH`
- `balance`: returns `0` until funded on testnet
- `utxos` / `history`: empty arrays until funded
- `export`: writes an encrypted JSON backup file (`~/mytestnet-export.json` by default)

---

## 4. `bitcore-node` REST API Tests (`curl` Inside `blackcore-clients-testnet`)

### Check syncing tip
```sh
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/block/tip
```
**Expected outcome:** HTTP `200`, JSON with `"chain":"BLK"`, `"network":"testnet"`, `"processed":true`, `"height": >= 23503`, `"version":536870912` (modern BIP-9 blocks), `"reward":150000000`, `"feeData":{...}`.

### Check genesis and early v7 block
```sh
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/block/0
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/block/1
```
**Expected outcome (verified live):**
- Block `0`: `"version":1` (scrypt PoW genesis `00007245…`), `"size":186`, `"reward":0`, `"transactionCount":1`
- Block `1`: `"version":7` (double-SHA256 PoW `916cc47f…`), `"size":174`, `"reward":1000000000000` (10,000 tBLK), `"transactionCount":1`

### Check fee estimate
```sh
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/fee/2
```
**Expected outcome (verified live):** HTTP `200`, `{"feerate":0.001,"blocks":2}`.
- `feerate` is in BLK/kB (`0.001` BLK/kB = `100,000 sat/kB` = `100 sat/B`, Blackcoin's consensus minimum floor).
- `blocks` simply echoes back the confirmation target requested in the URL (`/fee/<blocks>` = target confirming within `<blocks>` blocks). Because Blackcoin uses the consensus minimum floor (`getmempoolinfo`/`getnetworkinfo`), `feerate` stays `0.001` regardless of the target (e.g., `/fee/6` returns `{"feerate":0.001,"blocks":6}`).

### Check address validation across networks
```sh
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/valid/blackcoin:tblk1qa0xnpwjkastzc3jxg6zn8ew5t4swzz5swk8lkr
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/valid/blackcoin:blrt1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/valid/blackcoin:blk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6
```
**Expected outcome (verified live):**
- `tblk1...` → `{"isValid":true,"type":"addr"}`
- `blrt1...` (regtest) → `{"isValid":false,"type":"invalid"}`
- `blk1...` (mainnet) → `{"isValid":false,"type":"invalid"}`
- Modified/extended address (`...k8lkrtzc3jxg6zn8ew5` or `...k8lkrXYZ`) → `{"isValid":false,"type":"invalid"}`

### Check address balance, txs, and tx lookup
```sh
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/address/<addr>/balance
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/address/<addr>/txs
curl -s http://blackcore-node-testnet:3000/api/BLK/testnet/tx/<txid>
```
**Expected outcome:** HTTP `200` with balance `{confirmed, unconfirmed, balance}` and tx/output arrays.

---

## 5. `bitcore-wallet-client` (BWC) Live Testnet Test

Run inside `blackcore-clients-testnet` (`/app`):
```sh
node -e '
const BWC = require("./packages/bitcore-wallet-client/ts_build/src").default;
const bwc = new BWC({ baseUrl: process.env.BWS_URL, verbose: false });
const key = new BWC.Key({ seedType: "new" });
bwc.fromObj(key.createCredentials(null, {
  coin: "blk",
  network: "testnet",
  account: 0,
  n: 1,
  useNativeSegwit: true,
  segwitVersion: 0,
  addressType: "P2WPKH"
}).toObj());
bwc.createWallet("live-wpkh-" + Date.now(), "tester", 1, 1, {
  coin: "blk",
  network: "testnet",
  useNativeSegwit: true,
  segwitVersion: 0
}, (err) => {
  if (err) throw err;
  bwc.createAddress({}, (err, addr) => {
    if (err) throw err;
    bwc.getBalance({}, (err, bal) => {
      if (err) throw err;
      console.log({ network: bwc.credentials.network, type: addr.type, address: addr.address, balance: bal.totalAmount });
    });
  });
});
'
```
**Verified live outcome:**
```js
{
  network: 'testnet',
  type: 'P2WPKH',
  address: 'tblk1qa0xnpwjkastzc3jxg6zn8ew5t4swzz5swk8lkr',
  balance: 0
}
```
- For Taproot (`P2TR`), set `segwitVersion: 1` and `addressType: "P2TR"` → expects `tblk1p...`.
- Without `useNativeSegwit: true`, BWC silently creates a `P2PKH` wallet (`m...`/`n...`).

---

## 6. `bitcore-client` Live Testnet Test (No BWS)

Run inside `blackcore-clients-testnet` (`/app`):
```sh
node -e '
const fs = require("fs");
const { Wallet, Storage } = require("./packages/bitcore-client/ts_build/src");
fs.mkdirSync("/tmp/bc-live-smoke", { recursive: true });
const store = new Storage({
  path: "/tmp/bc-live-smoke",
  createIfMissing: true,
  errorIfExists: false,
  storageType: "TextFile"
});
Wallet.create({
  name: "live-bc-testnet-" + Date.now(),
  chain: "BLK",
  network: "testnet",
  phrase: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
  password: "testpassword",
  storage: store,
  baseUrl: process.env.BITCORE_NODE_URL,
  addressType: "p2wpkh"
}).then(async (w) => {
  console.log({
    chain: w.chain,
    network: w.network,
    address: w.deriveAddress(0, false),
    balance: await w.getBalance()
  });
  process.exit(0);
}).catch(err => { console.error(err); process.exit(1); });
'
```
**Verified live outcome:**
```js
{
  chain: 'BLK',
  network: 'testnet',
  address: 'tblk1q8gk5z3dy7zv9ywe7synlrk58elz4hrne4ldzqa',
  balance: { confirmed: 0, unconfirmed: 0, balance: 0 }
}
```
- `blackcore-node-testnet` logs `GET /api/BLK/testnet/wallet/.../balance` → HTTP `200` (`8 ms`).
- Try `addressType`: `'p2pkh'` (`mkpZh...`), `'p2sh'` (`2Mx2s...`), `'p2wpkh'` (`tblk1q...`), `'p2tr'` (`tblk1p...`).

---

## 7. `bitcore-lib-blk` Quick Checks

```sh
node -e '
const blk = require("./packages/bitcore-lib-blk");
console.log({
  livenet: blk.Networks.livenet.bech32prefix,
  testnet: blk.Networks.testnet.bech32prefix,
  regtest: blk.Networks.regtest.bech32prefix,
  testnetXpub: blk.Networks.testnet.xpubkey.toString(16),
  regtestXpub: blk.Networks.regtest.xpubkey.toString(16)
});
'
```
**Expected outcome:** `livenet: 'blk'`, `testnet: 'tblk'`, `regtest: 'blrt'`, `testnetXpub: '43587cf'`, `regtestXpub: '488b21e'`.

---

## 8. Container & Sync Monitoring Commands (Run on Host)

```sh
# Container overview (should show mongo, node, bws, clients)
docker ps -a --format "table {{.Names}}\t{{.Image}}\t{{.Status}}"

# Sync progress
docker logs --tail 5 blackcore-node-testnet

# BWS + messagebroker + bcmonitor logs
docker logs --tail 25 blackcore-bws-testnet

# Stop cleanly (preserves MongoDB volumes)
docker stop blackcore-clients-testnet blackcore-bws-testnet blackcore-node-testnet blackcore-mongo

# Check MongoDB persistent volumes
docker inspect blackcore-mongo --format '{{range .Mounts}}{{.Name}} -> {{.Destination}}{{"\n"}}{{end}}'
```

---

## 9. Verified Fresh Unit Tests (`HEAD = 1b3ab783f`)

Run in clean ephemeral `--rm` Docker containers with `--exit`:

| Package | Command / Files | Verified Result |
|---|---|---|
| `bitcore-lib-blk` | `mocha --exit packages/bitcore-lib-blk/test/{blackcoin,address_witness,block/blockheader}.js` | **55 passing** (209ms) |
| `crypto-wallet-core` | `mocha --exit packages/crypto-wallet-core/ts_build/test/blk.test.js` | **8 passing** (308ms) |
| `crypto-rpc` | `mocha --exit packages/crypto-rpc/ts_build/test/blk.test.js` | **8 passing** (6ms) |
| `bitcore-node` | `BITCORE_CONFIG_PATH=/app/blackcore.regtest.config.json mocha --exit packages/bitcore-node/build/test/unit/modules/blackcoin/blackcoin.test.js` | **16 passing** (39ms) |
| `bitcore-client` | `mocha --exit packages/bitcore-client/ts_build/test/unit/wallet.blk.test.js` | **4 passing** (493ms) |
| `bitcore-wallet-client` | `mocha --exit packages/bitcore-wallet-client/ts_build/test/blk.test.js` | **7 passing** (215ms) |
| `bitcore-wallet-service` | `mocha --exit packages/bitcore-wallet-service/ts_build/test/{chain/blk,model/address}.test.js` | **25 passing** (237ms) |
| `bitcore-cli` | `(cd packages/bitcore-cli && mocha --exit build/test/utils.test.js)` | **114 passing** (66ms) |

*(Expected negative-path logs: `Missing coinstake input coin` in `bitcore-node`, `Failed to register wallet with bitcore-node` in `bitcore-client`, and Node 26 `DEP0169` warnings.)*

---

## 10. Phase 6 Summary, Clean Rebuild & Remaining Items

### Completed in Phase 6 (`testnet`)
- **Live sync**: `0..69,207` (`~1,025–1,085 blocks/min`, `threads: 4`) against `192.168.0.207:25714/25715` (`/Blackcoin More:28.4.2/`, protocol `70016`, `-txindex=1`, tip `3,085,212`); `BlackcoinVerificationPeer` **`402/402`** (`0..200`, `2000..2200`).
- **Interactive client checks verified**:
  - `bitcore-cli mytestnet status` → `BLK Testnet`, `1-of-1 [BIP44 P2WPKH]`, `Status: complete`, `0 BLK`, `No pending tx proposals`.
  - Mnemonic recovery confirmed using `new Key({ seedType: "object", seedData: w.key })`.
  - `/block/0`, `/block/1`, `/fee/2` (`{"feerate":0.001,"blocks":2}`), `/valid/blackcoin:` (`tblk1...` valid, `blrt1...`/`blk1...`/extended suffixes invalid).
  - BWC (`tblk1qz8c4xqq3wjtdrkymv593wcz2vf0lrcpzj7csys`, `P2WPKH`), `bitcore-client` (`tblk1q8gk5z3dy7zv9ywe7synlrk58elz4hrne4ldzqa`, `/balance` `200 OK`), `bitcore-lib-blk` prefixes (`blk`/`tblk`/`blrt`) and `xpubkey` bytes (`0x043587cf` vs `0x0488b21e`).
- **Destructive clean rebuild**: removed all 8 `packages/*/build` & `packages/*/ts_build` dirs and ran fresh `npm ci --no-audit --no-fund` (`3,273` packages, exit `0`, **`9/9` compiled workspaces OK**, incl. `bitcore-contracts` `solc 0.8.34`).
  *(Note: `bitcore-client`'s `compile` uses `tsconfig.prod.json`, so `ts_build/test` is emitted only by `npm run build` / `npm test`.)*
- **Teardown**: stopped and removed `blackcore-clients-testnet`, `blackcore-bws-testnet`, and `blackcore-node-testnet`, and dropped all `10` non-system MongoDB databases from `blackcore-mongo` (`admin`, `config`, `local` remain).

### Not Yet Verified on Live Testnet
- **Live `tBLK` spends** (node `192.168.0.207` has no wallet loaded; needs testnet faucet funds sent to a wallet address).
- **Modern tip block spot-check** beyond `69,207` up to `3,085,212` (SegWit/Taproot blocks in a dedicated test environment).
- **`packages/insight`** explorer UI (deferred until after Phase 6; `BLK` + `tBLK` only).
- **Optional BWS workers**: `emailservice.js`, `pushnotificationsservice.js`, `fiatrateservice.js`.

---

## 11. Phase 7 (`mainnet`) Setup & Test 1 Results

### Running Mainnet Stack (`blackcore-mainnet` network)
- Upstream node: `192.168.0.207:15714/15715` (`/Blackcoin More:28.4.2/`, protocol `70016`, `chain: "main"`, `txindex` + `coinstatsindex` synced at `6,160,649`+, `listwallets: []`).
- Containers: `blackcore-mongo` (`blackcore_mainnet` + `bws_mainnet`), `blackcore-node-mainnet` (`:3000`, `threads: 4`), `blackcore-bws-mainnet` (`:3232`, `messagebroker.js` + `blk.livenet`-scoped `bcmonitor.js` + `bws.js`), `blackcore-clients-mainnet` (`EDITOR=cat`, `BITCORE_CLI_CHAIN=blk`, `BITCORE_CLI_NETWORK=mainnet`, `bitcore-cli` `11.12.1`).
- Note: mainnet `coinbase`/`coinstake` maturity is **`500` blocks**.

### Verified Mainnet Smoke Checks
- `GET /api/BLK/mainnet/block/0` → `000001faef25dec4…` (`version: 1`, `size: 186`, `reward: 0`)
- `GET /api/BLK/mainnet/fee/2` → `{"feerate":0.001,"blocks":2}`
- `GET /api/BLK/mainnet/valid/blackcoin:blk1q…` → `{"isValid":true,"type":"addr"}`; `tblk1q…` and `blrt1q…` → `{"isValid":false,"type":"invalid"}`
- `BWC` (`livenet`, `useNativeSegwit: true, segwitVersion: 0`) → `blk1qza4ma5llee58f4evgvts3xmlw667v2seqq48yn` (`balance: 0`)
- `bitcore-client` (`mainnet`, `p2wpkh`) → `blk1qvp2qgqup883v477dfkwyyh273sknvj7rwgs0f8` (`balance: 0`)

### Test 1 — `BlkRpc` + `bitcore-lib-blk` Cross-Era Spot-Checks (All 12 Passed)
- `estimateFee()` → `100` (`sat/vB`), missing tx (`0000…`) → `null`.
- All heights below matched `headerHashMatch: true`, `parsedSize === size`, and `powOk: true` for all PoW blocks:

| Height | Era / Type | Block Ver | Tx Ver | Size (RPC / Parsed) | `vchBlockSig` | Notes |
|---|---|---|---|---|---|---|
| `0` | 2014 scrypt genesis (PoW) | `1` | `1` (`nTime: 1393221600`) | `186` / `186` | `0B` | `000001faef…` |
| `1` | Early scrypt PoW | `6` | `1` (`nTime: 1393221625`) | `174` / `174` | `0B` | `00000c0dfe…` |
| `10,000` | Last PoW block (scrypt) | `6` | `1` (`nTime: 1393699126`) | `212` / `212` | `0B` | `000000000082…` |
| `10,001` | First pure-PoS block (scrypt, 8 txs) | `6` | `1` | `4,408` / `4,408` | `70B` | `tx1 vout[0]: ""`, `tx2` v1 spend (`558B`) |
| `10,002` | Early PoS (scrypt, 3 txs) | `6` | `1` | `1,004` / `1,004` | `71B` | `tx1 vout[0]: ""`, `tx2` v1 spend (`524B`) |
| `1,000,000` | `v7` double-SHA256 PoS | `7` | `1` | `400` / `400` | `70B` | `tx1 vout[0]: ""` (`180B`) |
| `2,000,000` | BIP-9 PoS (`v1` tx) | `536870912` | `1` | `446` / `446` | `71B` | `tx1 vout[0]: ""` (`225B`) |
| `3,000,000` | `v7` PoS (`v1` tx) | `7` | `1` | `401` / `401` | `71B` | `tx1 vout[0]: ""` (`180B`) |
| `4,000,000` | BIP-9 PoS (`v1` tx) | `536870912` | `1` | `403` / `403` | `71B` | `tx1 vout[0]: ""` (`181B`) |
| `5,000,000` | BIP-9 PoS (**`v2` tx**) | `536870912` | `2` (`nTime: 0`) | `395` / `395` | `71B` | `tx1 vout[0]: ""` (`176B`) |
| `6,160,653` | Live tip PoS (30 txs, `v2`) | `536870916` | `2` (`nTime: 0`) | `9,628` / `9,628` | `70B` | `tx1 vout[0]: ""` (`283B`), `tx2` (`323B`) |

### Test 2 — `BlackcoinVerificationPeer` + MongoDB Invariants (`0..4,000`)
- **`blackcore_mainnet` invariants**: `blockCount: 4,001` (`v1–v6` scrypt PoW), `txCount: 26,118`, `coinCount: 88,188`, `unprocessed: 0`, `falseAddrs: 0`, `badRewards: 0`, `negNonCoinstake: 0`, `badFeeData: 0`.
- **`BlackcoinVerificationPeer` (`0..200`, `3,800..4,000`)**: **`402/402 passed, 0 failed`** (`exit 0`).
- **PoS transition verified (`10,000..10,200`; DB synced through height `17,358`)**: `BlackcoinVerificationPeer` **`201/201 passed, 0 failed`** (`exit 0`); `blackcore_mainnet` (`17,360` blocks, `77,893` txs, `9,912+` coinstake txs, `255,940` coins, all 5 error counts `0`). First PoS block overall is **`5,001`** (`2fac9021…`, coinstake `2f27bd6d…`, `fee: -48,055,753`); `5,001..10,000` is the hybrid PoW/PoS era (`2,553` PoS blocks); last PoW block is **`10,000`** (`nLastPOWBlock = 10000`); first **pure-PoS** block is **`10,001`** (`version: 6`, `size: 4,408`, `transactionCount: 8`, `reward: 31,870,337`, `feeData.feeTotal: 2,060,000`, coinstake `749ae4f8…` `fee: -31,870,337`, empty `vout[0]` `""`, `value: 0`).

### Test 3 — `bwsKeys`, `x-reprocess` & Cross-Network Guards (`allowRegtest` unset)
- **Socket.IO `/BLK/mainnet/wallets`** *(default transport matching `v8.ts`)*: bad `bwsKey` → `failure: Authentication failed`; valid `bwsKey` + bad sig → `failure: Authentication failed`; valid `bwsKey` + valid sig → joined cleanly.
- **HTTP `x-reprocess` (`POST /api/BLK/mainnet/wallet/:pubKey`)**: invalid → HTTP `401` (`Authentication failed`); valid `bwsKeys[0]` → HTTP `200`.
- **Regtest disabled**: `createWallet` with `network: 'regtest'` → `BADREQUEST: Regtest is not allowed for this environment`.
- **`ChainService.get('blk').validateAddress()` (`livenet`, 8/8)**: accepts `B…` (`P2PKH`), `b…` (`P2SH`), `blk1q…` (`P2WPKH`), `blk1p…` (`P2TR`); rejects `mjLHr…` (`test P2PKH`), `2N3ag…` (`test P2SH`), `tblk1q…` (`test P2WPKH`), `blrt1q…` (`regtest P2WPKH`) with `INCORRECT_ADDRESS_NETWORK`.
- **`parseXPubKeyForNetwork()` / `compareNetworks()` (5/5)**: `testXpub` on `livenet` → `null`, `mainXpub` on `livenet` → `'livenet'`, `livenet` vs `testnet`/`regtest` → `false`, `livenet` vs `livenet` → `true`.

### Test 5 — Deep Tip Block `6,160,653` Parity (`30` txs, `62` outputs)
- `headerHashMatch: true`, `rpcSize === parsedSize === 9,628`, `txCountRpc === txCountParsed === 30` (all `v2`), **`txidMismatches: 0`**, **`sizeMismatches: 0`**, **`versionMismatches: 0`**, **`addrMismatches: 0`**.
- Output types: `30` `pubkeyhash`, `30` `nulldata` (`OP_RETURN`), `2` `nonstandard`.
- `tx[0]` (SegWit coinbase `89ce02290bda…`): `size: 149`, `vsize: 122`, `hasWitness: true`, `outSats: 0`, `getTxSizeMatch: true`.
- `tx[1]` (PoS coinstake `c2b5cd9bb81f…`): `size: 283`, `fee: -150,904,400` (`1.50 BLK` + `28 × 32,300` fees — exact to the sat), `getTxSizeMatch: true`.
- `tx[2..4]` (spends): each `323B`, `fee: 32,300` (`100 sat/B`), `getTxSizeMatch: true`.

---

## 12. Insight Explorer (Local Mainnet Preview)

- **URLs** (`blackcore-insight-mainnet`, `127.0.0.1:4000:4000`, `302 / → /insight/`):
  - Home (`BLK` tile + CoinPaprika price/24h sparkline): `http://127.0.0.1:4000/insight/`
  - Blocks list: `http://127.0.0.1:4000/insight/BLK/mainnet/blocks`
  - Genesis (`0`): `http://127.0.0.1:4000/insight/BLK/mainnet/block/0`
  - First pure-PoS block (`10,001`): `http://127.0.0.1:4000/insight/BLK/mainnet/block/10001`
  - Coinstake tx (`749ae4f8…`): `http://127.0.0.1:4000/insight/BLK/mainnet/tx/749ae4f8418214b89b6a37894aaa641f0d0fc9fb9b394d373e5006b977357f2b`
- **Build command in Docker (`1.91 GiB` VM safe — avoids OOM-killing `blackcore-mongo`)**:
  ```sh
  docker run --rm \
    -e REACT_APP_API_ROOT=http://127.0.0.1:3000/api \
    -e REACT_APP_SUPPORTED_CURRENCIES=BLK \
    -e REACT_APP_SHOW_TESTNET_TILES=false \
    -e GENERATE_SOURCEMAP=false -e CI=true \
    -e NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=900" \
    -v <REPO_PATH>:/app -w /app/packages/insight \
    node:26.13.1-trixie npm run build
  ```
- **UI notes / explanations**:
  - **`23 Hours` price label**: hardcoded in upstream `chain-header.tsx:88` (`['23 Hours', '12 Hours', '6 Hours', '3 Hours']`); CoinPaprika's `now - 23h` query returns **23** hourly points (handled via `Math.max(0, priceList.length - hours)` in `chain-header.tsx:196`).
  - **`0 sats/byte` vs `250.85 sats/byte Last 128 Blocks`**: `0` is `blocks[0].feeData.median` for the single latest empty PoS block; `250.85` is the mean of `feeData.median` across the last 128 early-2014 blocks (`graph-metadata-spans.tsx:10-25`), where some wallets overpaid fees. Modern tip blocks (`6.16M+`) sit around `100 sats/byte`.
  - **`basename="/insight"`**: `App.tsx:26` mounts the router at `/insight/`, so `/` returns a `302` redirect to `/insight/`.
  - **`PriceMetadataSpan` guard**: `graph-metadata-spans.tsx:30-42` returns `null` when `!lastPrice || prices.length < 2 || !startPrice`, clamps the index with `Math.max(0, prices.length - hours)`, and formats sub-\$1 deltas to 5 decimals.
  - **`block-details.tsx` fixes (`main.c38c2394.js` → rebuilt with latest review fixes)**: fixed upstream bugs causing *"There are no transactions involving this block."* or stale state — resolves `_summary.hash || block` before `/coins/100/:pg`, resets `pageNumber` to `1` / clears `summary`, `tip`, `transactionList`, `error`, `isLoadingMoreData` on `[baseUrl, block]` change, gates initial & `loadMore()` responses with `requestIdRef`, suppresses empty-tx warning on `error`, and keeps `nProgress.done()` scoped to the active request / cleanup.
  - **Tx check note (`31fee1df…`, block `5,000`)**: P2PK coinbase spend (`196B`, `fee: 10,000`) matches `blackmored` on inputs/outputs/fee; minor API display difference observed (`"locktime": -1` in `bitcore-node` vs `0` in `blackmored` RPC).
