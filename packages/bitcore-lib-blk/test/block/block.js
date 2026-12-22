'use strict';

const chai = require('chai');
const expect = chai.expect;
const should = chai.should();

const bitcore = require('../..');
const Address = bitcore.Address;
const Block = bitcore.Block;
const Networks = bitcore.Networks;
const Script = bitcore.Script;
const Transaction = bitcore.Transaction;

// Build Blackcoin genesis block verbatim from blackcoin-more-284/src/kernel/chainparams.cpp:39-70
function buildBlackcoinGenesis(bits, nonce) {
  const coinbase = new Transaction();
  coinbase.version = 1;
  coinbase.nTime = 1393221600;
  coinbase.uncheckedAddInput(new Transaction.Input({
    prevTxId: '0000000000000000000000000000000000000000000000000000000000000000',
    outputIndex: 0xffffffff,
    script: new Script(Buffer.from('00012a24323020466562203230313420426974636f696e2041544d7320636f6d6520746f20555341', 'hex'))
  }));
  coinbase.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));

  return new Block({
    header: {
      version: 1,
      prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
      merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
      time: 1393221600,
      bits,
      nonce,
      flags: 0
    },
    transactions: [coinbase],
    blockSig: Buffer.alloc(0)
  });
}

describe('Block (Blackcoin)', function() {
  it('reproduces Blackcoin mainnet genesis hash, merkle root, and disk round-trip', function() {
    const genesis = buildBlackcoinGenesis(0x1e0fffff, 164482);
    genesis.hash.should.equal('000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563');
    genesis.validMerkleRoot().should.equal(true);
    genesis.transactions[0].nTime.should.equal(1393221600);
    genesis.transactions[0].isCoinbase().should.equal(true);
    genesis.blockSig.length.should.equal(0);

    const parsed = Block.fromBuffer(genesis.toBuffer());
    parsed.hash.should.equal(genesis.hash);
    parsed.validMerkleRoot().should.equal(true);
    parsed.transactions[0].nTime.should.equal(1393221600);
  });

  it('reproduces Blackcoin testnet/regtest genesis hash and merkle root', function() {
    const genesis = buildBlackcoinGenesis(0x1f00ffff, 216178);
    genesis.hash.should.equal('0000724595fb3b9609d441cbfb9577615c292abf07d996d3edabc48de843642d');
    genesis.validMerkleRoot().should.equal(true);
  });

  it('exposes Block.prototype.fromRaw/toRaw markers for bitcore-p2p', function() {
    should.exist(Block.prototype.fromRaw);
    should.exist(Block.prototype.toRaw);
    expect(typeof Block.fromRaw).to.equal('function');
  });

  it('round-trips a PoS-shaped block in both disk and wire formats with nFlags and vchBlockSig', function() {
    const coinbase = new Transaction();
    coinbase.version = 2;
    coinbase.uncheckedAddInput(new Transaction.Input({
      prevTxId: '00'.repeat(32),
      outputIndex: 0xffffffff,
      script: Script.empty()
    }));
    coinbase.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));

    const coinstake = new Transaction();
    coinstake.version = 2;
    coinstake.uncheckedAddInput(new Transaction.Input({
      prevTxId: 'aa'.repeat(32),
      outputIndex: 0,
      script: Script.empty()
    }));
    coinstake.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
    coinstake.addOutput(new Transaction.Output({
      satoshis: 150000000,
      script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x12), Networks.livenet))
    }));

    const blockSig = Buffer.from('30440220deadbeef', 'hex');
    const block = new Block({
      header: {
        version: 7,
        prevHash: '000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563',
        merkleRoot: '00'.repeat(32),
        time: 1700000000,
        bits: 0x1f00ffff,
        nonce: 0,
        flags: 1 // CBlockIndex::BLOCK_PROOF_OF_STAKE
      },
      transactions: [coinbase, coinstake],
      blockSig
    });

    const disk = block.toBuffer();
    const wire = block.toRaw();
    wire.length.should.equal(disk.length + 4);

    const fromDisk = Block.fromBuffer(disk);
    fromDisk.header.flags.should.equal(0);
    fromDisk.blockSig.equals(blockSig).should.equal(true);
    fromDisk.transactions[1].isCoinstake().should.equal(true);

    const fromWire = Block.fromRaw(wire);
    fromWire.header.flags.should.equal(1);
    fromWire.blockSig.equals(blockSig).should.equal(true);
    fromWire.transactions[1].isCoinstake().should.equal(true);
    fromWire.hash.should.equal(fromDisk.hash);
  });

  it('throws on invalid constructor argument', function() {
    expect(function() {
      return new Block();
    }).to.throw('Unrecognized argument for Block');
  });

  describe('real chain blocks (blackcoind/blocks.json)', function() {
    const blocks = require('../data/blackcoind/blocks.json');
    const blockNames = [
      'mainnet_genesis',
      'mainnet_pow_h1',
      'mainnet_pos_v6',
      'mainnet_pos_modern',
      'mainnet_pos_2tx',
      'testnet_genesis',
      'testnet_pos_modern'
    ];

    blockNames.forEach(function(name) {
      it('deserializes, hashes, and round-trips ' + name, function() {
        const fixture = blocks[name];
        const raw = Buffer.from(fixture.raw, 'hex');
        const block = Block.fromBuffer(raw);

        block.hash.should.equal(fixture.hash);
        block.header.version.should.equal(fixture.version);
        block.header.merkleRoot.toString('hex').length.should.equal(64);
        block.transactions.length.should.equal(fixture.nTx);
        block.validMerkleRoot().should.equal(true);
        block.toBuffer().toString('hex').should.equal(fixture.raw);

        if (fixture.flags === 'proof-of-stake') {
          block.transactions[1].isCoinstake().should.equal(true);
          block.blockSig.length.should.be.above(0);
        } else {
          block.transactions[0].isCoinbase().should.equal(true);
        }
      });
    });
  });
});
