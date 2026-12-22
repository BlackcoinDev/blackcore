# Description
Crypto-RPC is a library that wraps other RPC libraries to create a normalized interface with RPCs.

# Usage

### Install
```sh
npm install @bitpay-labs/crypto-rpc
```

### Instantiation 

```javascript
import { CryptoRpc } from '@bitpay-labs/crypto-rpc';

const rpc = new CryptoRpc({
  chain: 'BTC',
  protocol: 'http',
  host: 'localhost',
  port: 8332,
  user: 'my-user',
  pass: 'my-password'
});
```

### Multiple Ways of Calling

```javascript
// Pass in the chain to the method to then call the chain's RPC instance
const tx = rpc.getTransaction({
  chain: 'BTC',
  txid: 'txid1'
});
```

OR

```javascript
// Gets the chain's specific RPC instance
const btc = rpc.get('BTC');
// Call the method on the instance
const tx = btc.getTransaction('txid1');
```

### Blackcoin (`BLK`)

Blackcoin uses `BlkRpc` (`bitcoind-rpc`) and supports `mainnet` (port `15715`), `testnet` (port `25715`), and `regtest` (port `35715`):

```javascript
const rpc = new CryptoRpc({
  chain: 'BLK',
  protocol: 'http',
  host: 'localhost',
  port: 35715,
  user: 'my-user',
  pass: 'my-password'
});

const blk = rpc.get('BLK');
const feeSatPerByte = await blk.estimateFee(); // getmempoolinfo -> minrelaytxfee -> getnetworkinfo.relayfee
const tx = await blk.getTransaction({ txid: 'txid1', detail: true }); // sets coinstake/reward/fee=0 for PoS coinstakes
```
