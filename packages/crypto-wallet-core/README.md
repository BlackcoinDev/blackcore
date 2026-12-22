# Crypto Wallet Core

**A coin-agnostic wallet library for creating transactions, signing, and address derivation.**

## Blackcoin (`BLK`) Support

Includes `@bitpay-labs/bitcore-lib-blk` (`BitcoreLibBlk`), `BlkDeriver` (SLIP-0044 `m/44'/10'/` on `mainnet`/`livenet`, `m/44'/1'/` on `testnet`/`regtest`), `BLKTxProvider` (always v2 transactions, default `100 sat/B` fee-rate coin selection; multisig/P2WSH creation is caller-managed), `BlkValidation` (`blackcoin:` URIs and strict network/HRP checks), and `BlkMessage` (`'BlackCoin Signed Message:\n'`).

## Contributing

See [CONTRIBUTING.md](https://github.com/bitpay/bitcore/blob/master/CONTRIBUTING.md) on the main bitcore repo for information about how to contribute.

## License

Code released under [the MIT license](https://github.com/bitpay/bitcore/blob/master/LICENSE).

Copyright 2013-2025 BitPay, Inc. Bitcore is a trademark maintained by BitPay, Inc.