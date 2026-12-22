# Blackcoin Block

A `Block` instance represents a block on the Blackcoin network (PoW or PoS). It supports both **disk format** (RPC `getblock [hash, 0]`, no `nFlags`) and **wire format** (P2P `block` message with `SER_POSMARKER` `nFlags`), and always preserves the trailing variable-length `blockSig` (`vchBlockSig`).

```javascript
// Disk format (no nFlags, e.g. from RPC getblock [hash, 0])
var diskBlock = Block.fromBuffer(buf); // or new Block(buf)

// Wire format (includes 4-byte nFlags before tx count)
var wireBlock = Block.fromRaw(rawBuf);
var roundTrippedRaw = wireBlock.toRaw();

// Verify that transactions match the header merkle root
assert(diskBlock.validMerkleRoot());

assert(diskBlock.header);       // BlockHeader instance
assert(diskBlock.transactions); // Array of Transaction instances
assert(diskBlock.blockSig);     // Buffer (vchBlockSig; empty for PoW blocks)
```

## Block Header

Each `Block` contains a `BlockHeader` (which can also be instantiated separately).

- `toBuffer()` always emits the **80-byte disk header** (without `nFlags`).
- `toRaw()` emits the **84-byte wire header** (with 4-byte `nFlags`, bit 0 = `BLOCK_PROOF_OF_STAKE`).
- Hashing uses **raw little-endian Scrypt** (`scrypt(header80, header80, 1024, 1, 1, 32)`) for `version <= 6`, and **double-SHA256** of the 80-byte header for `version > 6`. `nFlags` is never hashed.

```javascript
assert(block.header.version);
assert(block.header.prevHash);
assert(block.header.merkleRoot);
assert(block.header.time);
assert(block.header.bits);
assert(block.header.nonce);
assert(block.header.flags !== undefined);
```

## Transactions

The set of transactions in a block is an array of [Transaction](transaction.md) instances:

```javascript
for (var i = 0; i < block.transactions.length; i++) {
  var transaction = block.transactions[i];
  if (transaction.isCoinstake()) {
    // PoS coinstake transaction (typically index 1)
  }
}
```

Historical v1 transactions (`(version | 0) < 2`) include a 4-byte `nTime` field immediately after `version`. New transactions created by `bitcore-lib-blk` always default to v2 (no `nTime`).
