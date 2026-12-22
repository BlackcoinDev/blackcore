# Bitcore JavaScript Library for Blackcoin examples

```javascript
var bitcore = require('@bitpay-labs/bitcore-lib-blk');
```

## Generate a random address

```javascript
var privateKey = new bitcore.PrivateKey();

var address = privateKey.toAddress();
```

## Generate a address from a SHA256 hash

```javascript
var value = Buffer.from('correct horse battery staple');
var hash = bitcore.crypto.Hash.sha256(value);
var bn = bitcore.crypto.BN.fromBuffer(hash);

var address = new bitcore.PrivateKey(bn).toAddress();
```

## Import an address via WIF

```javascript
var wif = 'PnH4wsLGC8iVk3aLPSr4qxSkLF5vzhMmyJkFecy7Pw2oDazeAHST';

var address = new bitcore.PrivateKey(wif).toAddress(); // BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR
```

## Create a Transaction

```javascript
var privateKey = new bitcore.PrivateKey('PnH4wsLGC8iVk3aLPSr4qxSkLF5vzhMmyJkFecy7Pw2oDazeAHST');
var utxo = {
  "txId" : "115e8f72f39fad874cfab0deed11a80f24f967a84079fb56ddf53ea02e308986",
  "outputIndex" : 0,
  "address" : "BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR",
  "script" : "76a91452cf6b57e3ff7e7636a59fc0d27d498ae44d692988ac",
  "satoshis" : 100000
};

var transaction = new bitcore.Transaction()
  .from(utxo)
  .to('BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', 50000)
  .change('BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR')
  .fee(22600)
  .sign(privateKey);
```

## Sign a Blackcoin message

```javascript
var Message = bitcore.Message;

var privateKey = new bitcore.PrivateKey('PnH4wsLGC8iVk3aLPSr4qxSkLF5vzhMmyJkFecy7Pw2oDazeAHST');
var message = new Message('This is an example of a signed message.');

var signature = message.sign(privateKey);
```

## Verify a Blackcoin message

```javascript
var Message = bitcore.Message;

var address = 'BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR';
var signature = 'H9uUFT/yHVCgmVcc2a5yTAPTM2s/0YXD9ftjoY+UeAL5Sxl4GBpSbJ5J4XxqtUspSqIhVDqih4fOWrkz5rX/EHU=';

var verified = new Message('This is an example of a signed message.').verify(address, signature);
```

## Create an OP RETURN transaction

```javascript
var privateKey = new bitcore.PrivateKey('PnH4wsLGC8iVk3aLPSr4qxSkLF5vzhMmyJkFecy7Pw2oDazeAHST');
var utxo = {
  "txId" : "115e8f72f39fad874cfab0deed11a80f24f967a84079fb56ddf53ea02e308986",
  "outputIndex" : 0,
  "address" : "BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR",
  "script" : "76a91452cf6b57e3ff7e7636a59fc0d27d498ae44d692988ac",
  "satoshis" : 100000
};

var transaction = new bitcore.Transaction()
  .from(utxo)
  .addData('blackcoin rocks') // Up to 220 bytes payload (223-byte MAX_OP_RETURN_RELAY script)
  .change('BBzwWC5oiKTbZnBjkHA5U9UkyhW1nJZLyR')
  .sign(privateKey);
```

## Create a 2-of-3 multisig P2SH address

```javascript
var publicKeys = [
  '026477115981fe981a6918a6297d9803c4dc04f328f22041bedff886bbc2962e01',
  '02c96db2302d19b43d4c69368babace7854cc84eb9e061cde51cfa77ca4a22b8b9',
  '03c6103b3b83e4a24a0e33a4df246ef11772f9992663db0c35759a5e2ebf68d8e9'
];
var requiredSignatures = 2;

var address = new bitcore.Address(publicKeys, requiredSignatures);
```

## Spend from a 2-of-2 multisig P2SH address

```javascript
var privateKeys = [
  new bitcore.PrivateKey('cV83kKisF3RQSvXbUCm9ox3kaz5JjEUBWcx8tNydfGJcyeUxuH47', 'testnet'),
  new bitcore.PrivateKey('cNEnbfF2fcxmmCLWqMAaq6fxJvVkwMbyU3kCbpQznz4Z1j6TZDGb', 'testnet')
];
var publicKeys = privateKeys.map(bitcore.PublicKey);
var address = new bitcore.Address(publicKeys, 2, 'testnet'); // 2NDDcRg7YaJ5upC7yUget3fMWmbC8ntuMyp

var utxo = {
  "txId" : "153068cdd81b73ec9d8dcce27f2c77ddda12dee3db424bff5cafdbe9f01c1756",
  "outputIndex" : 0,
  "address" : address.toString(),
  "script" : new bitcore.Script(address).toHex(),
  "satoshis" : 100000
};

var transaction = new bitcore.Transaction()
  .from(utxo, publicKeys, 2)
  .to('mz87UrrTTSMvKdxn73DLejYTLzrAj53ERB', 50000)
  .change(address)
  .fee(30000)
  .sign(privateKeys);
```
