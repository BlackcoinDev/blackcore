/* eslint-disable no-bitwise */
'use strict';

const should = require('chai').should();
const expect = require('chai').expect;
const sinon = require('sinon');
const bitcore = require('../..');
const taprootVectors = require('../data/blackcoind/bip341_wallet_vectors.json');
const blkBlocks = require('../data/blackcoind/blocks.json');
const MultiSigInput = require('../../lib/transaction/input/multisig');
const PublicKeyInput = require('../../lib/transaction/input/publickey');
const PublicKeyHashInput = require('../../lib/transaction/input/publickeyhash');
const MultiSigScriptHashInput = require('../../lib/transaction/input/multisigscripthash');
const TaprootInput = require('../../lib/transaction/input/taproot');
const ECDSA = require('../../lib/crypto/ecdsa');
const Schnorr = require('../../lib/crypto/schnorr');
const Signature = require('../../lib/crypto/signature');

const BN = bitcore.crypto.BN;
const Transaction = bitcore.Transaction;
const Input = bitcore.Transaction.Input;
const Output = bitcore.Transaction.Output;
const PrivateKey = bitcore.PrivateKey;
const Script = bitcore.Script;
const Interpreter = bitcore.Script.Interpreter;
const Address = bitcore.Address;
const Opcode = bitcore.Opcode;
const errors = bitcore.errors;

describe('Transaction', function() {

  it('should serialize and deserialize correctly a given transaction', function() {
    const transaction = new Transaction(tx_1_hex);
    transaction.uncheckedSerialize().should.equal(tx_1_hex);
  });

  it('should parse the version as a signed integer', function () {
    const transaction = Transaction('ffffffff000000000000ffffffff');
    transaction.version.should.equal(-1);
    transaction.nLockTime.should.equal(0xffffffff);
  });

  it('fails if an invalid parameter is passed to constructor', function() {
    expect(function() {
      return new Transaction(1);
    }).to.throw(errors.InvalidArgument);
  });

  const testScript = 'OP_DUP OP_HASH160 20 0x88d9931ea73d60eaf7e5671efc0552b912911f2a OP_EQUALVERIFY OP_CHECKSIG';
  const testScriptHex = '76a91488d9931ea73d60eaf7e5671efc0552b912911f2a88ac';
  const testPrevTx = 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458';
  const testAmount = 1020000;
  const testTransaction = new Transaction()
    .from({
      'txId': testPrevTx,
      'outputIndex': 0,
      'script': testScript,
      'satoshis': testAmount
    })
    .to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', testAmount - 10000);

  it('can serialize to a plain javascript object', function() {
    const object = testTransaction.toObject();
    object.inputs[0].output.satoshis.should.equal(testAmount);
    object.inputs[0].output.script.should.equal(testScriptHex);
    object.inputs[0].prevTxId.should.equal(testPrevTx);
    object.inputs[0].outputIndex.should.equal(0);
    object.outputs[0].satoshis.should.equal(testAmount - 10000);
  });

  it('will not accept NaN as an amount', function() {
    (function() {
      const stringTx = new Transaction().to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', NaN);
    }).should.throw('Amount is expected to be a positive integer');
  });

  it('returns the fee correctly', function() {
    testTransaction.getFee().should.equal(10000);
  });

  it('will return zero as the fee for a coinbase', function() {
    const coinbaseTransaction = new Transaction(blkBlocks.sample_txs.v1_coinbase.hex);
    coinbaseTransaction.isCoinbase().should.equal(true);
    coinbaseTransaction.getFee().should.equal(0);
    const modernCoinbase = new Transaction(blkBlocks.sample_txs.modern_coinbase.hex);
    modernCoinbase.isCoinbase().should.equal(true);
    modernCoinbase.getFee().should.equal(0);
  });

  it('serialize to Object roundtrip', function() {
    const a = testTransaction.toObject();
    const newTransaction = new Transaction(a);
    const b = newTransaction.toObject();
    a.should.deep.equal(b);
  });

  it('toObject/fromObject with signatures and custom fee', function() {
    const tx = new Transaction()
      .from(simpleUtxoWith100000Satoshis)
      .to([{ address: toAddress, satoshis: 50000 }])
      .fee(15000)
      .change(changeAddress)
      .sign(privateKey);

    const txData = JSON.stringify(tx);
    const tx2 = new Transaction(JSON.parse(txData));
    const txData2 = JSON.stringify(tx2);
    txData.should.equal(txData2);
  });

  it('toObject/fromObject with p2sh signatures and custom fee', function() {
    const tx = new Transaction()
      .from(p2shUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2)
      .to([{ address: toAddress, satoshis: 50000 }])
      .fee(15000)
      .change(changeAddress)
      .sign(p2shPrivateKey1)
      .sign(p2shPrivateKey2);

    const txData = JSON.stringify(tx);
    const tx2 = new Transaction(JSON.parse(txData));
    const tx2Data = JSON.stringify(tx2);
    txData.should.equal(tx2Data);
  });

  it('toObject/fromObject with p2wsh signatures and custom fee', function() {
    const tx = new Transaction()
      .from(p2wshUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2)
      .to([{ address: toAddress, satoshis: 50000 }])
      .fee(15000)
      .change(changeAddress)
      .sign(p2shPrivateKey1)
      .sign(p2shPrivateKey2);

    const txData = JSON.stringify(tx);
    const tx2 = new Transaction(JSON.parse(txData));
    const tx2Data = JSON.stringify(tx2);
    txData.should.equal(tx2Data);
  });

  it('fromObject with pay-to-public-key previous outputs', function() {
    const tx = bitcore.Transaction({
      hash: '0eef2897dc924f6a9060a240231ebe4e398ec4968026c521519d2767d6d8369d',
      version: 1,
      inputs: [
        {
          prevTxId: 'e30ac3db24ef28500f023775d8eb06ad8a26241690080260308208a4020012a4',
          outputIndex: 0,
          sequenceNumber: 4294967294,
          script: '473044022024dbcf41ccd4f3fe325bebb7a87d0bf359eefa03826482008e0fe7795586ad440220676f5f211ebbc311cfa631f14a8223a343cbadc6fa97d6d17f8d2531308b533201',
          scriptString: '71 0x3044022024dbcf41ccd4f3fe325bebb7a87d0bf359eefa03826482008e0fe7795586ad440220676f5f211ebbc311cfa631f14a8223a343cbadc6fa97d6d17f8d2531308b533201',
          output: {
            satoshis: 5000000000,
            script: '2103b1c65d65f1ff3fe145a4ede692460ae0606671d04e8449e99dd11c66ab55a7feac'
          }
        }
      ],
      outputs: [
        {
          satoshis: 3999999040,
          script: '76a914fa1e0abfb8d26e494375f47e04b4883c44dd44d988ac'
        },
        {
          satoshis: 1000000000,
          script: '76a9140b2f0a0c31bfe0406b0ccc1381fdbe311946dadc88ac'
        }
      ],
      nLockTime: 139
    });
    tx.inputs[0].should.be.instanceof(bitcore.Transaction.Input.PublicKey);
    tx.inputs[0].output.satoshis.should.equal(5000000000);
    tx.inputs[0].output.script.toHex().should.equal('2103b1c65d65f1ff3fe145a4ede692460ae0606671d04e8449e99dd11c66ab55a7feac');
  });

  it('toObject/fromObject with witness, signatures and custom fee', function() {
    const tx = new Transaction()
      .from(simpleWitnessUtxoWith1BTC)
      .to([{ address: toAddress, satoshis: 50000 }])
      .fee(15000)
      .change(changeAddress)
      .sign(privateKey);

    const txData = JSON.stringify(tx);
    const tx2 = new Transaction(JSON.parse(txData));
    const txData2 = JSON.stringify(tx2);
    txData.should.equal(txData2);
  });

  it('toObject/fromObject with nested witness, signatures and custom fee', function() {
    const tx = new Transaction()
      .from(simpleWrappedWitnessUtxoWith1BTC)
      .to([{ address: toAddress, satoshis: 50000 }])
      .fee(15000)
      .change(changeAddress)
      .sign(privateKey);

    const txData = JSON.stringify(tx);
    const tx2 = new Transaction(JSON.parse(txData));
    const txData2 = JSON.stringify(tx2);
    txData.should.equal(txData2);
  });

  it('constructor returns a shallow copy of another transaction', function() {
    const transaction = new Transaction(tx_1_hex);
    const copy = new Transaction(transaction);
    copy.uncheckedSerialize().should.equal(transaction.uncheckedSerialize());
  });

  it('should display correctly in console', function() {
    const transaction = new Transaction(tx_1_hex);
    transaction.inspect().should.equal('<Transaction: ' + tx_1_hex + '>');
  });

  it('standard hash of transaction should be decoded correctly', function() {
    const transaction = new Transaction(tx_1_hex);
    transaction.id.should.equal(tx_1_id);
  });

  it('serializes an empty transaction', function() {
    const transaction = new Transaction();
    transaction.setVersion(1);
    transaction.uncheckedSerialize().should.equal(tx_empty_hex);
  });

  it('serializes an empty transaction v2', function() {
    const transaction = new Transaction();
    transaction.uncheckedSerialize().should.equal(tx_empty_hexV2);
  });

  it('serializes and deserializes correctly', function() {
    const transaction = new Transaction(tx_1_hex);
    transaction.uncheckedSerialize().should.equal(tx_1_hex);
  });

  // testnet tx 2035ead4a9d0c8e2da1184924abc9034d26f2a7093371183ef12891623b235d1
  const taprootTx = '02000000000102c1d8527f83a3061536d394cf50c476c60e885986b047d0d553c59f7a703cab700100000000fdffffffb843817220dc08b9f008207b5ea2591c26ce0ad5b3f842b934d9f0635a252d630000000000fdffffff02a086010000000000225120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c6a720000000000001600141eadc6c059a0485e0f8cfff955be4f5a544f514d024730440220776ecbb80e66ada7fe379c93c790303a33c11e3e888e41c991bcdae7d7531487022022ff85dc93a45941b4941484c46b515a476a2f2ab4ccb7dfd243eaadeed05036012103e9f41161bafb6a4e54a9ad29a68cdb3194e4d98b784a1ebcafa0055eb7310c810247304402206b275c62d21aa152323cac83e037f660865ef2a3bc73cc208bdc275643291b6f0220257249964a0e42ced656f74247683b70249f0d65da50532a3d9a5c4df12a531401210332fe2e5317637bed2153bee395facec6a245b98831e5a5d8f7af091371e67264aa7f1f00';
  it('deserializes and serializes a taproot tx', function() {
    const tx = new Transaction(taprootTx);
    tx.should.exist;
    const script = new Script(tx.outputs[0]._scriptBuffer);
    const addy = script.toAddress('testnet');
    const addyString = addy.toString();
    addyString.should.equal('tblk1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxq855sya');
    const reserialized = tx.uncheckedSerialize();
    reserialized.should.equal(taprootTx);
  });

  // TODO: Migrate this into a test for inputs

  const privateKey = 'cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY';
  const private1 = '6ce7e97e317d2af16c33db0b9270ec047a91bff3eff8558afb5014afb2bb5976';
  const private2 = 'c9b26b0f771a0d2dad88a44de90f05f416b3b385ff1d989343005546a0032890';
  const public1 = new PrivateKey(private1).publicKey;
  const public2 = new PrivateKey(private2).publicKey;

  const fromAddress = 'mszYqVnqKoQx4jcTdJXxwKAissE3Jbrrc1';
  const witnessFromAddress = 'tblk1q3rvex84884sw4al9vu00cp2jhyffz8e2vsrkrw';
  const wrappedWitnessFromAddress = '2N2fk5hPbAPaMUs5No2kwy6xLdFL3CjUXMy';
  const simpleUtxoWith100000Satoshis = {
    address: fromAddress,
    txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
    outputIndex: 0,
    script: Script.buildPublicKeyHashOut(fromAddress).toString(),
    satoshis: 100000
  };

  const simpleUtxoWith1000000Satoshis = {
    address: fromAddress,
    txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
    outputIndex: 0,
    script: Script.buildPublicKeyHashOut(fromAddress).toString(),
    satoshis: 1000000
  };
  const anyoneCanSpendUTXO = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
  anyoneCanSpendUTXO.script = new Script().add('OP_TRUE');
  const toAddress = 'mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc';
  const changeAddress = 'mgBCJAsvzgT2qNNeXsoECg2uPKrUsZ76up';
  const changeAddressP2SH = '2N7T3TAetJrSCruQ39aNrJvYLhG1LJosujf';
  const changeAddressP2WPKH = 'tblk1q3rvex84884sw4al9vu00cp2jhyffz8e2vsrkrw';
  const changeAddressP2WSH = 'tblk1qk0jhwmn65dqmlp755a7cff40fnvzsnhzq290kezrfs9d308an3tqeyasmu';

  const simpleUtxoWith1BTC = {
    address: fromAddress,
    txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
    outputIndex: 1,
    script: Script.buildPublicKeyHashOut(fromAddress).toString(),
    satoshis: 1e8
  };

  const simpleWitnessUtxoWith1BTC = {
    address: witnessFromAddress,
    txId: '7e6b603779c8af58284566cf1b655395fffbefaf1c0a080d9aff43f0af05d873',
    outputIndex: 0,
    script: Script.fromAddress(witnessFromAddress).toString(),
    satoshis: 1e8
  };

  const simpleWrappedWitnessUtxoWith1BTC = {
    address: wrappedWitnessFromAddress,
    txId: '825153a4a5d0c7ffd1a89838113a7204e5e4fa79fbac28bab0ea56c575393ed7',
    outputIndex: 0,
    script: Script.fromAddress(wrappedWitnessFromAddress).toString(),
    satoshis: 1e8
  };

  const tenth = 1e7;
  const fourth = 25e6;
  const half = 5e7;

  const p2shPrivateKey1 = PrivateKey.fromWIF('cNuW8LX2oeQXfKKCGxajGvqwhCgBtacwTQqiCGHzzKfmpHGY4TE9');
  const p2shPublicKey1 = p2shPrivateKey1.toPublicKey();
  const p2shPrivateKey2 = PrivateKey.fromWIF('cTtLHt4mv6zuJytSnM7Vd6NLxyNauYLMxD818sBC8PJ1UPiVTRSs');
  const p2shPublicKey2 = p2shPrivateKey2.toPublicKey();
  const p2shPrivateKey3 = PrivateKey.fromWIF('cQFMZ5gP9CJtUZPc9X3yFae89qaiQLspnftyxxLGvVNvM6tS6mYY');
  const p2shPublicKey3 = p2shPrivateKey3.toPublicKey();

  const p2shAddress = Address.createMultisig([
    p2shPublicKey1,
    p2shPublicKey2,
    p2shPublicKey3
  ], 2, 'testnet');
  const p2shUtxoWith1BTC = {
    address: p2shAddress.toString(),
    txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
    outputIndex: 0,
    script: Script(p2shAddress).toString(),
    satoshis: 1e8
  };

  const p2wshAddress = Address.createMultisig([
    p2shPublicKey1,
    p2shPublicKey2,
    p2shPublicKey3
  ], 2, 'testnet', null, Address.PayToWitnessScriptHash);
  const p2wshUtxoWith1BTC = {
    address: p2wshAddress.toString(),
    txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
    outputIndex: 0,
    script: Script(p2wshAddress).toString(),
    satoshis: 1e8
  };

  it('handles anyone-can-spend utxo', function() {
    const transaction = new Transaction()
      .from(anyoneCanSpendUTXO)
      .to(toAddress, 50000);
    should.exist(transaction);
  });

  it('handles unsupported utxo in tx object', function() {
    const transaction = new Transaction();
    transaction.fromObject.bind(transaction, JSON.parse(unsupportedTxObj))
      .should.throw('Unsupported input script type: OP_1 OP_ADD OP_2 OP_EQUAL');
  });

  it('will error if object hash does not match transaction hash', function() {
    const tx = new Transaction(tx_1_hex);
    const txObj = tx.toObject();
    txObj.hash = 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458';
    (function() {
      const tx2 = new Transaction(txObj);
    }).should.throw('Hash in object does not match transaction hash');
  });

  describe('adding inputs', function() {

    it('adds just once one utxo', function() {
      const tx = new Transaction();
      tx.from(simpleUtxoWith1BTC);
      tx.from(simpleUtxoWith1BTC);
      tx.inputs.length.should.equal(1);
    });

    describe('isFullySigned', function() {
      it('works for normal p2pkh', function() {
        const transaction = new Transaction()
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 }])
          .change(changeAddress)
          .sign(privateKey);
        transaction.isFullySigned().should.equal(true);
      });
      it('works for normal p2wpkh', function() {
        const transaction = new Transaction()
          .from(simpleWitnessUtxoWith1BTC)
          .to([{ address: toAddress, satoshis: 50000 }])
          .change(changeAddress)
          .sign(privateKey);
        transaction.isFullySigned().should.equal(true);
      });
      it('works for wrapped p2wpkh', function() {
        const transaction = new Transaction()
          .from(simpleWrappedWitnessUtxoWith1BTC)
          .to([{ address: toAddress, satoshis: 50000 }])
          .change(changeAddress)
          .sign(privateKey);
        transaction.isFullySigned().should.equal(true);
      });
      it('fails when Inputs are not subclassed and isFullySigned is called', function() {
        const tx = new Transaction(tx_1_hex);
        expect(function() {
          return tx.isFullySigned();
        }).to.throw(errors.Transaction.UnableToVerifySignature);
      });
      it('fails when Inputs are not subclassed and verifySignature is called', function() {
        const tx = new Transaction(tx_1_hex);
        expect(function() {
          return tx.isValidSignature({
            inputIndex: 0
          });
        }).to.throw(errors.Transaction.UnableToVerifySignature);
      });
      it('passes result of input.isValidSignature', function() {
        const tx = new Transaction(tx_1_hex);
        tx.from(simpleUtxoWith1BTC);
        tx.inputs[0].isValidSignature = sinon.stub().returns(true);
        const sig = {
          inputIndex: 0
        };
        tx.isValidSignature(sig).should.equal(true);
      });
    });
  });

  describe('change address', function() {
    it('can calculate simply the output amount', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1000000Satoshis)
        .to(toAddress, 500000)
        .change(changeAddress)
        .sign(privateKey);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.equal(477400);
      transaction.outputs[1].script.toString()
        .should.equal(Script.fromAddress(changeAddress).toString());
      const actual = transaction.getChangeOutput().script.toString();
      const expected = Script.fromAddress(changeAddress).toString();
      actual.should.equal(expected);
    });
    it('accepts a P2SH address for change', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1000000Satoshis)
        .to(toAddress, 500000)
        .change(changeAddressP2SH)
        .sign(privateKey);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].script.isScriptHashOut().should.equal(true);
    });
    it('accepts a P2WPKH address for change', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1000000Satoshis)
        .to(toAddress, 500000)
        .change(changeAddressP2WPKH)
        .sign(privateKey);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].script.isWitnessPublicKeyHashOut().should.equal(true);
    });
    it('accepts a P2WSH address for change', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1000000Satoshis)
        .to(toAddress, 500000)
        .change(changeAddressP2WSH)
        .sign(privateKey);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].script.isWitnessScriptHashOut().should.equal(true);
    });
    it('can recalculate the change amount', function() {
      let transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 50000)
        .change(changeAddress)
        .fee(0)
        .sign(privateKey);

      transaction.getChangeOutput().satoshis.should.equal(50000);

      transaction = transaction
        .to(toAddress, 20000)
        .sign(privateKey);

      transaction.outputs.length.should.equal(3);
      transaction.outputs[2].satoshis.should.equal(30000);
      transaction.outputs[2].script.toString()
        .should.equal(Script.fromAddress(changeAddress).toString());
    });
    it('adds no fee if no change is available', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 99000)
        .sign(privateKey);
      transaction.outputs.length.should.equal(1);
    });
    it('adds no fee if no money is available', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 100000)
        .change(changeAddress)
        .sign(privateKey);
      transaction.outputs.length.should.equal(1);
    });
    it('adds no change if fee less than DUST_AMOUNT', function () {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 100000 - Transaction.DUST_AMOUNT)
        .change(changeAddress)
        .sign(privateKey);
      transaction.outputs.length.should.equal(1);
    });
    it('fee can be set up manually', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 70000)
        .fee(10000)
        .change(changeAddress)
        .sign(privateKey);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.equal(20000);
    });
    it('fee per kb can be set up manually', function() {
      const inputs = new Array(10).fill(0).map(function(_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 950000)
        .feePerKb(8000)
        .change(changeAddress)
        .sign(privateKey);
      transaction._estimateSize().should.be.within(1000, 1999);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.equal(37536);
    });
    it('fee per byte (low fee) can be set up manually', function () {
      const inputs = new Array(10).fill(0).map(function(_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 950000)
        .feePerByte(1)
        .change(changeAddress)
        .sign(privateKey);
      transaction._estimateSize().should.be.within(1000, 1999);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.be.within(48001, 49000);
    });
    it('fee per byte (high fee) can be set up manually', function () {
      const inputs = new Array(10).fill(0).map(function(_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 950000)
        .feePerByte(2)
        .change(changeAddress)
        .sign(privateKey);
      transaction._estimateSize().should.be.within(1000, 1999);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.be.within(46002, 48000);
    });
    it('fee per byte can be set up manually', function () {
      const inputs = new Array(10).fill(0).map(function(_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 950000)
        .feePerByte(13)
        .change(changeAddress)
        .sign(privateKey);
      transaction._estimateSize().should.be.within(1000, 1999);
      transaction.outputs.length.should.equal(2);
      transaction.outputs[1].satoshis.should.be.within(24013, 37000);
    });
    it('fee per byte not enough for change', function () {
      const inputs = new Array(10).fill(0).map(function(_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 999999)
        .feePerByte(1)
        .change(changeAddress)
        .sign(privateKey);
      transaction._estimateSize().should.be.within(1000, 1999);
      transaction.outputs.length.should.equal(1);
    });
    it('if satoshis are invalid', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 99999)
        .change(changeAddress)
        .sign(privateKey);
      transaction.outputs[0]._satoshis = 100;
      transaction.outputs[0]._satoshisBN = new BN(101, 10);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.InvalidSatoshis);
    });
    it('if fee is too small, fail serialization', function() {
      const transaction = new Transaction({ disableDustOutputs: true })
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 99999)
        .change(changeAddress)
        .sign(privateKey);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.FeeError.TooSmall);
    });
    it('on second call to sign, change is not recalculated', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 100000)
        .change(changeAddress)
        .sign(privateKey)
        .sign(privateKey);
      transaction.outputs.length.should.equal(1);
    });
    it('getFee() returns the difference between inputs and outputs if no change address set', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 1000);
      transaction.getFee().should.equal(99000);
    });
    it('should not under calculate fee', function () {
      const inputs = Array(10).fill(0).map(function (_, i) {
        const utxo = JSON.parse(JSON.stringify(simpleUtxoWith100000Satoshis));
        utxo.outputIndex = i;
        return utxo;
      });
      const feeRate = 1;
      const transaction = new Transaction()
        .from(inputs)
        .to(toAddress, 950000)
        .feePerByte(feeRate)
        .change(changeAddress)
        .sign(privateKey);
      // actual fee rate should never be *less* than the given
      //  fee rate and should only be over by 1% at most.
      (transaction.getFee() / transaction.size).should.be.within(feeRate * 1, feeRate * 1.01);
    });
  });

  describe('serialization', function() {
    it('stores the change address correctly', function() {
      const serialized = new Transaction()
        .change(changeAddress)
        .toObject();
      const deserialized = new Transaction(serialized);
      expect(deserialized._changeScript.toString()).to.equal(Script.fromAddress(changeAddress).toString());
      expect(deserialized.getChangeOutput()).to.equal(null);
    });
    it('can avoid checked serialize', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(fromAddress, 1);
      expect(function() {
        return transaction.serialize();
      }).to.throw();
      expect(function() {
        return transaction.serialize(true);
      }).to.not.throw();
    });
    it('stores the fee set by the user', function() {
      const fee = 1000000;
      const serialized = new Transaction()
        .fee(fee)
        .toObject();
      const deserialized = new Transaction(serialized);
      expect(deserialized._fee).to.equal(fee);
    });
  });

  describe('checked serialize', function() {
    it('fails if no change address was set', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, 1);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.ChangeAddressMissing);
    });
    it('fails if a high fee was set', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .change(changeAddress)
        .fee(50000000)
        .to(toAddress, 40000000);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.FeeError.TooLarge);
    });
    it('fails if a dust output is created', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, 545)
        .change(changeAddress)
        .sign(privateKey);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.DustOutputs);
    });
    it('doesn\'t fail if a dust output is not dust', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, 18200)
        .change(changeAddress)
        .sign(privateKey);
      expect(function() {
        return transaction.serialize();
      }).to.not.throw(errors.Transaction.DustOutputs);
    });
    it('doesn\'t fail if a dust output is an op_return', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .addData('not dust!')
        .change(changeAddress)
        .sign(privateKey);
      expect(function() {
        return transaction.serialize();
      }).to.not.throw(errors.Transaction.DustOutputs);
    });
    it('fails when outputs and fee don\'t add to total input', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, 99900000)
        .fee(99999)
        .sign(privateKey);
      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.FeeError.Different);
    });
    it('checks output amount before fee errors', function() {
      const transaction = new Transaction();
      transaction.from(simpleUtxoWith1BTC);
      transaction
        .to(toAddress, 10000000000000)
        .change(changeAddress)
        .fee(5);

      expect(function() {
        return transaction.serialize();
      }).to.throw(errors.Transaction.InvalidOutputAmountSum);
    });
    it('will throw fee error with disableMoreOutputThanInput enabled (but not triggered)', function() {
      const transaction = new Transaction();
      transaction.from(simpleUtxoWith1BTC);
      transaction
        .to(toAddress, 84000000)
        .change(changeAddress)
        .fee(16000000);

      expect(function() {
        return transaction.serialize({
          disableMoreOutputThanInput: true
        });
      }).to.throw(errors.Transaction.FeeError.TooLarge);
    });
    describe('skipping checks', function() {
      const buildSkipTest = function(builder, check, expectedError) {
        return function() {
          const transaction = new Transaction();
          transaction.from(simpleUtxoWith1BTC);
          builder(transaction);

          const options = {};
          options[check] = true;

          expect(function() {
            return transaction.serialize(options);
          }).not.to.throw();
          expect(function() {
            return transaction.serialize();
          }).to.throw(expectedError);
        };
      };
      it('can skip the check for too much fee', buildSkipTest(
        function(transaction) {
          return transaction
            .fee(50000000)
            .change(changeAddress)
            .sign(privateKey);
        }, 'disableLargeFees', errors.Transaction.FeeError.TooLarge
      ));
      it('can skip the check for a fee that is too small', buildSkipTest(
        function(transaction) {
          return transaction
            .fee(1)
            .change(changeAddress)
            .sign(privateKey);
        }, 'disableSmallFees', errors.Transaction.FeeError.TooSmall
      ));
      it('can skip the check that prevents dust outputs', buildSkipTest(
        function(transaction) {
          return transaction
            .to(toAddress, 100)
            .change(changeAddress)
            .sign(privateKey);
        }, 'disableDustOutputs', errors.Transaction.DustOutputs
      ));
      it('can skip the check that prevents unsigned outputs', buildSkipTest(
        function(transaction) {
          return transaction
            .to(toAddress, 20000)
            .change(changeAddress);
        }, 'disableIsFullySigned', errors.Transaction.MissingSignatures
      ));
      it('can skip the check that avoids spending more bitcoins than the inputs for a transaction', buildSkipTest(
        function(transaction) {
          return transaction
            .to(toAddress, 10000000000000)
            .change(changeAddress)
            .sign(privateKey);
        }, 'disableMoreOutputThanInput', errors.Transaction.InvalidOutputAmountSum
      ));
    });
  });

  describe('#verify', function() {

    it('not if _satoshis and _satoshisBN have different values', function() {
      const tx = new Transaction()
        .from({
          'txId': testPrevTx,
          'outputIndex': 0,
          'script': testScript,
          'satoshis': testAmount
        })
        .to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', testAmount - 10000);

      tx.outputs[0]._satoshis = 100;
      tx.outputs[0]._satoshisBN = new BN('fffffffffffffff', 16);
      const verify = tx.verify();
      verify.should.equal('transaction txout 0 satoshis is invalid');
    });

    it('not if _satoshis is negative', function() {
      const tx = new Transaction()
        .from({
          'txId': testPrevTx,
          'outputIndex': 0,
          'script': testScript,
          'satoshis': testAmount
        })
        .to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', testAmount - 10000);

      tx.outputs[0]._satoshis = -100;
      tx.outputs[0]._satoshisBN = new BN(-100, 10);
      const verify = tx.verify();
      verify.should.equal('transaction txout 0 satoshis is invalid');
    });

    it('not if transaction is greater than max block size', function() {

      const tx = new Transaction()
        .from({
          'txId': testPrevTx,
          'outputIndex': 0,
          'script': testScript,
          'satoshis': testAmount
        })
        .to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', testAmount - 10000);

      tx.toBuffer = sinon.stub().returns({
        length: 10000000
      });

      const verify = tx.verify();
      verify.should.equal('transaction over the maximum block size');

    });

    it('not if has null input (and not coinbase)', function() {

      const tx = new Transaction()
        .from({
          'txId': testPrevTx,
          'outputIndex': 0,
          'script': testScript,
          'satoshis': testAmount
        })
        .to('mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc', testAmount - 10000);

      tx.isCoinbase = sinon.stub().returns(false);
      tx.inputs[0].isNull = sinon.stub().returns(true);
      const verify = tx.verify();
      verify.should.equal('transaction input 0 has null input');

    });

  });

  describe('to and from JSON', function() {
    it('takes a string that is a valid JSON and deserializes from it', function() {
      const simple = new Transaction();
      expect(new Transaction(simple.toJSON()).uncheckedSerialize()).to.equal(simple.uncheckedSerialize());
      const complex = new Transaction()
        .from(simpleUtxoWith100000Satoshis)
        .to(toAddress, 50000)
        .change(changeAddress)
        .sign(privateKey);
      const cj = complex.toJSON();
      const ctx = new Transaction(cj);
      expect(ctx.uncheckedSerialize()).to.equal(complex.uncheckedSerialize());

    });
    it('serializes the `change` information', function() {
      const transaction = new Transaction();
      transaction.change(changeAddress);
      expect(transaction.toJSON().changeScript).to.equal(Script.fromAddress(changeAddress).toString());
      expect(new Transaction(transaction.toJSON()).uncheckedSerialize()).to.equal(transaction.uncheckedSerialize());
    });
    it('serializes correctly p2sh multisig signed tx', function() {
      const t = new Transaction(tx2hex);
      expect(t.toString()).to.equal(tx2hex);
      const r = new Transaction(t);
      expect(r.toString()).to.equal(tx2hex);
      const j = new Transaction(t.toObject());
      expect(j.toString()).to.equal(tx2hex);
    });
  });

  describe('serialization of inputs', function() {
    it('can serialize and deserialize a P2PKH input', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC);
      const deserialized = new Transaction(transaction.toObject());
      expect(deserialized.inputs[0] instanceof Transaction.Input.PublicKeyHash).to.equal(true);
    });
    it('can serialize and deserialize a P2SH input', function() {
      const transaction = new Transaction()
        .from({
          txId: '0000', // Not relevant
          outputIndex: 0,
          script: Script.buildMultisigOut([public1, public2], 2).toScriptHashOut(),
          satoshis: 10000
        }, [public1, public2], 2);
      const deserialized = new Transaction(transaction.toObject());
      expect(deserialized.inputs[0] instanceof Transaction.Input.MultiSigScriptHash).to.equal(true);
    });
    it('can serialize and deserialize a P2PWKH input', function() {
      const transaction = new Transaction()
        .from(simpleWitnessUtxoWith1BTC);
      const deserialized = new Transaction(transaction.toObject());
      expect(deserialized.inputs[0] instanceof Transaction.Input.PublicKeyHash).to.equal(true);
    });
    it('can serialize and deserialize a wrapped P2PWKH input', function() {
      const transaction = new Transaction()
        .from(simpleWrappedWitnessUtxoWith1BTC);
      const deserialized = new Transaction(transaction.toObject());
      expect(deserialized.inputs[0] instanceof Transaction.Input.PublicKeyHash).to.equal(true);
    });
    it('can serialize and deserialize a P2WSH input', function() {
      const transaction = new Transaction()
        .from({
          txId: '0000', // Not relevant
          outputIndex: 0,
          script: Script.buildWitnessMultisigOutFromScript(Script.buildMultisigOut([public1, public2], 2)),
          satoshis: 10000
        }, [public1, public2], 2);
      const deserialized = new Transaction(transaction.toObject());
      expect(deserialized.inputs[0] instanceof Transaction.Input.MultiSigScriptHash).to.equal(true);
    });
  });

  describe('checks on adding inputs', function() {
    let transaction = new Transaction();
    it('fails if no output script is provided', function() {
      expect(function() {
        transaction.addInput(new Transaction.Input());
      }).to.throw(errors.Transaction.NeedMoreInfo);
    });
    it('fails if no satoshi amount is provided', function() {
      const input = new Transaction.Input();
      expect(function() {
        transaction.addInput(input);
      }).to.throw(errors.Transaction.NeedMoreInfo);
      expect(function() {
        transaction.addInput(new Transaction.Input(), Script.empty());
      }).to.throw(errors.Transaction.NeedMoreInfo);
    });
    it('allows output and transaction to be feed as arguments', function() {
      expect(function() {
        transaction.addInput(new Transaction.Input(), Script.empty(), 0);
      }).to.not.throw();
    });
    it('does not allow a threshold number greater than the amount of public keys', function() {
      expect(function() {
        transaction = new Transaction();
        return transaction.from({
          txId: '0000000000000000000000000000000000000000000000000000000000000000',
          outputIndex: 0,
          script: Script(),
          satoshis: 10000
        }, [], 1);
      }).to.throw('Number of required signatures must be greater than the number of public keys');
    });
    it('will add an empty script if not supplied', function() {
      transaction = new Transaction();
      const outputScriptString = 'OP_2 21 0x038282263212c609d9ea2a6e3e172de238d8c39' +
        'cabd5ac1ca10646e23fd5f51508 21 0x038282263212c609d9ea2a6e3e172de23' +
        '8d8c39cabd5ac1ca10646e23fd5f51508 OP_2 OP_CHECKMULTISIG OP_EQUAL';
      transaction.addInput(new Transaction.Input({
        prevTxId: '0000000000000000000000000000000000000000000000000000000000000000',
        outputIndex: 0,
        script: new Script()
      }), outputScriptString, 10000);
      transaction.inputs[0].output.script.should.be.instanceof(bitcore.Script);
      transaction.inputs[0].output.script.toString().should.equal(outputScriptString);
    });
  });

  describe('removeInput and removeOutput', function() {
    it('can remove an input by index', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC);
      transaction.inputs.length.should.equal(1);
      transaction.inputAmount.should.equal(simpleUtxoWith1BTC.satoshis);
      transaction.removeInput(0);
      transaction.inputs.length.should.equal(0);
      transaction.inputAmount.should.equal(0);
    });
    it('can remove an input by transaction id', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC);
      transaction.inputs.length.should.equal(1);
      transaction.inputAmount.should.equal(simpleUtxoWith1BTC.satoshis);
      transaction.removeInput(simpleUtxoWith1BTC.txId, simpleUtxoWith1BTC.outputIndex);
      transaction.inputs.length.should.equal(0);
      transaction.inputAmount.should.equal(0);
    });
    it('fails if the index provided is invalid', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC);
      expect(function() {
        transaction.removeInput(2);
      }).to.throw(errors.Transaction.InvalidIndex);
    });
    it('an output can be removed by index', function() {
      const transaction = new Transaction()
        .to([
          { address: toAddress, satoshis: 40000000 },
          { address: toAddress, satoshis: 40000000 }
        ]);
      transaction.outputs.length.should.equal(2);
      transaction.outputAmount.should.equal(80000000);
      transaction.removeOutput(0);
      transaction.outputs.length.should.equal(1);
      transaction.outputAmount.should.equal(40000000);
    });
  });

  describe('handling the nLockTime', function() {
    const MILLIS_IN_SECOND = 1000;
    const timestamp = 1423504946;
    const blockHeight = 342734;
    const date = new Date(timestamp * MILLIS_IN_SECOND);
    it('handles a null locktime', function() {
      const transaction = new Transaction();
      expect(transaction.getLockTime()).to.equal(null);
    });
    it('handles a simple example', function() {
      const future = new Date(2025, 10, 30); // Sun Nov 30 2025
      const transaction = new Transaction()
        .lockUntilDate(future);
      transaction.nLockTime.should.equal(future.getTime() / 1000);
      transaction.getLockTime().should.deep.equal(future);
    });
    it('accepts a date instance', function() {
      const transaction = new Transaction()
        .lockUntilDate(date);
      transaction.nLockTime.should.equal(timestamp);
      transaction.getLockTime().should.deep.equal(date);
    });
    it('accepts a number instance with a timestamp', function() {
      const transaction = new Transaction()
        .lockUntilDate(timestamp);
      transaction.nLockTime.should.equal(timestamp);
      transaction.getLockTime().should.deep.equal(new Date(timestamp * 1000));
    });
    it('accepts a block height', function() {
      const transaction = new Transaction()
        .lockUntilBlockHeight(blockHeight);
      transaction.nLockTime.should.equal(blockHeight);
      transaction.getLockTime().should.deep.equal(blockHeight);
    });
    it('fails if the block height is too high', function() {
      expect(function() {
        return new Transaction().lockUntilBlockHeight(5e8);
      }).to.throw(errors.Transaction.BlockHeightTooHigh);
    });
    it('fails if the date is too early', function() {
      expect(function() {
        return new Transaction().lockUntilDate(1);
      }).to.throw(errors.Transaction.LockTimeTooEarly);
      expect(function() {
        return new Transaction().lockUntilDate(499999999);
      }).to.throw(errors.Transaction.LockTimeTooEarly);
    });
    it('fails if the block height is negative', function() {
      expect(function() {
        return new Transaction().lockUntilBlockHeight(-1);
      }).to.throw(errors.Transaction.NLockTimeOutOfRange);
    });
    it('has a non-max sequenceNumber for effective date locktime tx', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .lockUntilDate(date);
      transaction.inputs[0].sequenceNumber
        .should.equal(Transaction.Input.DEFAULT_LOCKTIME_SEQNUMBER);
    });
    it('has a non-max sequenceNumber for effective blockheight locktime tx', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .lockUntilBlockHeight(blockHeight);
      transaction.inputs[0].sequenceNumber
        .should.equal(Transaction.Input.DEFAULT_LOCKTIME_SEQNUMBER);
    });
    it('should serialize correctly for date locktime ', function() {
      const transaction= new Transaction()
        .from(simpleUtxoWith1BTC)
        .lockUntilDate(date);
      const serialized_tx = transaction.uncheckedSerialize();
      const copy = new Transaction(serialized_tx);
      serialized_tx.should.equal(copy.uncheckedSerialize());
      copy.inputs[0].sequenceNumber
        .should.equal(Transaction.Input.DEFAULT_LOCKTIME_SEQNUMBER);
    });
    it('should serialize correctly for a block height locktime', function() {
      const transaction= new Transaction()
        .from(simpleUtxoWith1BTC)
        .lockUntilBlockHeight(blockHeight);
      const serialized_tx = transaction.uncheckedSerialize();
      const copy = new Transaction(serialized_tx);
      serialized_tx.should.equal(copy.uncheckedSerialize());
      copy.inputs[0].sequenceNumber
        .should.equal(Transaction.Input.DEFAULT_LOCKTIME_SEQNUMBER);
    });
  });

  describe('inputAmount + outputAmount', function() {
    it('returns correct values for simple transaction', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, 40000000);
      transaction.inputAmount.should.equal(100000000);
      transaction.outputAmount.should.equal(40000000);
    });
    it('returns correct values for transaction with change', function() {
      const transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .change(changeAddress)
        .to(toAddress, 1000);
      transaction.inputAmount.should.equal(100000000);
      transaction.outputAmount.should.equal(99977400);
    });
    it('returns correct values for coinjoin transaction', function() {
      // see livenet tx c16467eea05f1f30d50ed6dbc06a38539d9bb15110e4b7dc6653046a3678a718
      const transaction = new Transaction(txCoinJoinHex);
      transaction.outputAmount.should.equal(4191290961);
      expect(function() {
        const ia = transaction.inputAmount;
      }).to.throw('No previous output information');
    });
  });

  describe('output ordering', function() {

    let transaction, out1, out2, out3, out4;

    beforeEach(function() {
      transaction = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to([
          { address: toAddress, satoshis: tenth },
          { address: toAddress, satoshis: fourth }
        ])
        .to(toAddress, half)
        .change(changeAddress);
      out1 = transaction.outputs[0];
      out2 = transaction.outputs[1];
      out3 = transaction.outputs[2];
      out4 = transaction.outputs[3];
    });

    it('allows the user to sort outputs according to a criteria', function() {
      const sorting = function(array) {
        return [array[3], array[2], array[1], array[0]];
      };
      transaction.sortOutputs(sorting);
      transaction.outputs[0].should.equal(out4);
      transaction.outputs[1].should.equal(out3);
      transaction.outputs[2].should.equal(out2);
      transaction.outputs[3].should.equal(out1);
    });

    it('allows the user to randomize the output order', function() {
      const random = sinon.stub(Math, 'random');
      random.onCall(0).returns(0.6);
      random.onCall(1).returns(0.9);
      random.onCall(2).returns(0.1);

      transaction._changeIndex.should.equal(3);
      transaction.shuffleOutputs();
      transaction.outputs[0].should.equal(out2);
      transaction.outputs[1].should.equal(out1);
      transaction.outputs[2].should.equal(out4);
      transaction.outputs[3].should.equal(out3);
      transaction._changeIndex.should.equal(2);

      Math.random.restore();
    });

    it('fails if the provided function does not work as expected', function() {
      const sorting = function(array) {
        return [array[0], array[1], array[2]];
      };
      expect(function() {
        transaction.sortOutputs(sorting);
      }).to.throw(errors.Transaction.InvalidSorting);
    });

    it('shuffle without change', function() {
      const tx = new Transaction(transaction.toObject()).to(toAddress, half);
      expect(tx.getChangeOutput()).to.be.null;
      expect(function() {
        tx.shuffleOutputs();
      }).to.not.throw(errors.Transaction.InvalidSorting);
    });
  });

  describe('clearOutputs', function() {

    it('removes all outputs and maintains the transaction in order', function() {
      const tx = new Transaction()
        .from(simpleUtxoWith1BTC)
        .to(toAddress, tenth)
        .to([
          { address: toAddress, satoshis: fourth },
          { address: toAddress, satoshis: half }
        ])
        .change(changeAddress);
      tx.clearOutputs();
      tx.outputs.length.should.equal(1);
      tx.to(toAddress, tenth);
      tx.outputs.length.should.equal(2);
      tx.outputs[0].satoshis.should.equal(10000000);
      tx.outputs[0].script.toAddress().toString().should.equal(toAddress);
      tx.outputs[1].satoshis.should.equal(89977400);
      tx.outputs[1].script.toAddress().toString().should.equal(changeAddress);
    });

  });

  describe('BIP69 Sorting', function() {

    it('sorts inputs correctly', function() {
      const from1 = {
        txId: '0000000000000000000000000000000000000000000000000000000000000000',
        outputIndex: 0,
        script: Script.buildPublicKeyHashOut(fromAddress).toString(),
        satoshis: 100000
      };
      const from2 = {
        txId: '0000000000000000000000000000000000000000000000000000000000000001',
        outputIndex: 0,
        script: Script.buildPublicKeyHashOut(fromAddress).toString(),
        satoshis: 100000
      };
      const from3 = {
        txId: '0000000000000000000000000000000000000000000000000000000000000001',
        outputIndex: 1,
        script: Script.buildPublicKeyHashOut(fromAddress).toString(),
        satoshis: 100000
      };
      const tx = new Transaction()
        .from(from3)
        .from(from2)
        .from(from1);
      tx.sort();
      tx.inputs[0].prevTxId.toString('hex').should.equal(from1.txId);
      tx.inputs[1].prevTxId.toString('hex').should.equal(from2.txId);
      tx.inputs[2].prevTxId.toString('hex').should.equal(from3.txId);
      tx.inputs[0].outputIndex.should.equal(from1.outputIndex);
      tx.inputs[1].outputIndex.should.equal(from2.outputIndex);
      tx.inputs[2].outputIndex.should.equal(from3.outputIndex);
    });

    it('sorts outputs correctly', function() {
      const tx = new Transaction()
        .addOutput(new Transaction.Output({
          script: new Script().add(Opcode(0)),
          satoshis: 2
        }))
        .addOutput(new Transaction.Output({
          script: new Script().add(Opcode(1)),
          satoshis: 2
        }))
        .addOutput(new Transaction.Output({
          script: new Script().add(Opcode(0)),
          satoshis: 1
        }));
      tx.sort();
      tx.outputs[0].satoshis.should.equal(1);
      tx.outputs[1].satoshis.should.equal(2);
      tx.outputs[2].satoshis.should.equal(2);
      tx.outputs[0].script.toString().should.equal('OP_0');
      tx.outputs[1].script.toString().should.equal('OP_0');
      tx.outputs[2].script.toString().should.equal('0x01');
    });

    describe('bitcoinjs fixtures', function() {

      const fixture = require('../data/bip69.json');

      // returns index-based order of sorted against original
      const getIndexOrder = function(original, sorted) {
        return sorted.map(function (value) {
          return original.indexOf(value);
        });
      };
      for (const inputSet of fixture.inputs) {
        it(inputSet.description, function() {
          const tx = new Transaction();
          inputSet.inputs = inputSet.inputs.map(function(input) {
            const inputMapOut = new Input({
              prevTxId: input.txId,
              outputIndex: input.vout,
              script: new Script(),
              output: new Output({ script: new Script(), satoshis: 0 })
            });
            inputMapOut.clearSignatures = function () {};
            return inputMapOut;
          });
          tx.inputs = inputSet.inputs;
          tx.sort();
          getIndexOrder(inputSet.inputs, tx.inputs).should.deep.equal(inputSet.expected);
        });
      }
      for (const outputSet of fixture.outputs) {
        it(outputSet.description, function() {
          const tx = new Transaction();
          outputSet.outputs = outputSet.outputs.map(function(output) {
            return new Output({
              script: new Script(output.script),
              satoshis: output.value
            });
          });
          tx.outputs = outputSet.outputs;
          tx.sort();
          getIndexOrder(outputSet.outputs, tx.outputs).should.deep.equal(outputSet.expected);
        });
      }

    });
  });

  describe('Replace-by-fee', function() {
    describe('#enableRBF', function() {
      it('only enable inputs not already enabled (0xffffffff)', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0x00000000;
        tx.enableRBF();
        tx.inputs[0].sequenceNumber.should.equal(0x00000000);
        tx.inputs[1].sequenceNumber.should.equal(0xfffffffd);
      });
      it('enable for inputs with 0xffffffff and 0xfffffffe', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0xffffffff;
        tx.inputs[1].sequenceNumber = 0xfffffffe;
        tx.enableRBF();
        tx.inputs[0].sequenceNumber.should.equal(0xfffffffd);
        tx.inputs[1].sequenceNumber.should.equal(0xfffffffd);
      });
    });
    describe('#isRBF', function() {
      it('enable and determine opt-in', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 }])
          .fee(15000)
          .change(changeAddress)
          .enableRBF()
          .sign(privateKey);
        tx.isRBF().should.equal(true);
      });
      it('determine opt-out with default sequence number', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.isRBF().should.equal(false);
      });
      it('determine opt-out with 0xfffffffe', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 + 1e8 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0xfffffffe;
        tx.inputs[1].sequenceNumber = 0xfffffffe;
        tx.isRBF().should.equal(false);
      });
      it('determine opt-out with 0xffffffff', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 + 1e8 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0xffffffff;
        tx.inputs[1].sequenceNumber = 0xffffffff;
        tx.isRBF().should.equal(false);
      });
      it('determine opt-in with 0xfffffffd (first input)', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 + 1e8 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0xfffffffd;
        tx.inputs[1].sequenceNumber = 0xffffffff;
        tx.isRBF().should.equal(true);
      });
      it('determine opt-in with 0xfffffffd (second input)', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleUtxoWith100000Satoshis)
          .to([{ address: toAddress, satoshis: 50000 + 1e8 }])
          .fee(15000)
          .change(changeAddress)
          .sign(privateKey);
        tx.inputs[0].sequenceNumber = 0xffffffff;
        tx.inputs[1].sequenceNumber = 0xfffffffd;
        tx.isRBF().should.equal(true);
      });
    });
  });

  describe('Segregated Witness (Blackcoin v2)', function() {
    it('identify as segwit transaction', function() {
      const version = Buffer.from('02000000', 'hex');
      const marker = Buffer.from('00', 'hex');
      const flag = Buffer.from('01', 'hex');
      const inputCount = Buffer.from('01', 'hex');
      const inputDummy = Buffer.from('2052cda8bc0c2cb743f154881fc85cb675527dcf2f7a5938241020c33341b3f70000000000ffffffff', 'hex');
      const outputCount = Buffer.from('00', 'hex');
      const witness = Buffer.from('01', 'hex');
      const witnessItems = Buffer.from('00', 'hex');
      const locktime = Buffer.from('00000000', 'hex');
      const txBuffer = Buffer.concat([version, marker, flag, inputCount, inputDummy, outputCount, witness, witnessItems, locktime]);
      const tx = bitcore.Transaction().fromBuffer(txBuffer);
      tx.version.should.equal(2);
      tx.hasWitnesses().should.equal(true);
    });

    it('correctly calculates hash and witnessHash for a v2 segwit transaction', function() {
      const txBuffer = Buffer.from('02000000000101b0e5caa7e37d4b8530c3e1071a36dd5e05d1065cf7224ddff42c69e3387689870000000000ffffffff017b911100000000001600144ff831574da8bef07f8bc97244a1666147b071570247304402203fcbcfddbd6ca3a90252610dd63f1be50b2d926b8d87c912da0a3e42bb03fba002202a90c8aad75da22b0549c72618b754114583e934c0b0d2ccd6c13fcd859ba4ed01210363f3f47f4555779de405eab8d0dc8c2a4f3e09f4171a3fa47c7a77715795319800000000', 'hex');
      const tx = bitcore.Transaction().fromBuffer(txBuffer);
      tx.hash.should.equal('8a21b6893a66db703d446614e2a3dbea6f6fc2666e0f8f0b57179e6cc83d167c');
      tx.witnessHash.should.equal('0cdab69448a2cb3e89b959585403e0c7a6fd07f4a76e1092a2acbec82ce8c3a8');
    });

    it('round trips nested witness p2sh (v2)', function() {
      const txBuffer = Buffer.from('020000000001010894bb2bbfd5249b1c55f7bc64352bb64894938bc6439f43f28a58bfa7c73205000000002322002077b16b966ee6a4b8a0901351221d279afd31d3f90df52a3fc53436ea9abde5b0ffffffff01010000000000000000030047304402200fa23efa9a8d6ae285cfc82f81e6c2196d14167553b10da1845abd2c9fe38dc502207a40a58ee5b739e902b275018dfa1bee0d608736ff4317b028fbc29391f4554f01475221037b8dc5861a0ef7b0a97b41d2d1e27186f019d4834dbc99f24952b6f5080f5cce21027152378182102b68b5fce42f9f365ec272c48afda6b0816e735c1dc4b96dd45a52ae00000000', 'hex');
      const tx = bitcore.Transaction().fromBuffer(txBuffer);
      tx.toBuffer().toString('hex').should.equal(txBuffer.toString('hex'));
    });

    describe('signing and verifying (v2)', function() {
      const publicKey = new PrivateKey(privateKey).publicKey;
      const privateKey1 = PrivateKey.fromWIF('cNuW8LX2oeQXfKKCGxajGvqwhCgBtacwTQqiCGHzzKfmpHGY4TE9');
      const publicKey1 = privateKey1.toPublicKey();
      const privateKey2 = PrivateKey.fromWIF('cTtLHt4mv6zuJytSnM7Vd6NLxyNauYLMxD818sBC8PJ1UPiVTRSs');
      const publicKey2 = privateKey2.toPublicKey();
      const witnessFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_WITNESS_PUBKEYTYPE;

      const address = Address.createMultisig([publicKey1], 1, 'testnet');
      const utxo = {
        address: address.toString(),
        txId: 'fbc2d0fb7fcca46338f6dc032958c1c0ebb05ffff1a3bac1ad76264be7394fc7',
        outputIndex: 1,
        script: Script.buildScriptHashOut(address).toHex(),
        satoshis: 1e8
      };
      const nestedAddress = Address.createMultisig([publicKey1], 1, 'testnet', true);
      const nestedUtxo = {
        address: nestedAddress.toString(),
        txId: '1d732950d99f821b8a8d11972ea56000b0666e4d31fa71861ffd80a83797dc61',
        outputIndex: 1,
        script: Script.buildScriptHashOut(nestedAddress).toHex(),
        satoshis: 1e8
      };
      const witnessAddress = Address.createMultisig([publicKey1], 1, 'testnet', false, Address.PayToWitnessScriptHash);
      const witnessUtxo = {
        address: witnessAddress.toString(),
        txId: '3766d6853e39d2b92cce8bb8e2e11dae33a33b2d352761d05411efb2556320f6',
        outputIndex: 0,
        script: Script.buildWitnessV0Out(witnessAddress).toHex(),
        satoshis: 1e8
      };
      const witnessMultiAddress = Address.createMultisig([publicKey1, publicKey2], 2, 'testnet', false, Address.PayToWitnessScriptHash);
      const witnessMultiUtxo = {
        address: witnessMultiAddress.toString(),
        txId: '3766d6853e39d2b92cce8bb8e2e11dae33a33b2d352761d05411efb2556320f6',
        outputIndex: 1,
        script: Script.buildWitnessV0Out(witnessMultiAddress).toHex(),
        satoshis: 1e8
      };

      function verifyRoundTrip(tx, utxos) {
        tx.version.should.equal(2);
        tx.isFullySigned().should.equal(true);
        tx.verify().should.equal(true);
        const reparsed = new Transaction(tx.toBuffer());
        reparsed.toBuffer().toString('hex').should.equal(tx.toBuffer().toString('hex'));
        utxos.forEach(function(u, i) {
          const spk = new Script(u.script);
          const interp = new Interpreter();
          interp.verify(reparsed.inputs[i].script, spk, reparsed, i, witnessFlags, reparsed.inputs[i].witnesses, u.satoshis).should.equal(true);
        });
      }

      it('signs and verifies nested p2sh witness program', function() {
        const tx = new Transaction()
          .from(nestedUtxo, [publicKey1], 1)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey1);
        tx.hasWitnesses().should.equal(true);
        verifyRoundTrip(tx, [nestedUtxo]);
      });

      it('signs and verifies p2wpkh witness program', function() {
        const tx = new Transaction()
          .from(simpleWitnessUtxoWith1BTC)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey);
        tx.hasWitnesses().should.equal(true);
        verifyRoundTrip(tx, [simpleWitnessUtxoWith1BTC]);
      });

      it('signs and verifies p2sh-wrapped-p2wpkh witness program', function() {
        const tx = new Transaction()
          .from(simpleWrappedWitnessUtxoWith1BTC)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey);
        tx.hasWitnesses().should.equal(true);
        verifyRoundTrip(tx, [simpleWrappedWitnessUtxoWith1BTC]);
      });

      it('signs and verifies p2wsh 1-of-1 and 2-of-2 multisig witness programs', function() {
        const tx1 = new Transaction()
          .from(witnessUtxo, [publicKey1], 1)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey1);
        verifyRoundTrip(tx1, [witnessUtxo]);

        const tx2 = new Transaction()
          .from(witnessMultiUtxo, [publicKey1, publicKey2], 2)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign([privateKey1, privateKey2]);
        verifyRoundTrip(tx2, [witnessMultiUtxo]);
      });

      it('signs and verifies mixed p2wsh, p2sh, and nested p2sh', function() {
        const tx = new Transaction()
          .from(witnessUtxo, [publicKey1], 1)
          .from(utxo, [publicKey1], 1)
          .from(nestedUtxo, [publicKey1], 1)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey1);
        verifyRoundTrip(tx, [witnessUtxo, utxo, nestedUtxo]);
      });

      it('signs and verifies mixed p2pkh, p2wpkh, and wrapped p2wpkh', function() {
        const tx = new Transaction()
          .from(simpleUtxoWith1BTC)
          .from(simpleWitnessUtxoWith1BTC)
          .from(simpleWrappedWitnessUtxoWith1BTC)
          .to([{ address: 'n3LsXgyStG2CkS2CnWZtDqxTfCnXB8PvD9', satoshis: 50000 }])
          .fee(150000)
          .change('mqWDcnW3jMzthB8qdB9SnFam6N96GDqM4W')
          .sign(privateKey);
        verifyRoundTrip(tx, [simpleUtxoWith1BTC, simpleWitnessUtxoWith1BTC, simpleWrappedWitnessUtxoWith1BTC]);
      });
    });
  });

  describe('Size calculation', function() {
    it('should correctly calculation the size for a non-segwit tx', function() {
      const t = new Transaction(blkBlocks.sample_txs.modern_user_tx.hex);
      t.size.should.equal(323);
      t.vsize.should.equal(323);
      t.weight.should.equal(1292);
    });

    it('should correctly calculation the size for a segwit tx', function() {
      const t = new Transaction('020000000001015f8aa587aba19d10a1f12cd67ea3065a6eafa009ccec529597c2021cbf96e5700000000000fdffffff0280a4bf070000000016001498b78eb72df917e39769e68e9390aed719704dc958963e22010000001600141ebe37ae991227a14811cb674bd7f0f93d96a25f024730440220346178b20de865664c3c82cdf2e6ec5774995dba6854f83d5fd5d5e96f255d2902206e088257e59593365ac33334e7f2d9600d2ea69923146bfea41b0692c1e55f720121039a973d562a9efd1a55b2d12fe966529df75f31e1892cc15892ba956d96dc4d1d71000000');
      t.size.should.equal(222);
      t.vsize.should.equal(141);
      t.weight.should.equal(561);
    });

    it('should correctly calculation the size for a segwit tx with a mix', function() {
      const t = new Transaction('02000000000104cdcdb3429edd6c3a35455c167fc94c7f942cbf6f43f72f295eb3221bff1709a41d00000017160014cbb96e3fff893ca4cc5b30b6140ba633e0684ce5ffffffffdcd8ce8c29596a4100f1092e9fd7ca8c76bd45f4ed3e0188d03daa26b4b57e330500000017160014cbb96e3fff893ca4cc5b30b6140ba633e0684ce5ffffffffde5c954662d037991eea5e4d8c40c2903bebc39128454e5cf22512f3aaff9b740100000000ffffffff127bdd6f71479358fde9548f8c8e41427cfc91793c37c595d7eb1f157d739c3d0300000017160014cbb96e3fff893ca4cc5b30b6140ba633e0684ce5ffffffff07b00400000000000017a9148824d50f1e006a193d42b3e8f1b0e11411580a2c872202000000000000225120c4c57de58f78d4cb47b0a9c60e59f1a160914bcd0a405d8f4e1f23955d126dc14691150000000000225120b2a66b5e9dc1fd44ef8313d4970d6233a2c4cc2d6e77e2a749d3f585dd664434ac8a00000000000017a914ea6b832a05c6ca578baa3836f3f25553d41068a587580200000000000017a9148824d50f1e006a193d42b3e8f1b0e11411580a2c87580200000000000017a9148824d50f1e006a193d42b3e8f1b0e11411580a2c87a7c30a000000000017a9148824d50f1e006a193d42b3e8f1b0e11411580a2c8702483045022100bf84301a15e8ff8c54a29bd3c020eaa1c0e709a7e3c15461a9def844797e54f302206e449429f665b9df45444ac49ae978ece2b5183f60757a6b72812b35054c03fb01210323dbb07eb97d1524cb43ae68abdea9816346e5bfe0873d3451bcb31d58be7d7502483045022100805d548559ab39d4bec4b5efdf624a62149fb1e3471a937f22219b4a49583183022039e56d63ad4edb39aca4477e5d59c7ea6f0e9e267116ce6e03e4024a15da907201210323dbb07eb97d1524cb43ae68abdea9816346e5bfe0873d3451bcb31d58be7d7501413179caa8aef69cc3f9afb4b60283c25a4b9184f800206c5cc1761a8f341d2d61d9bb52566e71f760b0d533ba88b0affc4009c44152485a10e32c839348455c42830247304402203b443cfd56c665bf9798d24e536bee9b69b2c9f7d3daab45a31ab3eb94d1cf8a0220585ae75835aba95d4f63141dba75c3f36a3996cd6c2c1167244326fcd345fd5201210323dbb07eb97d1524cb43ae68abdea9816346e5bfe0873d3451bcb31d58be7d7500000000');
      t.size.should.equal(881);
      t.vsize.should.equal(587);
      t.weight.should.equal(2348);
    });
  });

  describe('_estimateSize', function() {
    it('estimate an accurate size - non-segwit', function() {
      const t = new Transaction();
      t.from(simpleUtxoWith1BTC);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(privateKey);
      // 225, 225, 900
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - segwit', function() {
      const t = new Transaction();
      t.from(simpleWitnessUtxoWith1BTC);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(privateKey);
      // 229, 147, 586
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - wrapped segwit', function() {
      const t = new Transaction();
      t.from(simpleWrappedWitnessUtxoWith1BTC);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(privateKey);
      // 252, 170, 678
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - p2sh 2:2 multisig', function() {
      const t = new Transaction();
      t.from(p2shUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(p2shPrivateKey1);
      t.sign(p2shPrivateKey2);
      // 374, 374, 1496
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - p2sh 2:2 multisig', function() {
      const t = new Transaction();
      t.from(p2shUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(p2shPrivateKey1);
      t.sign(p2shPrivateKey2);
      // 374, 374, 1496
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - p2wsh multisig', function() {
      const t = new Transaction();
      t.from(p2wshUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      t.to(toAddress, 50000);
      t.change(changeAddress);
      t.feePerByte(1);
      t.sign(p2shPrivateKey1);
      t.sign(p2shPrivateKey2);
      // 374, 183, 731
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });

    it('estimate an accurate size - p2wsh multisig change', function() {
      const t = new Transaction();
      t.from(p2wshUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      t.to(toAddress, 50000);
      t.change(p2wshAddress);
      t.feePerByte(1);
      t.sign(p2shPrivateKey1);
      t.sign(p2shPrivateKey2);
      // 384, 192, 768
      t._estimateSize().should.be.gte(t.vsize);
      (t.getFee() / t.vsize).should.be.within(1, 1.01); // within 1% error
    });
  });

  describe('Taproot', function() {
    this.timeout(5000);
    for (let i = 0; i < taprootVectors.keyPathSpending.length; i++) {
      const vec = taprootVectors.keyPathSpending[i];
      it(`vector ${i}`, function() {
        Script;
        const tx = new Transaction(vec.given.rawUnsignedTx);
        const tf = new Transaction(vec.auxiliary.fullySignedTx);
        const t = new Transaction();
        t.nLockTime = tx.nLockTime;
        // t.lockUntilBlockHeight(tx.nLockTime)
        for (let j = 0; j < vec.given.utxosSpent.length; j++) {
          const utxo = new Transaction.UnspentOutput({
            satoshis: vec.given.utxosSpent[j].amountSats,
            script: vec.given.utxosSpent[j].scriptPubKey,
            txid: tx.inputs[j].prevTxId.toString('hex'),
            outputIndex: tx.inputs[j].outputIndex
          });
          t.from(utxo, null, null, { sequenceNumber: tx.inputs[j].sequenceNumber });
        }
        for (const output of tx.outputs) {
          t.addOutput(output);
        }
        for (const inputSpending of vec.inputSpending) {
          const {
            internalPrivkey,
            hashType,
            merkleRoot
          } = inputSpending.given;
          t.sign(internalPrivkey, hashType, null, merkleRoot);
        }
        // NOTE: t.isFullySigned() === false b/c priv keys are not given for non-taproot inputs
        // We'll add them below from the fully signed tx in the test vector
        for (let i = 0; i < t.inputs.length; i++) {
          const taprootSpending = vec.inputSpending.find(s => s.given.txinIndex == i);
          if (taprootSpending) {
            t.inputs[i].isFullySigned().should.equal(true);
            for (const witness of taprootSpending.expected.witness) {
              t.inputs[i].isValidSignature(t, {
                signature: {
                  toBuffer: () => Buffer.from(witness, 'hex'),
                  nhashtype: taprootSpending.given.hashType
                }
              }).should.equal(true);
            }
          } else {
            // non-taproot input
            // add the signatures given from the test vector
            if (tf.inputs[i].witnesses.length) {
              t.inputs[i].setWitnesses(tf.inputs[i].witnesses);
            } else {
              t.inputs[i].setScript(tf.inputs[i].script);
            }            
          }
        }
        t.isFullySigned().should.equal(true);
        t.hash.should.equal('fea03dc5c362e2ebd71f90960803aaa2cdbbc6cd536135f49980afedc19e3552');
        expect(t.serialize({ disableLargeFees: true })).to.exist;
      });
    }
  });

  describe('getSighash', function() {
    it('should get sighash for publickey input', function() {
      const utxo = {
        txid: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        vout: 0,
        satoshis: 1e8,
        script: Script.buildPublicKeyOut(p2shPublicKey1)
      };
      const t = new Transaction().from(utxo);
      (t.inputs[0] instanceof PublicKeyInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('78dd8216568d7bfe22e8126c56f3bb36dfc8077185009f7e830249ef87b8aa7d');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1); // No { endian: 'little' } since getSighash already does a reverse()
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for publickeyhash input', function() {
      const utxo = {
        address: p2shPublicKey1.toAddress('testnet', 'p2pkh'),
        txid: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        vout: 0,
        satoshis: 1e8,
        script: Script.buildPublicKeyHashOut(p2shPublicKey1)
      };
      const t = new Transaction().from(utxo);
      (t.inputs[0] instanceof PublicKeyHashInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('c77038c8e3e44ffda845d7305def2b68f6095504b8c08ef0c020ba032deea39f');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1); // No { endian: 'little' } since getSighash already does a reverse()
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for wrapped publickeyhash input', function() {
      const utxo = {
        address: p2shPublicKey1.toAddress('testnet', 'p2wpkh'),
        txid: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        vout: 0,
        satoshis: 1e8,
        script: Script.buildWitnessV0Out(p2shPublicKey1)
      };
      const t = new Transaction().from(utxo);
      (t.inputs[0] instanceof PublicKeyHashInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('eb9faf9f47446bc670e36b6fe44d7f6d6606d7d0d72d3d56b9e5b0b8b8a2265d');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1);
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for multisig input', function() {
      const utxo = {
        txid: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        vout: 0,
        satoshis: 1e8,
        script: Script.buildMultisigOut([p2shPublicKey1, p2shPublicKey2], 2)
      };
      const t = new Transaction().from(utxo, [p2shPublicKey1, p2shPublicKey2], 2);
      (t.inputs[0] instanceof MultiSigInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('22fdfb8270766439fed2ffbb13078586cedbdae46140e71556f29b6fa1b395aa');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1); // No { endian: 'little' } since getSighash already does a reverse()
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for multisigscripthash input', function() {
      const t = new Transaction().from(p2shUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      (t.inputs[0] instanceof MultiSigScriptHashInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('14c79f6344dafe5864a158e8c417bfcab1a96538b9f1cedf9a7eb86e999e9355');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1); // No { endian: 'little' } since getSighash already does a reverse()
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for witness multisigscripthash input', function() {
      const t = new Transaction().from(p2wshUtxoWith1BTC, [p2shPublicKey1, p2shPublicKey2, p2shPublicKey3], 2);
      (t.inputs[0] instanceof MultiSigScriptHashInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, p2shPublicKey1, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('7c4f1714eb02347ba27517d8fd583bbca4588e9220aa7f5ebcfff57c33f54b48');
      const manualSig = ECDSA.sign(sighash, p2shPrivateKey1);
      const autoSig = t.inputs[0].getSignatures(t, p2shPrivateKey1, 0)[0];
      manualSig.toString('hex').should.equal(autoSig.signature.toString());
    });

    it('should get sighash for taproot input', function() {
      const utxo = {
        address: p2shPublicKey1.toAddress('testnet', 'p2tr'),
        txid: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        vout: 0,
        satoshis: 1e8,
        script: Script.buildWitnessV1Out(p2shPublicKey1)
      };
      const t = new Transaction().from(utxo);
      (t.inputs[0] instanceof TaprootInput).should.equal(true);
      const sighash = t.inputs[0].getSighash(t, null, 0);
      should.exist(sighash);
      sighash.toString('hex').should.equal('570ec1d21f22b29a6c0df455ce5bc116381ce22eb95908a64e07dac81449e675');
      const tweakedPk = p2shPrivateKey1.createTapTweak().tweakedPrivKey;
      const manualSig = Schnorr.sign(tweakedPk, sighash);
      t.inputs[0].isValidSignature(t, { signature: Signature.fromSchnorr(manualSig) }).should.equal(true);
    });
  });

});


const tx_empty_hex = '0100000000000000000000000000';
const tx_empty_hexV2 = '02000000000000000000';
const tx_1_hex = '02000000015884e5db9de218238671572340b207ee85b628074e7e467096c267266baf77a4000000006a473044022013fa3089327b50263029265572ae1b022a91d10ac80eb4f32f291c914533670b02200d8a5ed5f62634a7e1a0dc9188a3cc460a986267ae4d58faf50c79105431327501210223078d2942df62c45621d209fab84ea9a7a23346201b7727b9b45a29c4e76f5effffffff0150690f00000000001976a9147821c0a3768aa9d1a37e16cf76002aef5373f1a888ac00000000';
const tx_1_id = '464a1b6fc32d9aa0879135f2d5da360062064b81d2d0224bba7445de1a2cdba8';
const tx2hex = '0200000001e07d8090f4d4e6fcba6a2819e805805517eb19e669e9d2f856b41d4277953d640000000091004730440220248bc60bb309dd0215fbde830b6371e3fdc55685d11daa9a3c43828892e26ce202205f10cd4011f3a43657260a211f6c4d1fa81b6b6bdd6577263ed097cc22f4e5b50147522102fa38420cec94843ba963684b771ba3ca7ce1728dc2c7e7cade0bf298324d6b942103f948a83c20b2e7228ca9f3b71a96c2f079d9c32164cd07f08fbfdb483427d2ee52aeffffffff01180fe200000000001976a914ccee7ce8e8b91ec0bc23e1cfb6324461429e6b0488ac00000000';
const unsupportedTxObj = '{"version":1,"inputs":[{"prevTxId":"a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458","outputIndex":0,"sequenceNumber":4294967295,"script":"OP_1","output":{"satoshis":1020000,"script":"OP_1 OP_ADD OP_2 OP_EQUAL"}}],"outputs":[{"satoshis":1010000,"script":"OP_DUP OP_HASH160 20 0x7821c0a3768aa9d1a37e16cf76002aef5373f1a8 OP_EQUALVERIFY OP_CHECKSIG"}],"nLockTime":0}';
const txCoinJoinHex = '0200000013440a4e2471a0afd66c9db54db7d414507981eb3db35970dadf722453f08bdc8d0c0000006a47304402200098a7f838ff267969971f5d9d4b2c1db11b8e39c81eebf3c8fe22dd7bf0018302203fa16f0aa3559752462c20ddd8a601620eb176b4511507d11a361a7bb595c57c01210343ead2c0e2303d880bf72dfc04fc9c20d921fc53949c471e22b3c68c0690b828ffffffff0295eef5ad85c9b6b91a3d77bce015065dc64dab526b2f27fbe56f51149bb67f100000006b483045022100c46d6226167e6023e5a058b1ae541c5ca4baf4a69afb65adbfce2cc276535a6a022006320fdc8a438009bbfebfe4ab63e415ee231456a0137d167ee2113677f8e3130121032e38a3e15bee5ef272eaf71033a054637f7b74a51882e659b0eacb8db3e417a9ffffffffee0a35737ab56a0fdb84172c985f1597cffeb33c1d8e4adf3b3b4cc6d430d9b50a0000006b483045022100d02737479b676a35a5572bfd027ef9713b2ef34c87aabe2a2939a448d06c0569022018b262f34191dd2dcf5cbf1ecae8126b35aeb4afcb0426922e1d3dfc86e4dc970121022056d76bd198504c05350c415a80900aaf1174ad95ef42105c2c7976c7094425ffffffffee0a35737ab56a0fdb84172c985f1597cffeb33c1d8e4adf3b3b4cc6d430d9b5100000006a47304402207f541994740dd1aff3dbf633b7d7681c5251f2aa1f48735370dd4694ebdb049802205f4c92f3c9d8e3e758b462a5e0487c471cf7e58757815200c869801403c5ed57012102778e7fe0fc66a2746a058bbe25029ee32bfbed75a6853455ffab7c2bf764f1aeffffffff0295eef5ad85c9b6b91a3d77bce015065dc64dab526b2f27fbe56f51149bb67f050000006a473044022050304b69e695bdba599379c52d872410ae5d78804d3f3c60fb887fd0d95f617b02205f0e27fd566849f7be7d1965219cd63484cc0f37b77b62be6fdbf48f5887ae01012103c8ac0d519ba794b2e3fe7b85717d48b8b47f0e6f94015d0cb8b2ca84bce93e22ffffffff490673d994be7c9be1a39c2d45b3c3738fde5e4b54af91740a442e1cde947114110000006b48304502210085f6b6285d30a5ea3ee6b6f0e73c39e5919d5254bc09ff57b11a7909a9f3f6b7022023ffc24406384c3ee574b836f57446980d5e79c1cd795136a2160782544037a9012103152a37a23618dcc6c41dbb0d003c027215c4ce467bffc29821e067d97fa052e7ffffffffc1365292b95156f7d68ad6dfa031910f3284d9d2e9c267670c5cfa7d97bae482010000006b483045022100e59095f9bbb1daeb04c8105f6f0cf123fcf59c80d319a0e2012326d12bb0e02702206d67b31b24ed60b3f3866755ce122abb09200f9bb331d7be214edfd74733bb830121026db18f5b27ce4e60417364ce35571096927339c6e1e9d0a9f489be6a4bc03252ffffffff0295eef5ad85c9b6b91a3d77bce015065dc64dab526b2f27fbe56f51149bb67f0d0000006b483045022100ec5f0ef35f931fa047bb0ada3f23476fded62d8f114fa547093d3b5fbabf6dbe0220127d6d28388ffeaf2a282ec5f6a7b1b7cc2cb8e35778c2f7c3be834f160f1ff8012102b38aca3954870b28403cae22139004e0756ae325208b3e692200e9ddc6e33b54ffffffff73675af13a01c64ee60339613debf81b9e1dd8d9a3515a25f947353459d3af3c0c0000006b483045022100ff17593d4bff4874aa556c5f8f649d4135ea26b37baf355e793f30303d7bfb9102200f51704d8faccbaa22f58488cb2bebe523e00a436ce4d58179d0570e55785daa0121022a0c75b75739d182076c16d3525e83b1bc7362bfa855959c0cd48e5005140166ffffffff73675af13a01c64ee60339613debf81b9e1dd8d9a3515a25f947353459d3af3c0e0000006b483045022100c7d5a379e2870d03a0f3a5bdd4054a653b29804913f8720380a448f4e1f19865022051501eae29ba44a13ddd3780bc97ac5ec86e881462d0e08d9cc4bd2b29bcc815012103abe21a9dc0e9f995e3c58d6c60971e6d54559afe222bca04c2b331f42b38c0f3ffffffff6f70aeaa54516863e16fa2082cb5471e0f66b4c7dac25d9da4969e70532f6da00d0000006b483045022100afbeaf9fe032fd77c4e46442b178bdc37c7d6409985caad2463b7ab28befccfd0220779783a9b898d94827ff210c9183ff66bfb56223b0e0118cbba66c48090a4f700121036385f64e18f00d6e56417aa33ad3243356cc5879342865ee06f3b2c17552fe7efffffffffae31df57ccb4216853c0f3cc5af1f8ad7a99fc8de6bc6d80e7b1c81f4baf1e4140000006a473044022076c7bb674a88d9c6581e9c26eac236f6dd9cb38b5ffa2a3860d8083a1751302e022033297ccaaab0a6425c2afbfb6525b75e6f27cd0c9f23202bea28f8fa8a7996b40121031066fb64bd605b8f9d07c45d0d5c42485325b9289213921736bf7b048dec1df3ffffffff909d6efb9e08780c8b8e0fccff74f3e21c5dd12d86dcf5cbea494e18bbb9995c120000006a47304402205c945293257a266f8d575020fa409c1ba28742ff3c6d66f33059675bd6ba676a02204ca582141345a161726bd4ec5f53a6d50b2afbb1aa811acbad44fd295d01948501210316a04c4b9dc5035bc9fc3ec386896dcba281366e8a8a67b4904e4e4307820f56ffffffff90ac0c55af47a073de7c3f98ac5a59cd10409a8069806c8afb9ebbbf0c232436020000006a47304402200e05f3a9db10a3936ede2f64844ebcbdeeef069f4fd7e34b18d66b185217d5e30220479b734d591ea6412ded39665463f0ae90b0b21028905dd8586f74b4eaa9d6980121030e9ba4601ae3c95ce90e01aaa33b2d0426d39940f278325023d9383350923477ffffffff3e2f391615f885e626f70940bc7daf71bcdc0a7c6bf5a5eaece5b2e08d10317c000000006b4830450221009b675247b064079c32b8e632e9ee8bd62b11b5c89f1e0b37068fe9be16ae9653022044bff9be38966d3eae77eb9adb46c20758bc106f91cd022400999226b3cd6064012103239b99cadf5350746d675d267966e9597b7f5dd5a6f0f829b7bc6e5802152abcffffffffe1ce8f7faf221c2bcab3aa74e6b1c77a73d1a5399a9d401ddb4b45dc1bdc4636090000006b483045022100a891ee2286649763b1ff45b5a3ef66ce037e86e11b559d15270e8a61cfa0365302200c1e7aa62080af45ba18c8345b5f37a94e661f6fb1d62fd2f3917aa2897ae4af012102fa6980f47e0fdc80fb94bed1afebec70eb5734308cd30f850042cd9ddf01aebcffffffffe1ce8f7faf221c2bcab3aa74e6b1c77a73d1a5399a9d401ddb4b45dc1bdc4636010000006a4730440220296dbfacd2d3f3bd4224a40b7685dad8d60292a38be994a0804bdd1d1e84edef022000f30139285e6da863bf6821d46b8799a582d453e696589233769ad9810c9f6a01210314936e7118052ac5c4ba2b44cb5b7b577346a5e6377b97291e1207cf5dae47afffffffff0295eef5ad85c9b6b91a3d77bce015065dc64dab526b2f27fbe56f51149bb67f120000006b483045022100b21b2413eb7de91cab6416efd2504b15a12b34c11e6906f44649827f9c343b4702205691ab43b72862ea0ef60279f03b77d364aa843cb8fcb16d736368e432d44698012103f520fb1a59111b3d294861d3ac498537216d4a71d25391d1b3538ccbd8b023f6ffffffff5a7eaeadd2570dd5b9189eb825d6b1876266940789ebb05deeeac954ab520d060c0000006b483045022100949c7c91ae9addf549d828ed51e0ef42255149e29293a34fb8f81dc194c2f4b902202612d2d6251ef13ed936597f979a26b38916ed844a1c3fded0b3b0ea18b54380012103eda1fa3051306238c35d83e8ff8f97aa724d175dede4c0783926c98f106fb194ffffffff15620f5723000000001976a91406595e074efdd41ef65b0c3dba3d69dd3c6e494b88ac58a3fb03000000001976a914b037b0650a691c56c1f98e274e9752e2157d970288ac18c0f702000000001976a914b68642906bca6bb6c883772f35caaeed9f7a1b7888ac83bd5723000000001976a9148729016d0c88ac01d110e7d75006811f283f119788ace41f3823000000001976a9147acd2478d13395a64a0b8eadb62d501c2b41a90c88ac31d50000000000001976a91400d2a28bc7a4486248fab573d72ef6db46f777ea88aca09c0306000000001976a914d43c27ffb4a76590c245cd55447550ffe99f346a88ac80412005000000001976a914997efabe5dce8a24d4a1f3c0f9236bf2f6a2087588ac99bb0000000000001976a914593f550a3f8afe8e90b7bae14f0f0b2c31c4826688ace2c71500000000001976a914ee85450df9ca44a4e330fd0b7d681ec6fbad6fb488acb0eb4a00000000001976a914e7a48c6f7079d95e1505b45f8307197e6191f13888acea015723000000001976a9149537e8f15a7f8ef2d9ff9c674da57a376cf4369b88ac2002c504000000001976a9141821265cd111aafae46ac62f60eed21d1544128388acb0c94f0e000000001976a914a7aef50f0868fe30389b02af4fae7dda0ec5e2e988ac40b3d509000000001976a9140f9ac28f8890318c50cffe1ec77c05afe5bb036888ac9f9d1f00000000001976a914e70288cab4379092b2d694809d555c79ae59223688ac52e85623000000001976a914a947ce2aca9c6e654e213376d8d35db9e36398d788ac21ae0000000000001976a914ff3bc00eac7ec252cd5fb3318a87ac2a86d229e188ace0737a09000000001976a9146189be3daa18cb1b1fa86859f7ed79cc5c8f2b3388acf051a707000000001976a914453b1289f3f8a0248d8d914d7ad3200c6be0d28888acc0189708000000001976a914a5e2e6e7b740cef68eb374313d53a7fab1a8a3cd88ac00000000';
