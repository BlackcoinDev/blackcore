# Bitcore JavaScript Library for Blackcoin

**A pure and powerful JavaScript library for Blackcoin (`@bitpay-labs/bitcore-lib-blk`).**

## Principles

Supports Blackcoin `livenet` (`mainnet`), `testnet`, and `regtest` networks, including Scrypt/SHA256d block headers, Proof-of-Stake `nFlags` + `vchBlockSig` wire/disk serialization, historical v1 (`nTime`) and v2 transactions, coinstake detection, per-script dust thresholds (`DUST_RELAY_TX_FEE = 100000` sat/kvB, `MAX_OP_RETURN_RELAY = 223`), SegWit, and Taproot.

## Get Started

From the `blackcore` monorepo root:
```sh
npm install --include=optional
npm run test:bitcore-lib-blk
```
`cd` into the package directory:
```sh
cd packages/bitcore-lib-blk
```

## Building the Browser Bundle

To build a bitcore-lib full bundle for the browser:

```sh
gulp browser
```

This will generate files named `bitcore-lib.js` and `bitcore-lib.min.js`.

## Running Tests

```sh
npm test
```

You can also run just the Node.js tests with `gulp test:node`, just the browser tests with `gulp test:browser` or create a test coverage report (you can open `coverage/lcov-report/index.html` to visualize it) with `gulp coverage`.

## Documentation 

### Addresses and Key Management

- [Addresses](docs/address.md)
- [Using Different Networks](docs/networks.md)
- [Private Keys](docs/privatekey.md) and [Public Keys](docs/publickey.md)
- [Hierarchically-derived Private and Public Keys](docs/hierarchical.md)

### Payment Handling

- [Using Different Units](docs/unit.md)
- [Acknowledging and Requesting Payments: Blackcoin URIs](docs/uri.md)
- [The Transaction Class](docs/transaction.md)
- [Unspent Transaction Output Class](docs/unspentoutput.md)

### Blackcoin Internals

- [Scripts](docs/script.md)
- [Block](docs/block.md)

### Extra

- [Crypto](docs/crypto.md)
- [Encoding](docs/encoding.md)

### Module Development

- [Browser Builds](docs/browser.md)

### Related Packages

- [Peer to Peer Networking](../bitcore-p2p)
- [Mnemonics](../bitcore-mnemonic)
- [Wallet Core](../crypto-wallet-core)
- [RPC Client](../crypto-rpc)
- [Node / Indexer](../bitcore-node)

## Examples

- [Generate a random address](docs/examples.md#generate-a-random-address)
- [Generate a address from a SHA256 hash](docs/examples.md#generate-a-address-from-a-sha256-hash)
- [Import an address via WIF](docs/examples.md#import-an-address-via-wif)
- [Create a Transaction](docs/examples.md#create-a-transaction)
- [Sign a Blackcoin message](docs/examples.md#sign-a-blackcoin-message)
- [Verify a Blackcoin message](docs/examples.md#verify-a-blackcoin-message)
- [Create an OP RETURN transaction](docs/examples.md#create-an-op-return-transaction)
- [Create a 2-of-3 multisig P2SH address](docs/examples.md#create-a-2-of-3-multisig-p2sh-address)
- [Spend from a 2-of-2 multisig P2SH address](docs/examples.md#spend-from-a-2-of-2-multisig-p2sh-address)

## Contributing

See [CONTRIBUTING.md](../../CONTRIBUTING.md) in the monorepo root for information about how to contribute.

## License

Code released under [the MIT license](https://github.com/BlackcoinDev/blackcore/blob/v11/LICENSE).

Copyright 2013-2022 BitPay, Inc. Bitcore is a trademark maintained by BitPay, Inc.
