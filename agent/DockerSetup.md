# Blackcoin `blackcore` Docker Setup & Recreation Guide

Practical copy-paste guide for creating, recreating, stopping, resuming, and verifying all 5 `blackcore` Docker containers (`mongo`, `node`, `bws`, `clients`, and optional `insight`).

For the full source-verified network matrix, config/launcher templates, per-network env examples, and Nginx/NPM + HAProxy reverse proxy configs, see [AGENTS.md](AGENTS.md).

> **Prefer Docker Compose?** See the non-invasive Compose stack in the repo root (`docker-compose.blk.yml`, `docker-compose.blk.dev.yml`, `.env.blk.example`, and `docker/blk/`):
> ```sh
> cp .env.blk.example .env.blk
> # Prod (baked images, restart: unless-stopped):
> docker compose --env-file .env.blk -f docker-compose.blk.yml --profile clients up -d --build
> # Dev (bind-mounts repo, no image rebuilds):
> docker compose --env-file .env.blk -f docker-compose.blk.yml -f docker-compose.blk.dev.yml --profile clients up -d
> ```
> Keep real `blackcore.<env>.config.json` / `bws.<env>.config.js` files outside git (set `BLK_CONFIG_DIR` in `.env.blk`). The raw `docker run` steps below remain documented as the reference manual path.

---

## 1. Prerequisites

- Docker running (`node:26.13.1-trixie` and `mongo:4.4` images).
  - *Colima users:* `colima start --cpu 4 --memory 6` avoids Webpack OOM during Insight builds (default `2 GiB` VMs can OOM-kill `blackcore-mongo` unless `--max-old-space-size=900` is passed).
- A reachable `blackmored` daemon (`protocolversion: 70016`, `-txindex=1`). Do **not** manage `blackmored` from these commands.
- Per-environment config files in a local scratch directory **outside git** (see [AGENTS.md](AGENTS.md) Sections 5–6):
  - `blackcore.<ENV>.config.json`
  - `bws.<ENV>.config.js`
  - `start-bws-<ENV>.sh` (`chmod +x`, scoping `bcmonitor.js` to `blk.<BWS_BLK_KEY>` only)

### Quick Network Values

| `<ENV>` | Daemon P2P / RPC | MongoDB DBs | BWS `blk.<key>` | `allowRegtest` |
| --- | --- | --- | --- | --- |
| `regtest` | `35714` / `35715` | `blackcore_regtest` / `bws_regtest` | `regtest` *(explicit!)* | `true` |
| `testnet` | `25714` / `25715` | `blackcore_testnet` / `bws_testnet` | `testnet` | omit |
| `mainnet` | `15714` / `15715` | `blackcore_mainnet` / `bws_mainnet` | **`livenet`** | omit |

*(Only `regtest`, `testnet`, and `mainnet` are in scope.)*

---

## 2. Shell Variables

Set these for your session before running the commands below:

```sh
ENV=mainnet                               # regtest | testnet | mainnet
REPO=/path/to/blackcore                   # absolute path to repo root
SCRATCH=/path/to/scratch-configs          # dir containing configs & start-bws-<ENV>.sh
```

---

## 3. Optional: Compile Workspaces (Fresh Clone Only)

Skip this if `node_modules/`, `packages/bitcore-node/build/`, `packages/bitcore-wallet-service/ts_build/`, and `packages/bitcore-cli/build/` already exist.

```sh
docker run --rm -v "$REPO":/app -w /app node:26.13.1-trixie \
  sh -c 'npm ci --no-audit --no-fund && npm run compile'
```

---

## 4. Create / Recreate All 5 Containers

### Step 1 — Docker Network

```sh
docker network create blackcore-$ENV 2>/dev/null || true
```

### Step 2 — `blackcore-mongo` (`127.0.0.1:27017`)

**Option A — New stack or named volume (recommended):**
```sh
docker run -d --name blackcore-mongo \
  --network blackcore-$ENV --network-alias mongo \
  -p 127.0.0.1:27017:27017 \
  -v blackcore-mongo-data:/data/db \
  mongo:4.4
```

**Option B — Re-attach an existing anonymous volume (preserve prior sync):**
Check `docker volume ls` first, then mount both volumes:
```sh
docker run -d --name blackcore-mongo \
  --network blackcore-$ENV --network-alias mongo \
  -p 127.0.0.1:27017:27017 \
  -v <DATA_DB_VOLUME>:/data/db \
  -v <CONFIGDB_VOLUME>:/data/configdb \
  mongo:4.4
```

*(If `blackcore-mongo` is already running on another network, connect it instead: `docker network connect --alias mongo blackcore-$ENV blackcore-mongo`.)*

If recreating after an unclean stop, clear any stale syncing lock before starting `bitcore-node`:
```sh
docker exec blackcore-mongo mongo blackcore_$ENV --quiet \
  --eval 'db.state.updateOne({}, {$unset: {"syncingNode:BLK:'$ENV'": ""}})'
```

### Step 3 — `blackcore-node-<ENV>` (`127.0.0.1:3000`)

```sh
docker run -d --name blackcore-node-$ENV \
  --network blackcore-$ENV \
  -p 127.0.0.1:3000:3000 \
  -e BITCORE_CONFIG_PATH=/tmp/node.config.json \
  -v "$REPO":/app \
  -v "$SCRATCH/blackcore.$ENV.config.json":/tmp/node.config.json \
  -w /app/packages/bitcore-node \
  node:26.13.1-trixie \
  node build/src/server.js
```

### Step 4 — `blackcore-bws-<ENV>` (`127.0.0.1:3232`)

```sh
docker run -d --name blackcore-bws-$ENV \
  --network blackcore-$ENV \
  -p 127.0.0.1:3232:3232 \
  -e BWS_CONFIG_PATH=/tmp/bws.config.js \
  -v "$REPO":/app \
  -v "$SCRATCH/bws.$ENV.config.js":/tmp/bws.config.js \
  -v "$SCRATCH/start-bws-$ENV.sh":/tmp/start-bws.sh \
  -w /app/packages/bitcore-wallet-service \
  node:26.13.1-trixie \
  /tmp/start-bws.sh
```

### Step 5 — `blackcore-clients-<ENV>` *(interactive CLI / BWC toolbox)*

```sh
docker run -dit --name blackcore-clients-$ENV \
  --network blackcore-$ENV \
  -e EDITOR=cat \
  -e BITCORE_CLI_HOST=http://blackcore-bws-$ENV:3232/bws/api \
  -e BITCORE_CLI_CHAIN=blk \
  -e BITCORE_CLI_NETWORK=$ENV \
  -e BITCORE_CLI_DIR=/root/.wallets \
  -e BWS_URL=http://blackcore-bws-$ENV:3232/bws/api \
  -e BITCORE_NODE_URL=http://blackcore-node-$ENV:3000/api \
  -v "$REPO":/app \
  -w /app \
  node:26.13.1-trixie \
  sh -c 'ln -sf /app/packages/bitcore-cli/bin/bitcore-cli /usr/local/bin/bitcore-cli && mkdir -p /root/.wallets && exec sleep infinity'
```

### Step 6 — `blackcore-insight-<ENV>` *(optional, `127.0.0.1:4000/insight/`)*

`packages/insight` has its own lockfile and `node_modules` outside the root workspace. Run install + build if `packages/insight/build/` is missing or after editing Insight source:

```sh
# 6a. Install Insight dependencies (first time or after clean)
docker run --rm -v "$REPO":/app -w /app node:26.13.1-trixie \
  npm run insight:install -- --no-audit --no-fund

# 6b. Build static bundle (set REACT_APP_SHOW_TESTNET_TILES=true only when both networks share one API root)
docker run --rm \
  -e REACT_APP_API_ROOT=http://127.0.0.1:3000/api \
  -e REACT_APP_SUPPORTED_CURRENCIES=BLK \
  -e REACT_APP_SHOW_TESTNET_TILES=false \
  -e GENERATE_SOURCEMAP=false -e CI=true \
  -e NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=900" \
  -v "$REPO":/app -w /app/packages/insight \
  node:26.13.1-trixie npm run build

# 6c. Serve static build with 302 / -> /insight/ and SPA fallback
docker run -d --name blackcore-insight-$ENV \
  --network blackcore-$ENV \
  -p 127.0.0.1:4000:4000 \
  -v "$REPO/packages/insight/build":/srv:ro \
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

*(Note: `packages/insight/src/App.tsx:26` sets `<BrowserRouter basename={'/insight'}>`, so `/` redirects `302` → `/insight/`.)*

---

## 5. Verify Stack & Check Sync Progress

```sh
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
docker logs --tail 20 blackcore-node-$ENV
docker logs --tail 15 blackcore-bws-$ENV
curl -s http://127.0.0.1:3000/api/status/enabled-chains
curl -s http://127.0.0.1:3000/api/BLK/$ENV/block/tip
```

> **Note:** `GET /api/status/BLK/<ENV>/sync` returns **`{}`** while initial sync is still running (upstream `src/routes/status.ts:23-29` only returns `{"initialSyncComplete":true}` once finished). Use `/api/BLK/<ENV>/block/tip` to track live height.

URLs once running:
- `bitcore-node`: `http://127.0.0.1:3000/api/BLK/<ENV>/block/tip`
- `BWS`: `http://127.0.0.1:3232/bws/api/v1/version/`
- `Insight`: `http://127.0.0.1:4000/insight/`
- Interactive CLI shell: `docker exec -it blackcore-clients-$ENV sh`

---

## 6. Stop, Resume & Safe Cleanup

```sh
# Pause syncing only (keep Mongo, BWS, clients, Insight up)
docker stop -t 45 blackcore-node-$ENV

# Stop all 5 containers (preserves volumes & synced data)
docker stop -t 45 blackcore-node-$ENV
docker stop blackcore-insight-$ENV blackcore-bws-$ENV blackcore-clients-$ENV blackcore-mongo

# Resume stopped containers
docker start blackcore-mongo blackcore-node-$ENV blackcore-bws-$ENV blackcore-clients-$ENV blackcore-insight-$ENV
```

**Data safety reminders:**
- Never run `docker rm -v` or `docker volume rm` unless you intentionally want to wipe synced blockchain data.
- Never bind unauthenticated `blackcore-mongo` (`27017`) to `0.0.0.0`.
- Leave unrelated containers untouched (e.g., IDE `github-mcp-server` containers).
