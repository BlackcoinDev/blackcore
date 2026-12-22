'use strict';

const chai = require('chai');
const expect = chai.expect;
chai.should();

const bitcore = require('../..');
const Block = bitcore.Block;
const Transaction = bitcore.Transaction;
const blocks = require('../data/blackcoind/blocks.json');
const chainTxs = require('../data/blackcoind/chain_txs.json');

describe('Transaction deserialization (Blackcoin)', function() {
  describe('real sample transactions (blocks.json)', function() {
    Object.entries(blocks.sample_txs).forEach(function([name, fixture]) {
      it('round-trips ' + name + ' (v' + fixture.version + ')', function() {
        const tx = new Transaction(fixture.hex);
        tx.id.should.equal(fixture.txid);
        tx.version.should.equal(fixture.version);
        if (fixture.version < 2) {
          tx.nTime.should.equal(fixture.time);
        } else {
          tx.nTime.should.equal(0);
        }
        tx.serialize(true).should.equal(fixture.hex);
      });
    });
  });

  describe('real chain transactions (chain_txs.json)', function() {
    chainTxs.forEach(function(fixture) {
      it('round-trips ' + fixture.name, function() {
        const tx = new Transaction(fixture.hex);
        tx.id.should.equal(fixture.txid);
        tx.version.should.equal(fixture.version);
        tx.nTime.should.equal(fixture.version < 2 ? fixture.time : 0);
        tx.isCoinstake().should.equal(fixture.isCoinstake);
        tx.serialize(true).should.equal(fixture.hex);
      });
    });
  });

  describe('all transactions inside real Blackcoin blocks', function() {
    ['mainnet_genesis', 'mainnet_pow_h1', 'mainnet_pos_v6', 'mainnet_pos_modern', 'mainnet_pos_2tx', 'testnet_genesis', 'testnet_pos_modern'].forEach(function(name) {
      it('round-trips every tx in ' + name, function() {
        const block = Block.fromBuffer(Buffer.from(blocks[name].raw, 'hex'));
        block.transactions.forEach(function(tx) {
          const hex = tx.serialize(true);
          const reparsed = new Transaction(hex);
          reparsed.id.should.equal(tx.id);
          reparsed.serialize(true).should.equal(hex);
        });
      });
    });
  });

  describe('invalid serialized transactions', function() {
    const invalidHexes = [
      { desc: 'truncated v1 header (missing nTime)', hex: '01000000' },
      { desc: 'truncated v2 header (missing vin count)', hex: '02000000' },
      { desc: 'truncated tx body', hex: blocks.sample_txs.modern_user_tx.hex.slice(0, 40) },
      { desc: 'truncated v1 tx body', hex: blocks.sample_txs.v1_coinstake.hex.slice(0, 32) }
    ];

    it('rejects empty buffer', function() {
      expect(function() {
        return new Transaction().fromBuffer(Buffer.alloc(0));
      }).to.throw();
    });

    invalidHexes.forEach(function(tc) {
      it('rejects ' + tc.desc, function() {
        expect(function() {
          return new Transaction(tc.hex);
        }).to.throw();
      });
    });
  });
});
