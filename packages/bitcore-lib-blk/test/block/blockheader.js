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

    // validProofOfWork() must use double-SHA256 (matching _getHash) for version > 6
    const maxTargetBits = 0x207fffff; // regtest easy target
    const validV7 = new BlockHeader({
      version: 7,
      prevHash: MAINNET_GENESIS.prevHash,
      merkleRoot: MAINNET_GENESIS.merkleRoot,
      time: 1700000000,
      bits: maxTargetBits,
      nonce: 1,
      flags: 0
    });
    // Confirm the test header distinguishes sha256d vs scrypt
    const shaHash = Hash.sha256sha256(validV7.toBuffer());
    const scryptHash = Hash.scrypt(validV7.toBuffer());
    shaHash.equals(scryptHash).should.equal(false);
    // Find a nonce where sha256d <= target (0x1f00ffff) or verify mismatch directly against target
    const target = validV7.getTargetDifficulty();
    const shaPow = new (bitcore.crypto.BN)(BufferReader(shaHash).readReverse().toString('hex'), 'hex');
    validV7.validProofOfWork().should.equal(shaPow.cmp(target) <= 0);

    // Mine a tiny v7 header where sha256d meets 0x2000ffff (fast ~1/256) and scrypt does not
    let nonce = 0;
    let foundPass = false;
    let foundFail = false;
    while ((!foundPass || !foundFail) && nonce < 20000) {
      const candidate = new BlockHeader({
        version: 7,
        prevHash: MAINNET_GENESIS.prevHash,
        merkleRoot: MAINNET_GENESIS.merkleRoot,
        time: 1700000000,
        bits: 0x200fffff,
        nonce,
        flags: 0
      });
      const candTarget = candidate.getTargetDifficulty();
      const sPow = new (bitcore.crypto.BN)(BufferReader(Hash.sha256sha256(candidate.toBuffer())).readReverse().toString('hex'), 'hex');
      const rPow = new (bitcore.crypto.BN)(BufferReader(Hash.scrypt(candidate.toBuffer())).readReverse().toString('hex'), 'hex');
      if (!foundPass && sPow.cmp(candTarget) <= 0 && rPow.cmp(candTarget) > 0) {
        candidate.validProofOfWork().should.equal(true);
        foundPass = true;
      }
      if (!foundFail && sPow.cmp(candTarget) > 0 && rPow.cmp(candTarget) <= 0) {
        candidate.validProofOfWork().should.equal(false);
        foundFail = true;
      }
      nonce++;
    }
    foundPass.should.equal(true);
    foundFail.should.equal(true);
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

  it('enforces Blackcoin FutureDrift (+15s mainnet/testnet, +24h regtest)', function() {
    const now = Math.round(Date.now() / 1000);
    const mk = time => new BlockHeader({ ...MAINNET_GENESIS, time, hash: undefined });

    expect(BlockHeader.Constants.MAX_TIME_OFFSET).to.equal(15);
    expect(mk(now + 10).validTimestamp()).to.equal(true);
    expect(mk(now + 120).validTimestamp()).to.equal(false);
    expect(mk(now + 120).validTimestamp('livenet')).to.equal(false);
    expect(mk(now + 120).validTimestamp('testnet')).to.equal(false);
    expect(mk(now + 120).validTimestamp('regtest')).to.equal(true);
    expect(mk(now + 24 * 60 * 60 + 120).validTimestamp('regtest')).to.equal(false);
  });
});
