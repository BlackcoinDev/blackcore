'use strict';
/* jshint unused: false */

const should = require('chai').should();
const sinon = require('sinon');
const bitcore = require('../../..');

const Transaction = bitcore.Transaction;
const PrivateKey = bitcore.PrivateKey;
const Address = bitcore.Address;
const Script = bitcore.Script;
const Signature = bitcore.crypto.Signature;
const MultiSigInput = bitcore.Transaction.Input.MultiSig;

describe('MultiSigInput', function() {

  const privateKey1 = new PrivateKey('PdjudmSLxVo1GB4cxPhZjRQLCs4RCxrkranjmqyNHtBqoeJhmkLk');
  const privateKey2 = new PrivateKey('Pktc5cPwabT8XmcFNJdya6Kaby1jUhqQNeCXpmoHNYUgJRWwvS4s');
  const privateKey3 = new PrivateKey('PkhDp9AUdVfJvQKBd9miJXLctdQRXnpb84FmJpa26sCukEtaKRLy');
  const public1 = privateKey1.publicKey;
  const public2 = privateKey2.publicKey;
  const public3 = privateKey3.publicKey;
  const address = new Address('bF2rWiRVMyhU272HLxXbXik2gBdDCmJwTg');

  const output = {
    txId: '66e64ef8a3b384164b78453fa8c8194de9a473ba14f89485a0e433699daec140',
    outputIndex: 0,
    script: new Script('5221025c95ec627038e85b5688a9b3d84d28c5ebe66e8c8d697d498e20fe96e3b1ab1d2102cdddfc974d41a62f1f80081deee70592feb7d6e6cf6739d6592edbe7946720e72103c95924e02c240b5545089c69c6432447412b58be43fd671918bd184a5009834353ae'),
    satoshis: 1000000
  };
  it('sorts objects, hex strings, buffers, and mixed keys without mutating caller arrays', function() {
    const expected = [public2, public3, public1].map(key => key.toString());
    const representations = [
      [public1, public2, public3],
      expected,
      [public1, public2, public3].map(key => key.toBuffer()),
      [public1.toString(), public2, public3.toBuffer()]
    ];
    const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    for (const keys of representations) {
      for (const permutation of permutations) {
        const pubkeys = permutation.map(index => keys[index]);
        const original = [...pubkeys];
        const input = new MultiSigInput({ output, script: Script.empty() }, pubkeys, 2);
        input.publicKeys.map(key => key.toString('hex')).should.deep.equal(expected);
        pubkeys.should.deep.equal(original);
      }
    }
  });
  it('orders Buffer keys by their bytes rather than decoded text', function() {
    const first = Buffer.from('02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5', 'hex');
    const second = Buffer.from('02d7924d4f7d43ea965a465ae3095ff41131e5946f3c85f79e44adbcf8e27e080e', 'hex');
    const pubkeys = [first, second];
    const outputData = { script: Script.buildMultisigOut(pubkeys, 2), satoshis: 1000000 };
    const input = new MultiSigInput({ output: outputData, script: Script.empty() }, pubkeys, 2);
    input.publicKeys.should.deep.equal([first, second]);
    pubkeys.should.deep.equal([first, second]);
  });
  it('can count missing signatures', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];

    input.countSignatures().should.equal(0);

    transaction.sign(privateKey1);
    input.countSignatures().should.equal(1);
    input.countMissingSignatures().should.equal(1);
    input.isFullySigned().should.equal(false);

    transaction.sign(privateKey2);
    input.countSignatures().should.equal(2);
    input.countMissingSignatures().should.equal(0);
    input.isFullySigned().should.equal(true);
  });
  it('can count missing signatures, signed with key 3 and 1', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];

    input.countSignatures().should.equal(0);

    transaction.sign(privateKey3);
    input.countSignatures().should.equal(1);
    input.countMissingSignatures().should.equal(1);
    input.isFullySigned().should.equal(false);

    transaction.sign(privateKey1);
    input.countSignatures().should.equal(2);
    input.countMissingSignatures().should.equal(0);
    input.isFullySigned().should.equal(true);
  });
  it('returns a list of public keys with missing signatures', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];

    const missingPublicKeys = input.publicKeysWithoutSignature().map(publicKey => publicKey.toString());
    missingPublicKeys.should.have.members([
      public1.toString(),
      public2.toString(),
      public3.toString()
    ]);
    missingPublicKeys.should.have.length(3);

    transaction.sign(privateKey1);
    const missingAfterSign = input.publicKeysWithoutSignature().map(publicKey => publicKey.toString());
    missingAfterSign.should.have.members([
      public2.toString(),
      public3.toString()
    ]);
    missingAfterSign.should.have.length(2);
  });
  it('can clear all signatures', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000)
      .sign(privateKey1)
      .sign(privateKey2);

    const input = transaction.inputs[0];
    input.isFullySigned().should.equal(true);
    input.clearSignatures();
    input.isFullySigned().should.equal(false);
  });
  it('can estimate how heavy is the output going to be', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];
    input._estimateSize().should.equal(187);
  });
  it('uses SIGHASH_ALL by default', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];
    const sigs = input.getSignatures(transaction, privateKey1, 0);
    sigs[0].sigtype.should.equal(Signature.SIGHASH_ALL);
  });
  it('roundtrips to/from object', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000)
      .sign(privateKey1);
    const input = transaction.inputs[0];
    const roundtrip = new MultiSigInput(input.toObject());
    roundtrip.toObject().should.deep.equal(input.toObject());
  });
  it('roundtrips to/from object when not signed', function() {
    const transaction = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000);
    const input = transaction.inputs[0];
    const roundtrip = new MultiSigInput(input.toObject());
    roundtrip.toObject().should.deep.equal(input.toObject());
  });
  it('can parse list of signature buffers, from TX signed with key 1 and 2', function() {
    const signed = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000)
      .sign([privateKey1, privateKey2]);
    const transaction = new Transaction(signed.uncheckedSerialize());

    const inputObj = transaction.inputs[0].toObject();
    inputObj.output = output;
    transaction.inputs[0] = new Transaction.Input(inputObj);

    inputObj.signatures = MultiSigInput.normalizeSignatures(
      transaction,
      transaction.inputs[0],
      0,
      transaction.inputs[0].script.chunks.slice(1).map(function(s) { return s.buf; }),
      [public1, public2, public3]
    );

    transaction.inputs[0] = new MultiSigInput(inputObj, [public1, public2, public3], 2);

    transaction.inputs[0].signatures[0].publicKey.should.deep.equal(public1);
    transaction.inputs[0].signatures[1].publicKey.should.deep.equal(public2);
    should.equal(transaction.inputs[0].signatures[2], undefined);
    transaction.inputs[0].isValidSignature(transaction, transaction.inputs[0].signatures[0]).should.be.true;
    transaction.inputs[0].isValidSignature(transaction, transaction.inputs[0].signatures[1]).should.be.true;
  });
  it('can parse list of signature buffers, from TX signed with key 3 and 1', function() {
    const signed = new Transaction()
      .from(output, [public1, public2, public3], 2)
      .to(address, 1000000)
      .sign([privateKey3, privateKey1]);
    const transaction = new Transaction(signed.uncheckedSerialize());

    const inputObj = transaction.inputs[0].toObject();
    inputObj.output = output;
    transaction.inputs[0] = new Transaction.Input(inputObj);

    inputObj.signatures = MultiSigInput.normalizeSignatures(
      transaction,
      transaction.inputs[0],
      0,
      transaction.inputs[0].script.chunks.slice(1).map(function(s) { return s.buf; }),
      [public1, public2, public3]
    );

    transaction.inputs[0] = new MultiSigInput(inputObj, [public1, public2, public3], 2);

    transaction.inputs[0].signatures[0].publicKey.should.deep.equal(public1);
    should.equal(transaction.inputs[0].signatures[1], undefined);
    transaction.inputs[0].signatures[2].publicKey.should.deep.equal(public3);
    transaction.inputs[0].isValidSignature(transaction, transaction.inputs[0].signatures[0]).should.be.true;
    transaction.inputs[0].isValidSignature(transaction, transaction.inputs[0].signatures[2]).should.be.true;
  });

  // Hermes (React Native) and Node 18 lack Array.prototype.toSorted.
  describe('without Array.prototype.toSorted', function() {
    const sandbox = sinon.createSandbox();

    beforeEach(() => {
      sandbox.stub(Array.prototype, 'toSorted').throws(new TypeError('toSorted is not a function'));
    });

    afterEach(() => {
      sandbox.restore();
    });

    it('sorts the public keys and signs', function() {
      const transaction = new Transaction()
        .from(output, [public1, public2, public3], 2)
        .to(address, 1000000)
        .sign(privateKey1)
        .sign(privateKey2);
      const input = transaction.inputs[0];
      input.publicKeys.map(key => key.toString()).should.deep.equal([public2, public3, public1].map(key => key.toString()));
      input.isFullySigned().should.equal(true);
    });
  });
});
