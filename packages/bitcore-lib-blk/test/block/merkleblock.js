'use strict';

const should = require('chai').should();

const bitcore = require('../..');
const MerkleBlock = bitcore.MerkleBlock;
const BufferReader = bitcore.encoding.BufferReader;
const BufferWriter = bitcore.encoding.BufferWriter;
const Transaction = bitcore.Transaction;
const blocks = require('../data/blackcoind/blocks.json');

describe('MerkleBlock (Blackcoin)', function() {
  const proofs = blocks.merkleblock_proofs;
  const primary = proofs[0]; // mainnet_pos_modern_coinstake (h=6159690, 33 txs)
  let blockhex;
  let blockbuf;
  let blockJSON;
  let blockObject;

  before(function() {
    blockhex = primary.proofHex;
    blockbuf = Buffer.from(blockhex, 'hex');
    const parsed = MerkleBlock.fromBuffer(blockbuf);
    blockObject = parsed.toObject();
    blockJSON = JSON.stringify(blockObject);
  });

  describe('#constructor', function() {
    it('should make a new merkleblock from buffer', function() {
      const b = MerkleBlock(blockbuf);
      b.toBuffer().toString('hex').should.equal(blockhex);
    });

    it('should make a new merkleblock from object', function() {
      const b = MerkleBlock(blockObject);
      b.toObject().should.deep.equal(blockObject);
    });

    it('should make a new merkleblock from JSON', function() {
      const b = MerkleBlock(JSON.parse(blockJSON));
      JSON.stringify(b).should.equal(blockJSON);
    });

    it('should not make an empty block', function() {
      (function() {
        return new MerkleBlock();
      }).should.throw('Unrecognized argument for MerkleBlock');
    });
  });

  describe('#fromObject', function() {
    it('should set these known values', function() {
      const block = MerkleBlock.fromObject(JSON.parse(blockJSON));
      should.exist(block.header);
      should.exist(block.numTransactions);
      should.exist(block.hashes);
      should.exist(block.flags);
    });

    it('should set these known values without new', function() {
      const block = MerkleBlock(JSON.parse(blockJSON));
      should.exist(block.header);
      should.exist(block.numTransactions);
      should.exist(block.hashes);
      should.exist(block.flags);
    });

    it('accepts an object as argument', function() {
      const block = MerkleBlock(blockbuf);
      should.exist(MerkleBlock.fromObject(block.toObject()));
    });
  });

  describe('#toJSON', function() {
    it('should recover these known values', function() {
      const block = new MerkleBlock(JSON.parse(blockJSON));
      const b = JSON.parse(JSON.stringify(block));
      should.exist(block.header);
      should.exist(block.numTransactions);
      should.exist(block.hashes);
      should.exist(block.flags);
      should.exist(b.header);
      should.exist(b.numTransactions);
      should.exist(b.hashes);
      should.exist(b.flags);
    });
  });

  describe('#fromBuffer / #fromBufferReader / #toBuffer / #toBufferWriter', function() {
    it('round-trips from buffer', function() {
      const block = MerkleBlock.fromBuffer(blockbuf);
      block.toBuffer().toString('hex').should.equal(blockhex);
    });

    it('round-trips from BufferReader', function() {
      const block = MerkleBlock.fromBufferReader(BufferReader(blockbuf));
      block.toBuffer().toString('hex').should.equal(blockhex);
    });

    it('round-trips via toBufferWriter', function() {
      const block = MerkleBlock.fromBuffer(blockbuf);
      block.toBufferWriter().concat().toString('hex').should.equal(blockhex);
    });

    it('doesn\'t create a bufferWriter if one provided', function() {
      const writer = new BufferWriter();
      const block = MerkleBlock.fromBuffer(blockbuf);
      block.toBufferWriter(writer).should.equal(writer);
    });
  });

  describe('#validMerkleTree', function() {
    proofs.forEach(function(p) {
      it('validates real Blackcoin proof: ' + p.name, function() {
        const b = MerkleBlock.fromBuffer(Buffer.from(p.proofHex, 'hex'));
        b.header.hash.should.equal(p.blockHash);
        b.validMerkleTree().should.equal(true);
      });
    });

    it('should not validate merkleblocks with too many hashes', function() {
      const b = MerkleBlock(JSON.parse(blockJSON));
      let i = 0;
      while (i <= b.numTransactions) {
        b.hashes.push('bad' + i++);
      }
      b.validMerkleTree().should.equal(false);
    });

    it('should not validate merkleblocks with too few bit flags', function() {
      const b = MerkleBlock(JSON.parse(blockJSON));
      b.flags.pop();
      b.validMerkleTree().should.equal(false);
    });
  });

  describe('#filterdTxsHash', function() {
    proofs.forEach(function(p) {
      it('returns matched txids for ' + p.name, function() {
        const b = MerkleBlock.fromBuffer(Buffer.from(p.proofHex, 'hex'));
        const expectedInternal = p.txids.map((id) => Buffer.from(id, 'hex').reverse().toString('hex'));
        b.filterdTxsHash().should.deep.equal(expectedInternal);
      });
    });

    it('should fail with merkleblocks with too many hashes', function() {
      const b = MerkleBlock(JSON.parse(blockJSON));
      let i = 0;
      while (i <= b.numTransactions) {
        b.hashes.push('bad' + i++);
      }
      (function() {
        b.filterdTxsHash();
      }).should.throw('This MerkleBlock contain an invalid Merkle Tree');
    });

    it('should fail with merkleblocks with too few bit flags', function() {
      const b = MerkleBlock(JSON.parse(blockJSON));
      b.flags.pop();
      (function() {
        b.filterdTxsHash();
      }).should.throw('This MerkleBlock contain an invalid Merkle Tree');
    });
  });

  describe('#hasTransaction', function() {
    proofs.forEach(function(p) {
      it('finds matched txids and rejects absent txid for ' + p.name, function() {
        const b = MerkleBlock.fromBuffer(Buffer.from(p.proofHex, 'hex'));
        p.txids.forEach(function(txid) {
          const internalHex = Buffer.from(txid, 'hex').reverse().toString('hex');
          b.hasTransaction(internalHex).should.equal(true);
          b.hasTransaction(internalHex + 'abcd').should.equal(false);
        });
        const absentInternal = Buffer.from(p.absentTxid, 'hex').reverse().toString('hex');
        b.hasTransaction(absentInternal).should.equal(false);
      });
    });

    it('finds Transaction object and rejects absent Transaction object', function() {
      const b = MerkleBlock.fromBuffer(blockbuf);
      const presentTx = new Transaction().fromBuffer(Buffer.from(primary.txHexes[0], 'hex'));
      const absentTx = new Transaction().fromBuffer(Buffer.from(primary.absentTxHex, 'hex'));
      b.hasTransaction(presentTx).should.equal(true);
      b.hasTransaction(absentTx).should.equal(false);
    });
  });
});
