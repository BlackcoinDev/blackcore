# Networks

`@bitpay-labs/bitcore-lib-blk` supports only the three Blackcoin networks: `livenet` (alias `mainnet`), `testnet`, and `regtest` (alias `dev`). We do not register `testnet3`, `testnet4`, `testnet5`, or `signet`. We encourage the use of `Networks.livenet`, `Networks.testnet`, and `Networks.regtest` as constants (avoid deep-copying these objects).

The `Networks` namespace has a function `get(...)` that returns an instance of a `Network` or `undefined`. Its argument can be a network name/alias, a `Network` reference, or a version/magic value.

## Explicit network caveats

- **`testnet` and `regtest` share Base58 version bytes** (`pubkeyhash: 111`, `scripthash: 196`, `privatekey: 239`). Pass the network explicitly when importing Base58 addresses or WIFs for `regtest` (e.g., `new PrivateKey(wif, 'regtest')`, `PrivateKey.fromWIF(wif, 'regtest')`, `new Address(addr, 'regtest')`).
- **`livenet` and `regtest` share BIP32 version bytes** (`xpubkey: 0x0488b21e`, `xprivkey: 0x0488ade4`). Pass `'regtest'` explicitly to `new HDPrivateKey(arg, 'regtest')`, `HDPrivateKey.fromString(xprv, 'regtest')`, `new HDPublicKey(arg, 'regtest')`, and `HDPublicKey.fromString(xpub, 'regtest')` so derived addresses and WIFs stay on `regtest`.
- **Bech32 HRPs are distinct** across all three networks: `blk` (`livenet`), `tblk` (`testnet`), and `blrt` (`regtest`).

## Setting the Default Network

The default network is `Networks.livenet`. If your application only targets `testnet` or `regtest`, set `Networks.defaultNetwork = Networks.testnet` (or `Networks.regtest`).

## Network constants

Values in `lib/networks.js`:

```javascript
// livenet (alias: 'mainnet')
{
  name: 'livenet',
  alias: 'mainnet',
  pubkeyhash: 25,
  privatekey: 153,
  scripthash: 85,
  bech32prefix: 'blk',
  xpubkey: 0x0488b21e,
  xprivkey: 0x0488ade4,
  networkMagic: 0x70352205,
  port: 15714,
  dnsSeeds: [
    'dnsseed.blackcoin.nl',
    'dnsseed2.blackcoin.nl',
    'electrum1.blackcoin.nl',
    'electrum2.blackcoin.nl'
  ]
}

// testnet
{
  name: 'testnet',
  alias: 'testnet',
  pubkeyhash: 111,
  privatekey: 239,
  scripthash: 196,
  bech32prefix: 'tblk',
  xpubkey: 0x043587cf,
  xprivkey: 0x04358394,
  networkMagic: 0xcdf2c0ef,
  port: 25714,
  dnsSeeds: [
    'dnsseed.blackcoin.nl',
    'dnsseed2.blackcoin.nl',
    'electrum1.blackcoin.nl',
    'electrum2.blackcoin.nl'
  ]
}

// regtest (alias: 'dev')
{
  name: 'regtest',
  alias: 'dev',
  pubkeyhash: 111,
  privatekey: 239,
  scripthash: 196,
  bech32prefix: 'blrt',
  xpubkey: 0x0488b21e,
  xprivkey: 0x0488ade4,
  networkMagic: 0x70352206,
  port: 35714,
  dnsSeeds: []
}
```
