'use strict';

const chai = require('chai');
const expect = chai.expect;
const should = chai.should();

const bitcore = require('../..');
const BlockHeader = bitcore.BlockHeader;
const Hash = bitcore.crypto.Hash;
const BufferReader = bitcore.encoding.BufferReader;
const BufferWriter = bitcore.encoding.BufferWriter;

// Blackcoin genesis headers from blackcoin-more-284/src/kernel/chainparams.cpp
const MAINNET_GENESIS = {
  hash: '000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563',
  version: 1,
  prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
  merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
  time: 1393221600,
  bits: 0x1e0fffff,
  nonce: 164482,
  flags: 0
};

const TESTNET_GENESIS = {
  hash: '0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d',
  version: 1,
  prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
  merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
  time: 1393221600,
  bits: 0x1f00ffff,
  nonce: 216178,
  flags: 0
};

describe('BlockHeader (Blackcoin)', function() {
  it('throws on missing argument', function() {
    expect(function() {
      return new BlockHeader();
    }).to.throw('Unrecognized argument for BlockHeader');
  });

  it('computes Blackcoin mainnet genesis scrypt hash and validates PoW', function() {
    const bh = new BlockHeader(MAINNET_GENESIS);
    bh.hash.should.equal(MAINNET_GENESIS.hash);
    bh.id.should.equal(MAINNET_GENESIS.hash);
    bh.validProofOfWork().should.equal(true);
    bh.toBuffer().length.should.equal(80);
    bh.toRaw().length.should.equal(84);
  });

  it('computes Blackcoin testnet/regtest genesis scrypt hash and validates PoW', function() {
    const bh = new BlockHeader(TESTNET_GENESIS);
    bh.hash.should.equal(TESTNET_GENESIS.hash);
    bh.validProofOfWork().should.equal(true);
  });

  it('throws when object hash does not match computed hash', function() {
    expect(function() {
      return new BlockHeader({
        ...MAINNET_GENESIS,
        hash: TESTNET_GENESIS.hash
      });
    }).to.throw('Argument object hash property does not match block hash.');
  });

  it('uses double-SHA256 for nVersion > 6 and excludes nFlags from hash', function() {
    const bh = new BlockHeader({
      version: 7,
      prevHash: MAINNET_GENESIS.prevHash,
      merkleRoot: MAINNET_GENESIS.merkleRoot,
      time: 1700000000,
      bits: 0x1f00ffff,
      nonce: 123,
      flags: 1
    });
    const bhNoFlags = new BlockHeader({ ...bh.toObject(), flags: 0, hash: undefined });
    bh._getHash().equals(Hash.sha256sha256(bh.toBuffer())).should.equal(true);
    bh.hash.should.equal(bhNoFlags.hash);
    bh.toBuffer().length.should.equal(80);
    bh.toRaw().length.should.equal(84);
  });

  it('interprets version as signed int32le', function() {
    const hex = 'ffffffff' + '00'.repeat(64) + '010000000200000003000000';
    const bh = BlockHeader.fromBuffer(Buffer.from(hex, 'hex'));
    bh.version.should.equal(-1);
    bh.time.should.equal(1);
    bh.bits.should.equal(2);
    bh.nonce.should.equal(3);
  });

  it('round-trips disk (80B) and wire (84B with nFlags) formats', function() {
    const bh = new BlockHeader({ ...MAINNET_GENESIS, flags: 1 });
    const wire = bh.toRaw();
    const disk = bh.toBuffer();

    const fromWire = BlockHeader.fromRaw(wire);
    fromWire.flags.should.equal(1);
    fromWire.hash.should.equal(MAINNET_GENESIS.hash);

    const fromDisk = BlockHeader.fromBuffer(disk);
    fromDisk.flags.should.equal(0);
    fromDisk.hash.should.equal(MAINNET_GENESIS.hash);

    const bw = new BufferWriter();
    bh.toBufferWriter(bw, true);
    BlockHeader.fromRawBufferReader(new BufferReader(bw.concat())).flags.should.equal(1);
  });

  it('matches Blackcoin GetDifficulty() formula', function() {
    const bh = new BlockHeader(MAINNET_GENESIS);
    const diff = bh.getDifficulty();
    diff.should.be.a('number');
    expect(diff).to.be.closeTo(0x0000ffff / 0x000fffff / 256, 1e-12);
  });

  it('round-trips toObject/fromObject and inspect()', function() {
    const bh = new BlockHeader({ ...MAINNET_GENESIS, flags: 1 });
    const bh2 = BlockHeader.fromObject(bh.toObject());
    bh2.hash.should.equal(MAINNET_GENESIS.hash);
    bh2.flags.should.equal(1);
    should.exist(bh.inspect());
    bh.inspect().should.equal('<BlockHeader ' + MAINNET_GENESIS.hash + '>');
  });
});
