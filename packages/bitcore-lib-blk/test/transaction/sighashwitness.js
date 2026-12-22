'use strict';

const chai = require('chai');
const expect = chai.expect;
chai.should();

const bitcore = require('../..');
const Hash = bitcore.crypto.Hash;
const Script = bitcore.Script;
const Signature = bitcore.crypto.Signature;
const Transaction = bitcore.Transaction;
const BufferWriter = bitcore.encoding.BufferWriter;
const SighashWitness = Transaction.SighashWitness;

const chainTxs = require('../data/blackcoind/chain_txs.json');

function buildBip143Expected(tx, inputIndex, scriptCodeWithLen, satoshisBuffer, includeNTime) {
  const prevoutsBw = new BufferWriter();
  const seqBw = new BufferWriter();
  tx.inputs.forEach((inp) => {
    prevoutsBw.writeReverse(inp.prevTxId);
    prevoutsBw.writeUInt32LE(inp.outputIndex);
    seqBw.writeUInt32LE(inp.sequenceNumber);
  });
  const outsBw = new BufferWriter();
  tx.outputs.forEach((out) => out.toBufferWriter(outsBw));

  const preimage = new BufferWriter();
  preimage.writeInt32LE(tx.version);
  if (includeNTime) {
    preimage.writeUInt32LE(tx.nTime >>> 0);
  }
  preimage.write(Hash.sha256sha256(prevoutsBw.toBuffer()));
  preimage.write(Hash.sha256sha256(seqBw.toBuffer()));
  preimage.writeReverse(tx.inputs[inputIndex].prevTxId);
  preimage.writeUInt32LE(tx.inputs[inputIndex].outputIndex);
  preimage.write(scriptCodeWithLen);
  preimage.write(satoshisBuffer);
  preimage.writeUInt32LE(tx.inputs[inputIndex].sequenceNumber);
  preimage.write(Hash.sha256sha256(outsBw.toBuffer()));
  preimage.writeUInt32LE(tx.nLockTime);
  preimage.writeUInt32LE(Signature.SIGHASH_ALL);
  return Hash.sha256sha256(preimage.toBuffer());
}

describe('Sighash Witness Program Version 0 (Blackcoin)', function() {
  it('computes v2 witness sighash matching the BIP-143 preimage without nTime', function() {
    const v2 = chainTxs.find((t) => t.version >= 2);
    expect(v2).to.exist;
    const tx = new Transaction(v2.hex);
    const rawScript = Script.fromBuffer(Buffer.from(v2.prevouts[0].scriptPubKeyHex, 'hex')).toBuffer();
    const scriptCode = new BufferWriter().writeVarintNum(rawScript.length).write(rawScript).toBuffer();
    const satoshisBuffer = new BufferWriter().writeUInt64LEBN(new bitcore.crypto.BN(v2.prevouts[0].satoshis)).toBuffer();

    const hash1 = SighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, scriptCode, satoshisBuffer);
    hash1.length.should.equal(32);

    // Changing nTime on a v2 tx must not affect witness sighash
    tx.nTime = 1700000000;
    const hash2 = SighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, scriptCode, satoshisBuffer);
    hash2.toString('hex').should.equal(hash1.toString('hex'));

    const expected = buildBip143Expected(tx, 0, scriptCode, satoshisBuffer, false);
    hash1.toString('hex').should.equal(expected.toString('hex'));
  });

  it('includes nTime immediately after version in witness sighash for historical v1 transactions', function() {
    const v1 = chainTxs.find((t) => t.version < 2);
    expect(v1).to.exist;
    const tx = new Transaction(v1.hex);
    const rawScript = Script.fromBuffer(Buffer.from(v1.prevouts[0].scriptPubKeyHex, 'hex')).toBuffer();
    const scriptCode = new BufferWriter().writeVarintNum(rawScript.length).write(rawScript).toBuffer();
    const satoshisBuffer = new BufferWriter().writeUInt64LEBN(new bitcore.crypto.BN(v1.prevouts[0].satoshis)).toBuffer();

    const hash1 = SighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, scriptCode, satoshisBuffer);
    tx.nTime = (tx.nTime + 1) >>> 0;
    const hash2 = SighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, scriptCode, satoshisBuffer);
    hash2.toString('hex').should.not.equal(hash1.toString('hex'));

    tx.nTime = v1.time;
    const expected = buildBip143Expected(tx, 0, scriptCode, satoshisBuffer, true);
    hash1.toString('hex').should.equal(expected.toString('hex'));
  });
});
