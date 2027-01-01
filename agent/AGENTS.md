# Agent Instructions — Blackcoin Docker Environment Setup

Authoritative guide for setting up, running, verifying, and tearing down **`regtest`**, **`testnet`**, and **`mainnet`** environments for `blackcore` inside Docker (this guide covers the `blackcore` stack only — **not** building or managing the `blackmored` daemon).

> [!IMPORTANT]
> **Verify before assuming.** Every path, port, env var, config key, and command in this file was cross-verified against the source code and the live running `blackcore-mainnet` Docker stack on `v11` (`11.12.2`, `HEAD = 8151649ce`). Re-check source files if the repo changes.

---

## 1. Hard Rules

1. **Docker only** — run installs, builds, compiles, tests, and services inside `node:26.13.1-trixie` (`node v26.13.1`, `npm 11.20.0`, matching `package.json` `devEngines`) and `mongo:4.4`. Do not install packages on the host.
2. **Do not manage `blackmored`** — assume the Blackcoin More daemon is already running and reachable (with `-txindex=1` recommended/required for RPC lookups). Probe P2P/RPC read-only before launching.
3. **Networks in scope**: **`regtest`**, **`testnet`**, and **`mainnet`** (`livenet`) only. Do **not** add `testnet3`, `testnet4`, `testnet5`, or `signet`.
4. **Never commit secrets or ephemeral configs** — put per-env configs, `bwsKeys`, and launcher scripts in your scratch directory (outside git). Never print private keys or passwords in logs/docs/commits.
5. **Preserve MongoDB data unless explicitly told otherwise** — never run `docker rm -v` or `docker volume rm` unprompted.
6. **Never touch unrelated containers** (e.g., IDE `github-mcp-server` containers).
7. **Always pass `--rm --exit` to ephemeral Docker Mocha runs** so containers don't pile up or hang on open handles.
8. **Keep vanilla upstream files chain-agnostic** — Blackcoin-specific code stays in `bitcore-lib-blk`, `bitcore-node/src/modules/blackcoin/`, `bitcore-node/src/providers/chain-state/blk/`, `crypto-rpc/lib/blk/`, `crypto-wallet-core/.../blk/`, and `bitcore-wallet-service/src/lib/chain/blk/`.

---

## 2. Source-Verified Network Matrix

Verified against:
- `packages/bitcore-lib-blk/lib/networks.js` (`lines 165-233`)
- `packages/bitcore-wallet-service/src/config.ts` (`lines 82-90`)
- `packages/bitcore-wallet-service/src/lib/blockchainexplorers/v8.ts` (`lines 39-45`, `v8network()`)
- `packages/bitcore-wallet-service/src/lib/common/constants.ts`

| Field | `regtest` | `testnet` | `mainnet` |
|---|---|---|---|
| `bitcore-node` `chains.BLK.<key>` | `regtest` | `testnet` | `mainnet` |
| `bitcore-node` API prefix | `/api/BLK/regtest` | `/api/BLK/testnet` | `/api/BLK/mainnet` |
| BWS `blockchainExplorerOpts.blk.<key>` | **`regtest`** *(NO default — MUST be set explicitly)* | `testnet` | **`livenet`** *(maps to `mainnet` via `v8network()`)* |
| BWS `allowRegtest` | **`true`** | **omit / `false`** | **omit / `false`** |
| `bitcore-cli` `BITCORE_CLI_NETWORK` | `regtest` | `testnet` | `mainnet` |
| Docker network name | `blackcore-regtest` | `blackcore-testnet` | `blackcore-mainnet` |
| MongoDB DBs (`node` / `bws`) | `blackcore_regtest` / `bws_regtest` | `blackcore_testnet` / `bws_testnet` | `blackcore_mainnet` / `bws_mainnet` |
| P2P port | `35714` | `25714` | `15714` |
| RPC port | `35715` | `25715` | `15715` |
| Network magic | `0x70352206` | `0xcdf2c0ef` | `0x70352205` |
| Base58 `pubkeyhash` / `scripthash` / `privatekey` | `111` / `196` / `239` | `111` / `196` / `239` | `25` / `85` / `153` |
| Bech32 HRP | `blrt` | `tblk` | `blk` |
| `xpubkey` / `xprivkey` | **`0x0488b21e` / `0x0488ade4`** *(same as `livenet`!)* | `0x043587cf` / `0x04358394` | `0x0488b21e` / `0x0488ade4` |
| `nCoinbaseMaturity` (coinbase & coinstake) | `10` | *(chain default)* | **`500`** |
| Default `bitcore-node` `threads` | `0` (P2P) or `2` (RPC MT) | `4` (RPC MT) | `4` (RPC MT) |

> [!WARNING]
> **Critical Blackcoin encoding difference:** `regtest` uses **livenet** `xpubkey`/`xprivkey` bytes (`0x0488b21e`/`0x0488ade4`), NOT `testnet`'s `0x043587cf`/`0x04358394`. Do not treat `testnet` and `regtest` as interchangeable.

---

## 3. Standard 4-Container Stack Layout (+ Optional 5th Insight Container)

Each environment `<env>` (`regtest` | `testnet` | `mainnet`) runs on its own Docker bridge network `blackcore-<env>`:

| Container | Image | WorkingDir | Command | Host Port Binding |
|---|---|---|---|---|
| `blackcore-mongo` | `mongo:4.4` | *(default)* | `mongod` | **`127.0.0.1:27017:27017`** *(loopback only — unauthenticated)* |
| `blackcore-node-<env>` | `node:26.13.1-trixie` | `/app/packages/bitcore-node` | `node build/src/server.js` | **`127.0.0.1:3000:3000`** *(API + Socket.IO; use `3000:3000` only if LAN access is intended)* |
| `blackcore-bws-<env>` | `node:26.13.1-trixie` | `/app/packages/bitcore-wallet-service` | `/tmp/start-bws.sh` | **`127.0.0.1:3232:3232`** *(BWS REST API; use `3232:3232` only if LAN access is intended)* |
| `blackcore-clients-<env>` | `node:26.13.1-trixie` | `/app` | symlink `bitcore-cli`, `sleep infinity` | **None** *(internal interactive shell only)* |
| `blackcore-insight-<env>` *(optional)* | `node:26.13.1-trixie` | *(default)* | static HTTP server (`302 / → /insight/`, SPA fallback) | **`127.0.0.1:4000:4000`** *(serves `packages/insight/build/` `:ro`)* |

### Host-Level Service Exposure Rules
- **Expose to host (loopback recommended for dev):**
  - `blackcore-node-<env>` → `3000` (`/api/BLK/<env>/...` REST + Socket.IO)
  - `blackcore-bws-<env>` → `3232` (`/bws/api/...`)
  - `blackcore-insight-<env>` *(optional)* → `4000` (`/insight/` explorer UI)
  - `blackcore-mongo` → `127.0.0.1:27017` (**never** bind unauthenticated MongoDB to `0.0.0.0`)
- **Do NOT expose to host:**
  - `messagebroker.js` (`127.0.0.1:3380` inside `blackcore-bws-<env>` — internal BWS pub/sub only)
  - `bcmonitor.js` (outbound Socket.IO client only — no listening port)
  - `blackcore-clients-<env>` (accessed via `docker exec -it`, no listening port)
- **Host vs container URLs:** from the **host**, use `http://127.0.0.1:3000/api` and `http://127.0.0.1:3232/bws/api`. From **other containers** on `blackcore-<env>`, use `http://blackcore-node-<env>:3000/api`, `http://blackcore-bws-<env>:3232/bws/api`, and `mongodb://mongo:27017/...`.
- *(Note: the currently running `blackcore-mainnet` containers bind `3000:3000` and `3232:3232` on all interfaces and `127.0.0.1:27017:27017` on loopback; prefer `127.0.0.1:` when exposing dev instances on shared networks, or run behind a reverse proxy with TLS for public access.)*

- `blackcore-mongo` is joined to the active network with `--alias mongo` (it can stay attached to multiple networks simultaneously, e.g. `blackcore-mainnet` and `blackcore-regtest`).
- Mount the repo at `/app` in all Node containers.
- Note: only run one `<env>` stack at a time if binding host ports `3000` and `3232` directly (or change host ports).

---

## 4. Pre-Flight: Probe the Daemon (Read-Only)

Replace `<DAEMON_HOST>`, `<P2P_PORT>`, `<RPC_PORT>`, `<RPC_USER>`, `<RPC_PASS>`:
```sh
nc -zv -w 3 <DAEMON_HOST> <P2P_PORT> <RPC_PORT>
curl -s --max-time 5 --user <RPC_USER>:<RPC_PASS> \
  --data-binary '{"jsonrpc":"1.0","id":"probe","method":"getblockchaininfo","params":[]}' \
  -H 'content-type: text/plain;' http://<DAEMON_HOST>:<RPC_PORT>/
curl -s --max-time 5 --user <RPC_USER>:<RPC_PASS> \
  --data-binary '{"jsonrpc":"1.0","id":"probe","method":"getnetworkinfo","params":[]}' \
  -H 'content-type: text/plain;' http://<DAEMON_HOST>:<RPC_PORT>/
curl -s --max-time 5 --user <RPC_USER>:<RPC_PASS> \
  --data-binary '{"jsonrpc":"1.0","id":"probe","method":"getindexinfo","params":[]}' \
  -H 'content-type: text/plain;' http://<DAEMON_HOST>:<RPC_PORT>/
curl -s --max-time 5 --user <RPC_USER>:<RPC_PASS> \
  --data-binary '{"jsonrpc":"1.0","id":"probe","method":"listwallets","params":[]}' \
  -H 'content-type: text/plain;' http://<DAEMON_HOST>:<RPC_PORT>/
```
Confirm:
- `chain` matches (`"regtest"` / `"test"` / `"main"`).
- `protocolversion` is `70016` (Blackcoin More disconnects peers below `70016`).
- `txindex.synced` is `true` (if using multi-thread RPC sync / `BlkRpc.getTransaction`).
- Check `listwallets` so you know whether the daemon holds funds (do not send/spend from a loaded mainnet wallet without explicit user approval).
- For a local daemon running on the Docker host (typical for `regtest`), use `host.docker.internal` as `<DAEMON_HOST>`.

---

## 5. Generate Ephemeral `bwsKeys` Pair (Scratch Dir Only)

Run inside Docker (do not commit output):
```sh
docker run --rm -v <REPO_PATH>:/app -w /app node:26.13.1-trixie node -e '
const crypto = require("crypto");
const blk = require("./packages/bitcore-lib-blk");
const privHex = crypto.randomBytes(32).toString("hex");
const priv = new blk.PrivateKey(privHex, "livenet");
console.log(JSON.stringify({ socketApiKey: privHex, bwsKeyPub: priv.publicKey.toString() }));
'
```
- Put `bwsKeyPub` into `bitcoreNode.services.socket.bwsKeys` in `blackcore.<env>.config.json`.
- Put `socketApiKey` into `blockchainExplorerOpts.socketApiKey` in `bws.<env>.config.js`.

---

## 6. Config & Launcher Templates (Save in Scratch Dir)

### 6.1 `blackcore.<env>.config.json` (read via `BITCORE_CONFIG_PATH`)
Verified against `packages/bitcore-node/src/config.ts:13` (`process.env.BITCORE_CONFIG_PATH` accepts a `.json` file or directory containing `bitcore.config.json`):

```json
{
  "bitcoreNode": {
    "port": 3000,
    "dbHost": "mongo",
    "dbName": "blackcore_<env>",
    "dbPort": "27017",
    "numWorkers": 1,
    "services": {
      "api": {
        "rateLimiter": {
          "disabled": true,
          "whitelist": ["::ffff:127.0.0.1", "::1"]
        },
        "wallets": {
          "allowCreationBeforeCompleteSync": true
        }
      },
      "socket": {
        "bwsKeys": ["<BWS_PUBKEY_HEX>"]
      }
    },
    "chains": {
      "BLK": {
        "<NODE_NET>": {
          "chainSource": "p2p",
          "threads": 4,
          "trustedPeers": [
            { "host": "<DAEMON_HOST>", "port": <P2P_PORT> }
          ],
          "rpc": {
            "protocol": "http",
            "host": "<DAEMON_HOST>",
            "port": <RPC_PORT>,
            "username": "<RPC_USER>",
            "password": "<RPC_PASS>"
          }
        }
      }
    }
  }
}
```
*(In `regtest`, `<NODE_NET>` is `"regtest"` and `threads` can be `0` for P2P-only or `2` for multi-thread RPC; in `testnet` `"testnet"`; in `mainnet` `"mainnet"`.)*
*(Repo reference: `blackcore.regtest.config.json` in repo root has empty `bwsKeys: []` and uses `host.docker.internal:35714/35715`.)*

### 6.2 `bws.<env>.config.js` (read via `BWS_CONFIG_PATH`)
Verified against `packages/bitcore-wallet-service/src/config.ts:535-570` (**NOT** `BWS_CONFIG_LOCATION` — `config.ts` only checks `BITCORE_CONFIG_PATH` and `BWS_CONFIG_PATH`):

- **`<BWS_BLK_KEY>`**: `regtest` | `testnet` | `livenet` *(for mainnet, MUST be `livenet` — `v8network()` maps `livenet` → `mainnet`)*
- **`allowRegtest: true`**: include **only** in `regtest`; omit in `testnet` and `mainnet` (checked at `server.ts:676`, `common/utils.ts:467`, `chain/btc/index.ts:986`).

```js
module.exports = {
  basePath: "/bws/api",
  port: 3232,
  // allowRegtest: true, // <-- ONLY for regtest! Omit for testnet and mainnet.
  storageOpts: {
    mongoDb: { uri: "mongodb://mongo:27017/bws_<env>", dbname: "bws_<env>" }
  },
  messageBrokerOpts: {
    messageBrokerServer: { url: "http://127.0.0.1:3380" }
  },
  blockchainExplorerOpts: {
    socketApiKey: "<BWS_PRIVKEY_HEX>",
    blk: {
      <BWS_BLK_KEY>: {
        url: "http://blackcore-node-<env>:3000",
        apiPrefix: "/api"
      }
    }
  },
  emailOpts: { mailer: "dummy" } // NOTE: emailservice.js is NOT started (it rejects "dummy")
};
```

> [!CAUTION]
> **Why `regtest` MUST define `blockchainExplorerOpts.blk.regtest` explicitly:** `packages/bitcore-wallet-service/src/config.ts:82-90` and `src/lib/blockchainexplorer.ts` only have default `blk` entries for `livenet` and `testnet`. Without `blk.regtest`, `BlockChainExplorer()` throws `No url found for provider: v8:blk:regtest`.

### 6.3 `start-bws-<env>.sh` (`chmod +x`)
> [!CAUTION]
> **Why `bcmonitor.js` MUST be scoped to a single `blk.<BWS_BLK_KEY>`:** `packages/bitcore-wallet-service/src/config.ts:570` runs `_.merge(defaultConfig, bwsConfig)`. Running raw `node ts_build/src/bcmonitor/bcmonitor.js` will attempt Socket.IO connections to BitPay's public APIs for BTC/BCH/DOGE/LTC/ETH/XRP/SOL/etc.

```sh
#!/bin/sh
set -eu

trap 'kill 0 2>/dev/null || true' INT TERM EXIT

# 1. Message Broker (127.0.0.1:3380)
node ts_build/src/messagebroker/messagebroker.js &
sleep 2

# 2. Blockchain Monitor scoped to blk.<BWS_BLK_KEY> only
node -e '
const config = require("./ts_build/src/config").default;
const { BlockchainMonitor } = require("./ts_build/src/lib/blockchainmonitor");
const logger = require("./ts_build/src/lib/logger").default;
const scoped = {
  ...config,
  blockchainExplorerOpts: {
    socketApiKey: config.blockchainExplorerOpts.socketApiKey,
    blk: { <BWS_BLK_KEY>: config.blockchainExplorerOpts.blk.<BWS_BLK_KEY> }
  }
};
new BlockchainMonitor().start(scoped, err => {
  if (err) {
    console.error("bcmonitor error:", err);
    process.exit(1);
  }
  logger.info("Blockchain monitor started (blk.<BWS_BLK_KEY> only)");
});
' &

# 3. BWS API server (foreground — use bws.js, NOT app.js)
exec node ts_build/src/bws.js
```
*(Optional BWS workers not started by default: `emailservice.js` only accepts `nodemailer`/`sendgrid`/`mailersend` and rejects `"dummy"`; `pushnotificationsservice.js` throws without `authorizationKey` or `authorizationKeyBraze`; `fiatrateservice.js` polls external BitPay fiat-rate APIs for `BITPAY_SUPPORTED_COINS`.)*

### 6.4 Copy-Paste Container Env Examples per Network

*(Verified against `packages/bitcore-node/src/config.ts:13`, `packages/bitcore-wallet-service/src/config.ts:535`, and `packages/bitcore-cli/src/{cli,prompts}.ts`. Note: the root `.env.example` is upstream BTC-oriented — pass these env vars directly to `docker run -e` or per-env files in your scratch dir.)*

#### `regtest`
```env
# blackcore-node-regtest
BITCORE_CONFIG_PATH=/tmp/node.config.json

# blackcore-bws-regtest (requires allowRegtest: true & blk.regtest in bws.regtest.config.js)
BWS_CONFIG_PATH=/tmp/bws.config.js

# blackcore-clients-regtest
EDITOR=cat
BITCORE_CLI_HOST=http://blackcore-bws-regtest:3232/bws/api
BITCORE_CLI_CHAIN=blk
BITCORE_CLI_NETWORK=regtest
BITCORE_CLI_DIR=/root/.wallets
# Optional default address type (singleSig: witnesspubkeyhash | pubkeyhash | taproot)
BITCORE_CLI_ADDRESS_TYPE=witnesspubkeyhash
# Convenience vars for BWC / bitcore-client scripts
BWS_URL=http://blackcore-bws-regtest:3232/bws/api
BITCORE_NODE_URL=http://blackcore-node-regtest:3000/api
```

#### `testnet`
```env
# blackcore-node-testnet
BITCORE_CONFIG_PATH=/tmp/node.config.json

# blackcore-bws-testnet (omit allowRegtest; use blk.testnet in bws.testnet.config.js)
BWS_CONFIG_PATH=/tmp/bws.config.js

# blackcore-clients-testnet
EDITOR=cat
BITCORE_CLI_HOST=http://blackcore-bws-testnet:3232/bws/api
BITCORE_CLI_CHAIN=blk
BITCORE_CLI_NETWORK=testnet
BITCORE_CLI_DIR=/root/.wallets
# Optional default address type (singleSig: witnesspubkeyhash | pubkeyhash | taproot)
BITCORE_CLI_ADDRESS_TYPE=witnesspubkeyhash
# Convenience vars for BWC / bitcore-client scripts
BWS_URL=http://blackcore-bws-testnet:3232/bws/api
BITCORE_NODE_URL=http://blackcore-node-testnet:3000/api
```

#### `mainnet`
```env
# blackcore-node-mainnet
BITCORE_CONFIG_PATH=/tmp/node.config.json

# blackcore-bws-mainnet (omit allowRegtest; use blk.livenet in bws.mainnet.config.js — v8network() maps livenet -> mainnet)
BWS_CONFIG_PATH=/tmp/bws.config.js

# blackcore-clients-mainnet
EDITOR=cat
BITCORE_CLI_HOST=http://blackcore-bws-mainnet:3232/bws/api
BITCORE_CLI_CHAIN=blk
BITCORE_CLI_NETWORK=mainnet
BITCORE_CLI_DIR=/root/.wallets
# Optional default address type (singleSig: witnesspubkeyhash | pubkeyhash | taproot)
BITCORE_CLI_ADDRESS_TYPE=witnesspubkeyhash
# Convenience vars for BWC / bitcore-client scripts
BWS_URL=http://blackcore-bws-mainnet:3232/bws/api
BITCORE_NODE_URL=http://blackcore-node-mainnet:3000/api
```

*(Note: inside `bitcore-wallet-client` scripts, pass `network: "livenet"` for mainnet — or `"testnet"` / `"regtest"`. Inside `bitcore-client` and `bitcore-node` REST URLs, use `"mainnet"` / `"testnet"` / `"regtest"`.)*

---

## 7. Exact Docker Launch Sequence

Replace `<ENV>` (`regtest` | `testnet` | `mainnet`), `<CLI_NET>` (`regtest` | `testnet` | `mainnet`), `<REPO_PATH>`, and `<SCRATCH_DIR>`.

```sh
# 1. Create network (skip if it already exists)
docker network create blackcore-<ENV>

# 2. Start MongoDB (first time) OR connect existing blackcore-mongo to the new network
# First time (use a named volume so recreating the container preserves synced data easily):
docker run -d --name blackcore-mongo \
  --network blackcore-<ENV> --network-alias mongo \
  -p 127.0.0.1:27017:27017 \
  -v blackcore-mongo-data:/data/db \
  mongo:4.4
# Existing container:
# docker network connect --alias mongo blackcore-<ENV> blackcore-mongo
# Re-attaching an existing anonymous volume (find via `docker volume ls`):
#   -v <DATA_DB_VOLUME>:/data/db -v <CONFIGDB_VOLUME>:/data/configdb
# If recreating after an unclean stop, clear any stale syncing lock before starting node:
#   docker exec blackcore-mongo mongo blackcore_<ENV> --quiet \
#     --eval 'db.state.updateOne({}, {$unset: {"syncingNode:BLK:<ENV>": ""}})'

# 3. Start bitcore-node (exposes REST + Socket.IO on host loopback; drop 127.0.0.1: only if LAN access is intended)
docker run -d --name blackcore-node-<ENV> \
  --network blackcore-<ENV> \
  -p 127.0.0.1:3000:3000 \
  -e BITCORE_CONFIG_PATH=/tmp/node.config.json \
  -v <REPO_PATH>:/app \
  -v <SCRATCH_DIR>/blackcore.<ENV>.config.json:/tmp/node.config.json \
  -w /app/packages/bitcore-node \
  node:26.13.1-trixie \
  node build/src/server.js

sleep 4

# 4. Start BWS (messagebroker stays internal on 127.0.0.1:3380; only BWS API 3232 is exposed)
docker run -d --name blackcore-bws-<ENV> \
  --network blackcore-<ENV> \
  -p 127.0.0.1:3232:3232 \
  -e BWS_CONFIG_PATH=/tmp/bws.config.js \
  -v <REPO_PATH>:/app \
  -v <SCRATCH_DIR>/bws.<ENV>.config.js:/tmp/bws.config.js \
  -v <SCRATCH_DIR>/start-bws-<ENV>.sh:/tmp/start-bws.sh \
  -w /app/packages/bitcore-wallet-service \
  node:26.13.1-trixie \
  /tmp/start-bws.sh

# 5. Start persistent interactive clients toolbox (bitcore-cli, BWC, bitcore-client)
docker run -dit --name blackcore-clients-<ENV> \
  --network blackcore-<ENV> \
  -e EDITOR=cat \
  -e BITCORE_CLI_HOST=http://blackcore-bws-<ENV>:3232/bws/api \
  -e BITCORE_CLI_CHAIN=blk \
  -e BITCORE_CLI_NETWORK=<CLI_NET> \
  -e BITCORE_CLI_DIR=/root/.wallets \
  -e BWS_URL=http://blackcore-bws-<ENV>:3232/bws/api \
  -e BITCORE_NODE_URL=http://blackcore-node-<ENV>:3000/api \
  -v <REPO_PATH>:/app \
  -w /app \
  node:26.13.1-trixie \
  sh -c 'ln -sf /app/packages/bitcore-cli/bin/bitcore-cli /usr/local/bin/bitcore-cli && mkdir -p /root/.wallets && exec sleep infinity'

# 6. (Optional) Build and start Insight explorer on http://127.0.0.1:4000/insight/
#    Note: packages/insight has its own lockfile/node_modules outside the root workspace.
docker run --rm -v <REPO_PATH>:/app -w /app node:26.13.1-trixie \
  npm run insight:install -- --no-audit --no-fund

#    Use REACT_APP_SHOW_TESTNET_TILES=true only when both mainnet & testnet APIs share the same API root.
#    --max-old-space-size=900 keeps the build safe on 2 GiB Docker VMs (omit/raise on 6 GiB+ VMs).
docker run --rm \
  -e REACT_APP_API_ROOT=http://127.0.0.1:3000/api \
  -e REACT_APP_SUPPORTED_CURRENCIES=BLK \
  -e REACT_APP_SHOW_TESTNET_TILES=false \
  -e GENERATE_SOURCEMAP=false -e CI=true \
  -e NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=900" \
  -v <REPO_PATH>:/app -w /app/packages/insight \
  node:26.13.1-trixie npm run build

docker run -d --name blackcore-insight-<ENV> \
  --network blackcore-<ENV> \
  -p 127.0.0.1:4000:4000 \
  -v <REPO_PATH>/packages/insight/build:/srv:ro \
  node:26.13.1-trixie node -e '
const http = require("http"), fs = require("fs"), path = require("path");
const root = "/srv";
const mime = { ".html":"text/html", ".js":"application/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".png":"image/png", ".json":"application/json", ".ico":"image/x-icon", ".woff2":"font/woff2", ".txt":"text/plain" };
http.createServer((req, res) => {
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || "/").split("?")[0]); }
  catch { res.writeHead(400, { "Content-Type": "text/plain" }); return res.end("Bad Request"); }
  if (urlPath === "/") { res.writeHead(302, { Location: "/insight/" }); return res.end(); }
  let file = path.resolve(root, "." + path.normalize("/" + urlPath));
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, "index.html");
  res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).on("error", () => { if (!res.headersSent) res.writeHead(404); res.end(); }).pipe(res);
}).listen(4000, "0.0.0.0");
'
```

*(See [agent/DockerSetup.md](DockerSetup.md) for a condensed copy-paste guide to recreating, stopping, resuming, and verifying all 5 containers.)*

### 7.1 Reverse Proxy Setup (Public Hostnames + TLS)

When placing services behind a reverse proxy (e.g., Nginx Proxy Manager, Nginx, HAProxy, or Traefik), bind Docker ports to **`127.0.0.1`** (or a dedicated internal proxy Docker network) and expose each service on its own HTTPS hostname:

| Public Hostname | Upstream Target | Notes |
|---|---|---|
| `api.blackcoin.dev` | `http://127.0.0.1:3000` (`blackcore-node-<env>:3000`) | REST `/api/BLK/<env>/...` **and** Socket.IO `/socket.io/` (requires WebSocket upgrade) |
| `wallet.blackcoin.dev` | `http://127.0.0.1:3232` (`blackcore-bws-<env>:3232`) | BWS API mounted at `basePath` (`/bws/api` by default — client URL is `https://wallet.blackcoin.dev/bws/api`) |
| `explorer.blackcoin.dev` | `http://127.0.0.1:4000` (`blackcore-insight-<env>:4000` serving `packages/insight/build/`) | Built with `REACT_APP_API_ROOT=https://api.blackcoin.dev/api`, `REACT_APP_SUPPORTED_CURRENCIES=BLK`, `REACT_APP_SHOW_TESTNET_TILES=true` (when both networks are live). Note: `App.tsx:26` sets `<BrowserRouter basename={'/insight'}>`, so root `/` redirects `302` → `/insight/` unless `basename`/`homepage` are changed. |
| `npm.blackcoin.dev` | Reverse proxy admin UI (e.g. Nginx Proxy Manager) | Restrict by VPN/IP allowlist + strong auth; never proxy `blackcore-mongo` (`27017`) or `messagebroker` (`3380`) |

#### Source-Verified Proxy Requirements & Gotchas
1. **`bitcore-node` rate limiter reads `CF-Connecting-IP` (NOT `X-Forwarded-For`)** — `packages/bitcore-node/src/routes/middleware.ts:88`:
   - `app.enable('trust proxy')` is **not** set on `bitcore-node`.
   - Behind Cloudflare: `CF-Connecting-IP` works out of the box.
   - Behind Nginx/NPM/HAProxy **without** Cloudflare: all external clients share the proxy's IP unless you either enforce rate limiting at the proxy (and set `rateLimiter.disabled: true`), or overwrite `CF-Connecting-IP` at the proxy edge (stripping any client-supplied header first!).
2. **`bitcore-wallet-service` ALREADY enables `trust proxy`** — `packages/bitcore-wallet-service/src/lib/routes/setup.ts:35`:
   - `X-Forwarded-For` is honored by BWS's per-IP limiters (`15 req/h` `createWallet`, `60 req/h` `estimateFee`). Make sure the proxy sets/overwrites `X-Forwarded-For` and `X-Forwarded-Proto`.
3. **CORS is already enabled on both services** — `bitcore-node/src/routes/index.ts:46` (`app.use(cors())`) and `bitcore-wallet-service/src/lib/routes/setup.ts:15-21` (`Access-Control-Allow-Origin: *` + `x-signature`, `x-identity`, `x-identities`, `x-session`, `x-client-version`, `x-wallet-id`). Do not duplicate conflicting `Access-Control-Allow-Origin` headers in the proxy.
4. **Socket.IO WebSockets on `api.blackcoin.dev`**: forward `/socket.io/` with HTTP/1.1 + `Upgrade` + `Connection "upgrade"` + long read timeouts.
5. **Do not alter auth headers or bodies**: preserve `x-identity`, `x-signature`, `x-reprocess`, `x-session`, `x-wallet-id`, and raw POST bodies verbatim (especially for `/webhook` HMAC checks in `setup.ts:48-51` and `bwsKeys` request signatures). Allow at least `2m` body size for BWS `/txproposals` and `/tss/` (`setup.ts:45`).
6. **If using a shared Docker proxy network** (e.g., `nginx-proxy-manager`), connect `blackcore-node-<env>` and `blackcore-bws-<env>` to that proxy network and target `http://blackcore-node-<env>:3000` / `http://blackcore-bws-<env>:3232` directly — then you don't need to publish `3000`/`3232` on the host at all.

#### Nginx / Nginx Proxy Manager Example
```nginx
# api.blackcoin.dev -> blackcore-node
server {
  server_name api.blackcoin.dev;
  # HTTPS/TLS config managed by Certbot / NPM

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    # Strip spoofed client header; uncomment ONLY if NOT behind Cloudflare:
    # proxy_set_header CF-Connecting-IP $remote_addr;

    # Required for Socket.IO (/socket.io/)
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 86400s;
  }
}

# wallet.blackcoin.dev -> blackcore-bws (keep /bws/api basePath)
server {
  server_name wallet.blackcoin.dev;
  client_max_body_size 2m; # matches BWS POST_LIMIT_LARGE for /txproposals and /tss/

  location / {
    proxy_pass http://127.0.0.1:3232;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```
*(In **Nginx Proxy Manager**, enable **"Websockets Support"** on `api.blackcoin.dev`, and add `client_max_body_size 2m;` in the **Advanced** tab on `wallet.blackcoin.dev`. For `bitcore-cli` / BWC against this proxy, set `BITCORE_CLI_HOST=https://wallet.blackcoin.dev/bws/api` and `BITCORE_NODE_URL=https://api.blackcoin.dev/api`.)*

#### HAProxy Example
```haproxy
defaults
  mode http
  timeout connect 5s
  timeout client  50s
  timeout server  50s
  timeout tunnel  1d   # long-lived Socket.IO WebSocket connections

frontend https_in
  bind :443 ssl crt /etc/haproxy/certs/
  option forwardfor if-none
  http-request set-header X-Forwarded-Proto https

  acl is_api    hdr(host) -i api.blackcoin.dev
  acl is_wallet hdr(host) -i wallet.blackcoin.dev

  use_backend bitcore_node if is_api
  use_backend bitcore_bws  if is_wallet

backend bitcore_node
  # Overwrite spoofed client header; keep ONLY if NOT behind Cloudflare:
  # http-request set-header CF-Connecting-IP %[src]
  server node1 127.0.0.1:3000 check

backend bitcore_bws
  # BWS enables trust proxy and honors X-Forwarded-For for per-IP rate limits
  http-request set-header X-Forwarded-For %[src]
  server bws1 127.0.0.1:3232 check
```
*(HAProxy handles WebSocket `Upgrade` / `Connection` headers transparently in `mode http` when `timeout tunnel` is set. For `bitcore-cli` / BWC against this proxy, set `BITCORE_CLI_HOST=https://wallet.blackcoin.dev/bws/api` and `BITCORE_NODE_URL=https://api.blackcoin.dev/api`.)*

---

## 8. Post-Start Verification Checklist

1. **Node sync & peer**: `docker logs --tail 15 blackcore-node-<ENV>` must show:
   - `This worker is now the syncing node for BLK <ENV>`
   - `Registering module for BLK:<ENV>: ./blackcoin`
   - `Started Socket Service`
   - `MT Syncing... | Chain: BLK | Network: <ENV>` (or live P2P sync if caught up)
2. **BWS sockets**: `docker logs --tail 25 blackcore-bws-<ENV>` must show:
   - `Blockchain monitor started (blk.<BWS_BLK_KEY> only)`
   - `BWS running`
   - `Connected to wallets V8 (blk/<ENV>) @ http://blackcore-node-<ENV>:3000`
   - `Connected to block V8 (blk/<ENV>) @ http://blackcore-node-<ENV>:3000`
   - *(A brief burst of `Error connecting to V8` before `Started Socket Service` finishes is normal retry behavior. `warn :: Moralis missing credentials` is benign/EVM-only.)*
3. **REST checks** (inside `blackcore-clients-<ENV>`):
   ```sh
   curl -s http://blackcore-node-<ENV>:3000/api/BLK/<ENV>/block/0
   curl -s http://blackcore-node-<ENV>:3000/api/BLK/<ENV>/fee/2
   curl -s http://blackcore-node-<ENV>:3000/api/BLK/<ENV>/valid/blackcoin:<VALID_ADDR_FOR_ENV>
   ```
   Expect `/fee/2` → `{"feerate":0.001,"blocks":2}` (`blocks` echoes URL target; `feerate` stays at Blackcoin's `0.001` BLK/kB consensus floor).
4. **Clients loaded**: `bitcore-cli --version` → `11.12.2`, `EDITOR=cat`.

---

## 9. Known Gotchas & API Quirks (Source-Verified)

| Area | Gotcha / Exact Requirement | Source |
|---|---|---|
| **Stale sync lock** | Recreating `blackcore-node-<ENV>` changes its container hostname. The preserved MongoDB `state` doc still holds `syncingNode:BLK:<ENV>` from the old container, so the new node waits. Clear it and restart: `docker exec blackcore-mongo mongo --quiet blackcore_<ENV> --eval 'db.state.updateOne({}, {$unset: {"syncingNode:BLK:<ENV>": ""}})' && docker restart blackcore-node-<ENV>` | `packages/bitcore-node/src/models/state.ts:46-75` |
| **BWS entry / env** | Launch `node ts_build/src/bws.js` (NOT `app.js`). Config env var is `BWS_CONFIG_PATH` (NOT `BWS_CONFIG_LOCATION`). | `packages/bitcore-wallet-service/src/config.ts:535` |
| **`bitcore-cli` env vars** | Uses `BITCORE_CLI_HOST`, `BITCORE_CLI_CHAIN`, `BITCORE_CLI_NETWORK`, `BITCORE_CLI_DIR`. Syntax is `bitcore-cli <walletName> [command]` (NOT `bitcore-cli create`). | `packages/bitcore-cli/src/{cli,prompts}.ts` |
| **`bitcore-cli` mnemonic** | `Utils.showMnemonic()` calls `external-editor`'s `edit()` (`$VISUAL`/`$EDITOR` → `vi`/`vim`). Without `EDITOR=cat` (or an installed editor), the mnemonic is saved encrypted but **never shown**. `export` writes an encrypted JSON backup, not plaintext. | `packages/bitcore-cli/src/utils.ts:235-272` |
| **BWC SegWit** | Pass `useNativeSegwit: true, segwitVersion: 0` (`P2WPKH`/`P2WSH`) or `segwitVersion: 1` (`P2TR`); passing only `addressType: 'P2WPKH'` silently falls back to `P2PKH`. Pass `n: 1` to `key.createCredentials()`. Load saved key objects with `new Key({ seedType: "object", seedData: w.key })` (there is no `Key.fromObj`). | `packages/bitcore-wallet-client/src/lib/{key,api}.ts` |
| **`bitcore-client`** | `Wallet.create()` requires lowercase `addressType` (`p2pkh`\|`p2sh`\|`p2wpkh`\|`p2tr`), `password`, and `Storage({ path, createIfMissing: true, errorIfExists: false, storageType: "TextFile" })` with an existing directory. Use `wallet.deriveAddress(0, false)` when locked (calling `nextAddressPair()` before unlocking throws `masterKey` undefined). `npm run compile` builds via `tsconfig.prod.json` (no `ts_build/test`). | `packages/bitcore-client/src/{wallet,storage}.ts` |
| **`BlackcoinVerificationPeer`** | `Libs.register("BLK", "@bitpay-labs/bitcore-lib-blk", "@bitpay-labs/bitcore-p2p")` expects **string package names**, not imported objects. | `packages/bitcore-node/src/modules/blackcoin/VerificationPeer.ts` |
| **`BlkRpc` calls** | Require `/app/packages/crypto-rpc/ts_build/lib/blk/BlkRpc` (package `exports` blocks subpath). `getTransaction({ txid })` takes an **object**, not a raw string. | `packages/crypto-rpc/lib/blk/BlkRpc.ts` |
| **Socket.IO `bwsKeys` tests** | Use Socket.IO's default transport (polling→upgrade, matching `v8.ts`). Forcing `transports: ["websocket"]` can time out before connecting and produce a false negative. | `packages/bitcore-node/src/services/socket.ts:86-100` |
| **MongoDB 4.4 shell** | Does **not** support optional chaining (`?.`). | `mongo:4.4` |
| **Mocha in Docker** | Always use `--rm --exit`. `bitcore-cli` `prompts.test.ts` hangs without a TTY (run `build/test/utils.test.js` directly). BWS `test/utils.test.ts` intentionally prints `error ::` stack traces for negative-path tests while passing (`✔`). | `packages/bitcore-cli/test/prompts.test.ts`, `packages/bitcore-wallet-service/test/utils.test.ts` |
| **Destructive rebuild** | Stop `blackcore-node-<ENV>` and `blackcore-bws-<ENV>` **before** running `rm -rf packages/*/build packages/*/ts_build && npm ci --no-audit --no-fund` (they run directly from the bind mount). | Root `package.json` |
| **Insight build OOM** | On Colima's default `2 GiB` VM, uncapped Webpack OOM-kills `blackcore-mongo` — pass `GENERATE_SOURCEMAP=false` and `NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=900"`. Better: resize Colima (`colima stop && colima start --cpu 4 --memory 6`), which builds cleanly in `~11s`. | `packages/insight/package.json` |

---

## 10. Clean Teardown & Database Reset

- **Stop (keep containers & MongoDB data):**
  ```sh
  docker stop blackcore-clients-<ENV> blackcore-bws-<ENV> blackcore-node-<ENV> blackcore-mongo
  ```
- **Remove Node containers only (keep MongoDB & volumes):**
  ```sh
  docker rm -f blackcore-clients-<ENV> blackcore-bws-<ENV> blackcore-node-<ENV>
  ```
- **Drop all non-system databases (only when user explicitly requests):**
  ```sh
  docker exec blackcore-mongo mongo --quiet --eval '
  ["admin","config","local"].length && db.getMongo().getDBNames().forEach(n => {
    if (!["admin","config","local"].includes(n)) printjson({ n, r: db.getSiblingDB(n).dropDatabase() });
  });
  '
  ```

---

## 11. Related Docs
- [architecture.md](./architecture.md) — protocol divergences, module boundaries, upstream merge notes
- [implementation_plan.md](./implementation_plan.md) — phase-by-phase progress (`Phase 5` regtest, `Phase 6` testnet, `Phase 7` mainnet)
- [ClientTesting.md](./ClientTesting.md) — copy-paste client commands, expected outcomes, and verified test results
