'use strict';

const chai = require('chai');
const expect = chai.expect;
chai.should();

const bitcore = require('../..');
const ECDSA = bitcore.crypto.ECDSA;
const PublicKey = bitcore.PublicKey;
const Script = bitcore.Script;
const Signature = bitcore.crypto.Signature;
const Transaction = bitcore.Transaction;
const sighash = Transaction.sighash;

const chainTxs = require('../data/blackcoind/chain_txs.json');

describe('sighash (Blackcoin real chain vectors)', function() {
  chainTxs.forEach(function(fixture) {
    it('verifies real on-chain sighash for ' + fixture.name, function() {
      const txbuf = Buffer.from(fixture.hex, 'hex');
      const tx = new Transaction(txbuf);

      // Must be isomorphic
      tx.uncheckedSerialize().should.equal(fixture.hex);
      tx.id.should.equal(fixture.txid);

      let verifiedInputs = 0;
      tx.inputs.forEach(function(input, nin) {
        const prev = fixture.prevouts[nin];
        const subscript = Script.fromBuffer(Buffer.from(prev.scriptPubKeyHex, 'hex'));

        if (prev.type === 'pubkeyhash') {
          const chunks = input.script.chunks;
          chunks.length.should.equal(2);
          const sigbuf = chunks[0].buf;
          const pubbuf = chunks[1].buf;
          const nhashtype = sigbuf[sigbuf.length - 1];
          const sig = Signature.fromTxFormat(sigbuf);
          sig.nhashtype = nhashtype;
          const pubkey = PublicKey.fromBuffer(pubbuf);
          sighash.verify(tx, sig, pubkey, nin, subscript).should.equal(true);
          verifiedInputs++;
        } else if (prev.type === 'pubkey') {
          const chunks = input.script.chunks;
          chunks.length.should.equal(1);
          const sigbuf = chunks[0].buf;
          const nhashtype = sigbuf[sigbuf.length - 1];
          const sig = Signature.fromTxFormat(sigbuf);
          sig.nhashtype = nhashtype;
          const pubkey = PublicKey.fromBuffer(subscript.chunks[0].buf);
          sighash.verify(tx, sig, pubkey, nin, subscript).should.equal(true);
          verifiedInputs++;
        }
      });

      expect(verifiedInputs).to.be.above(0);
    });
  });

  it('includes nTime in legacy sighash for v1 transactions (and not twice)', function() {
    const v1 = chainTxs.find((t) => t.version < 2 && t.prevouts.some((p) => p.type === 'pubkeyhash'));
    expect(v1).to.exist;

    const tx = new Transaction(v1.hex);
    const nin = v1.prevouts.findIndex((p) => p.type === 'pubkeyhash');
    const subscript = Script.fromBuffer(Buffer.from(v1.prevouts[nin].scriptPubKeyHex, 'hex'));
    const sigbuf = tx.inputs[nin].script.chunks[0].buf;
    const nhashtype = sigbuf[sigbuf.length - 1];

    const h1 = sighash.sighash(tx, nhashtype, nin, subscript);
    tx.nTime = (tx.nTime + 1) >>> 0;
    const h2 = sighash.sighash(tx, nhashtype, nin, subscript);
    h2.toString('hex').should.not.equal(h1.toString('hex'));
  });

  it('ignores nTime in sighash for v2 transactions', function() {
    const v2 = chainTxs.find((t) => t.version >= 2 && t.prevouts.some((p) => p.type === 'pubkeyhash'));
    expect(v2).to.exist;

    const tx = new Transaction(v2.hex);
    const nin = v2.prevouts.findIndex((p) => p.type === 'pubkeyhash');
    const subscript = Script.fromBuffer(Buffer.from(v2.prevouts[nin].scriptPubKeyHex, 'hex'));
    const sigbuf = tx.inputs[nin].script.chunks[0].buf;
    const nhashtype = sigbuf[sigbuf.length - 1];

    const h1 = sighash.sighash(tx, nhashtype, nin, subscript);
    tx.nTime = 1700000000;
    const h2 = sighash.sighash(tx, nhashtype, nin, subscript);
    h2.toString('hex').should.equal(h1.toString('hex'));
  });
});
