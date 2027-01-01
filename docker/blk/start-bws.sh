#!/bin/sh
set -eu

# BWS key for BLK explorer config: livenet | testnet | regtest
BLK_KEY="${BWS_BLK_KEY:-livenet}"

BROKER_PID=""
MONITOR_PID=""
BWS_PID=""

cleanup() {
  for pid in "$BWS_PID" "$MONITOR_PID" "$BROKER_PID"; do
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
}

trap 'cleanup; exit 143' TERM
trap 'cleanup; exit 130' INT
trap 'cleanup' EXIT

# Fail fast if BWS_BLK_KEY is missing from the loaded BWS config
BWS_BLK_KEY="$BLK_KEY" node -e '
const key = process.env.BWS_BLK_KEY;
const config = require("./ts_build/src/config").default;
const blkCfg = config.blockchainExplorerOpts && config.blockchainExplorerOpts.blk && config.blockchainExplorerOpts.blk[key];
if (!blkCfg) {
  console.error("Missing blockchainExplorerOpts.blk." + key + " in BWS config");
  process.exit(1);
}
'

# 1. Internal Message Broker (127.0.0.1:3380 — never expose to host)
node ts_build/src/messagebroker/messagebroker.js &
BROKER_PID=$!
sleep 2

# 2. Blockchain Monitor scoped strictly to blk.<BLK_KEY>
# (Prevents _.merge(defaultConfig, bwsConfig) from connecting to BitPay public APIs for other coins.)
BWS_BLK_KEY="$BLK_KEY" node -e '
const key = process.env.BWS_BLK_KEY;
const config = require("./ts_build/src/config").default;
const { BlockchainMonitor } = require("./ts_build/src/lib/blockchainmonitor");
const logger = require("./ts_build/src/lib/logger").default;
const blkCfg = config.blockchainExplorerOpts && config.blockchainExplorerOpts.blk && config.blockchainExplorerOpts.blk[key];
if (!blkCfg) {
  console.error("Missing blockchainExplorerOpts.blk." + key + " in BWS config");
  process.exit(1);
}
const scoped = {
  ...config,
  blockchainExplorerOpts: {
    socketApiKey: config.blockchainExplorerOpts.socketApiKey,
    blk: { [key]: blkCfg }
  }
};
new BlockchainMonitor().start(scoped, err => {
  if (err) {
    console.error("bcmonitor error:", err);
    process.exit(1);
  }
  logger.info("Blockchain monitor started (blk." + key + " only)");
});
' &
MONITOR_PID=$!

# 3. BWS API server
node ts_build/src/bws.js &
BWS_PID=$!

# Supervise all 3 child processes: if any exits, tear down the rest and exit non-zero
while :; do
  if ! kill -0 "$BROKER_PID" 2>/dev/null; then
    wait "$BROKER_PID" || code=$?
    echo "messagebroker exited (code ${code:-0}); stopping container" >&2
    exit "${code:-1}"
  fi
  if ! kill -0 "$MONITOR_PID" 2>/dev/null; then
    wait "$MONITOR_PID" || code=$?
    echo "bcmonitor exited (code ${code:-0}); stopping container" >&2
    exit "${code:-1}"
  fi
  if ! kill -0 "$BWS_PID" 2>/dev/null; then
    wait "$BWS_PID" || code=$?
    echo "bws exited (code ${code:-0}); stopping container" >&2
    exit "${code:-1}"
  fi
  sleep 1
done
