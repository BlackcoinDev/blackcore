import { expect } from 'chai';
import path from 'path';
import { Readable } from 'stream';
import sinon from 'sinon';
import { CoinStorage } from '../../../../src/models/coin';
import { CacheStorage } from '../../../../src/models/cache';
import { BitcoinBlockStorage } from '../../../../src/models/block';
import { TransactionStorage } from '../../../../src/models/transaction';
import { loadModules } from '../../../../src/modules';
import { BlackcoinBlock, BlackcoinBlockStorage, getBlackcoinBlockFee } from '../../../../src/modules/blackcoin/block';
import { BlackcoinTransactionStorage } from '../../../../src/modules/blackcoin/transaction';
import {
  BLACKCOIN_NOOP_COMMANDS,
  BLACKCOIN_PROTOCOL_VERSION,
  BlackcoinP2PWorker,
  MSG_WITNESS_BLOCK,
  MSG_WITNESS_TX
} from '../../../../src/modules/blackcoin/p2p';
import { BlackcoinVerificationPeer } from '../../../../src/modules/blackcoin/VerificationPeer';
import { ChainStateProvider } from '../../../../src/providers/chain-state';
import { BLKStateProvider } from '../../../../src/providers/chain-state/blk/blk';
import { Libs } from '../../../../src/providers/libs';
import { Config } from '../../../../src/services/config';
import { Event } from '../../../../src/services/event';
import { P2P } from '../../../../src/services/p2p';
import { Verification } from '../../../../src/services/verification';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const bitcoreLibBlk = require('@bitpay-labs/bitcore-lib-blk');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const blkBlocks = require(path.resolve(
  __dirname,
  '../../../../../../bitcore-lib-blk/test/data/blackcoind/blocks.json'
));

describe('Blackcoin (BLK) bitcore-node module', function() {
  let sandbox: sinon.SinonSandbox;

  const makeWorkerConfig = (network = 'regtest') => ({
    chain: 'BLK',
    network,
    chainConfig: {
      chainSource: 'p2p',
      trustedPeers: [{ host: '127.0.0.1', port: 35714 }],
      rpc: { host: '127.0.0.1', port: 35715, username: 'blackcoin', password: 'blackcoin' }
    }
  });

  before(() => {
    Libs.register('BLK', '@bitpay-labs/bitcore-lib-blk', '@bitpay-labs/bitcore-p2p');
  });

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  it('registers BLK module via loadModules', () => {
    sandbox.stub(Config, 'get').returns({
      chains: {
        BLK: {
          regtest: makeWorkerConfig('regtest').chainConfig
        }
      }
    } as any);

    loadModules({ chain: 'BLK', network: 'regtest' });

    expect(Libs.get('BLK').lib).to.equal(bitcoreLibBlk);
    expect(P2P.get('BLK', 'regtest')).to.equal(BlackcoinP2PWorker);
    expect(ChainStateProvider.get({ chain: 'BLK', network: 'regtest' })).to.be.instanceOf(BLKStateProvider);
    expect(Verification.get('BLK', 'regtest')).to.equal(BlackcoinVerificationPeer);
  });

  describe('P2P configuration (protocol 70016, 86B headers, no-op commands)', () => {
    it('configures both BlackcoinP2PWorker and BlackcoinVerificationPeer identically', () => {
      const worker = new BlackcoinP2PWorker(makeWorkerConfig('regtest'));
      const verifier = new BlackcoinVerificationPeer(makeWorkerConfig('regtest'));

      for (const peer of [worker, verifier]) {
        expect((peer as any).blockModel).to.equal(BlackcoinBlockStorage);
        const messages = (peer as any).messages;
        const pool = (peer as any).pool;

        expect(messages.builder.defaults.protocolVersion).to.equal(BLACKCOIN_PROTOCOL_VERSION);
        expect(messages.Version({}).version).to.equal(70016);
        expect(messages.network.constructor.name).to.equal('Network');
        expect(messages.network.name).to.equal('regtest');
        expect(messages.network.bech32prefix).to.equal('blrt');
        expect(pool.network).to.equal(messages.network);
        expect(pool.network.name).to.equal('regtest');
      }
    });

    it('parses and round-trips 86-byte Blackcoin headers with nFlags', () => {
      const worker = new BlackcoinP2PWorker(makeWorkerConfig('mainnet'));
      const messages = (worker as any).messages;
      const diskBlock = bitcoreLibBlk.Block.fromBuffer(Buffer.from(blkBlocks.mainnet_pos_2tx.raw, 'hex'));
      const header = diskBlock.header;
      header.flags = 1; // BLOCK_PROOF_OF_STAKE

      const payload = Buffer.concat([
        Buffer.from([1]),
        header.toRaw(), // 84 bytes
        Buffer.from([0, 0]) // vtx=0, vchBlockSig=0
      ]);
      expect(payload.length).to.equal(87); // 1 varint + 86 bytes

      const parsed = messages.builder.commands.headers.fromBuffer(payload);
      expect(parsed.command).to.equal('headers');
      expect(parsed.headers).to.have.lengthOf(1);
      expect(parsed.headers[0].flags).to.equal(1);
      expect(parsed.headers[0].hash).to.equal(blkBlocks.mainnet_pos_2tx.hash);
      expect(parsed.getPayload().equals(payload)).to.equal(true);

      // Empty count=0 response
      const empty = messages.builder.commands.headers.fromBuffer(Buffer.from([0]));
      expect(empty.headers).to.deep.equal([]);
      expect(empty.getPayload().equals(Buffer.from([0]))).to.equal(true);

      // Rejects non-zero txn count
      const badTxn = Buffer.from(payload);
      badTxn[85] = 1;
      expect(() => messages.builder.commands.headers.fromBuffer(badTxn)).to.throw(/0 transactions/);

      // Rejects non-zero sig length
      const badSig = Buffer.from(payload);
      badSig[86] = 1;
      expect(() => messages.builder.commands.headers.fromBuffer(badSig)).to.throw(/block signature/);

      // Rejects trailing bytes
      const trailing = Buffer.concat([payload, Buffer.from([0xaa])]);
      expect(() => messages.builder.commands.headers.fromBuffer(trailing)).to.throw(/Trailing bytes/);
    });

    it('registers all 7 no-op P2P commands with command name, network, and empty payload', () => {
      const worker = new BlackcoinP2PWorker(makeWorkerConfig('regtest'));
      const messages = (worker as any).messages;

      for (const cmd of BLACKCOIN_NOOP_COMMANDS) {
        const msg = messages.builder.commands[cmd].fromBuffer(Buffer.from([0x01, 0x02, 0x03]));
        expect(msg.command).to.equal(cmd);
        expect(msg.network.name).to.equal('regtest');
        expect(msg.getPayload()).to.deep.equal(Buffer.alloc(0));
      }
    });

    it('keeps multiThreadSync deserializeBlock on disk format (no nFlags)', () => {
      const worker = new BlackcoinP2PWorker(makeWorkerConfig('mainnet'));
      const deserialize = (worker as any).multiThreadSync.callbacks.deserializeBlock;
      const block = deserialize(blkBlocks.mainnet_pos_2tx.raw);
      expect(block.hash).to.equal(blkBlocks.mainnet_pos_2tx.hash);
      expect(block.blockSig.length).to.be.greaterThan(0);
      expect(block.transactions[1].isCoinstake()).to.equal(true);
    });

    it('requests BIP144 MSG_WITNESS_BLOCK and MSG_WITNESS_TX in GetData', () => {
      const worker = new BlackcoinP2PWorker(makeWorkerConfig('regtest'));
      const messages = (worker as any).messages;
      const hash = 'ab'.repeat(32);

      const blkMsg = messages.GetData.forBlock(hash);
      expect(blkMsg.inventory[0].type).to.equal(MSG_WITNESS_BLOCK);

      const txMsg = messages.GetData.forTransaction(hash);
      expect(txMsg.inventory[0].type).to.equal(MSG_WITNESS_TX);

      const invMsg = messages.GetData([
        { type: 1, hash: Buffer.alloc(32, 1) },
        { type: 2, hash: Buffer.alloc(32, 2) },
        { type: 3, hash: Buffer.alloc(32, 3) }
      ]);
      expect(invMsg.inventory.map((i: any) => i.type)).to.deep.equal([MSG_WITNESS_TX, MSG_WITNESS_BLOCK, 3]);
    });
  });

  describe('BlackcoinBlock (PoS reward & getBlockFee)', () => {
    it('computes PoS block.reward from CoinStorage scoped by chain and network', async () => {
      const model = new BlackcoinBlock();
      const posBlock = bitcoreLibBlk.Block.fromBuffer(Buffer.from(blkBlocks.mainnet_pos_2tx.raw, 'hex'));
      expect(posBlock.blockSig.length).to.be.greaterThan(0);
      expect(posBlock.transactions[1].isCoinstake()).to.equal(true);

      const cs = posBlock.transactions[1];
      const expectedStakeReward = 150000000;
      const fakeInputValue = cs.outputAmount - expectedStakeReward;

      sandbox.stub(model, 'collection').value({
        findOne: sandbox.stub().resolves({ height: blkBlocks.mainnet_pos_2tx.height - 1, timeNormalized: new Date(0) })
      });
      const findCoin = sandbox.stub().callsFake(async (query: any) => {
        expect(query.chain).to.equal('BLK');
        expect(query.network).to.equal('mainnet');
        expect(query.mintTxid).to.be.a('string');
        expect(query.mintIndex).to.be.a('number');
        // Split value cleanly across inputs
        const perInput = query.mintTxid === cs.inputs[0].toObject().prevTxId &&
          query.mintIndex === cs.inputs[0].toObject().outputIndex
          ? fakeInputValue
          : 0;
        return { value: perInput };
      });
      sandbox.stub(CoinStorage, 'collection').value({ findOne: findCoin });

      const op = await model.getBlockOp({
        block: posBlock,
        chain: 'BLK',
        network: 'mainnet'
      });
      expect(op.updateOne.update.$set.reward).to.equal(expectedStakeReward);
      expect(findCoin.callCount).to.equal(cs.inputs.length);
    });

    it('falls back to base reward when a coinstake input coin is missing', async () => {
      const model = new BlackcoinBlock();
      const posBlock = bitcoreLibBlk.Block.fromBuffer(Buffer.from(blkBlocks.mainnet_pos_2tx.raw, 'hex'));
      sandbox.stub(model, 'collection').value({
        findOne: sandbox.stub().resolves({ height: blkBlocks.mainnet_pos_2tx.height - 1, timeNormalized: new Date(0) })
      });
      sandbox.stub(CoinStorage, 'collection').value({
        findOne: sandbox.stub().resolves(null)
      });

      const op = await model.getBlockOp({
        block: posBlock,
        chain: 'BLK',
        network: 'mainnet'
      });
      expect(op.updateOne.update.$set.reward).to.equal(posBlock.transactions[0].outputAmount);
    });

    it('excludes both coinbase and coinstake in getBlockFee and guards empty feeRates', async () => {
      const txStub = sandbox.stub();
      sandbox.stub(BlackcoinTransactionStorage, 'collection').value({ find: () => ({ toArray: txStub }) });

      // Coin-only (coinbase + coinstake -> feeRates.length === 0)
      txStub.resolves([
        { coinbase: true, coinstake: false, fee: 0, size: 100 },
        { coinbase: false, coinstake: true, fee: -150000000, size: 250 }
      ]);
      expect(await getBlackcoinBlockFee({ chain: 'BLK', network: 'mainnet', blockId: 'a'.repeat(64) }))
        .to.deep.equal({ feeTotal: 0, mean: 0, median: 0, mode: 0 });

      // Mixed block (coinbase + coinstake + 2 normal txs)
      txStub.resolves([
        { coinbase: true, coinstake: false, fee: 0, size: 100 },
        { coinbase: false, coinstake: true, fee: -151000000, size: 250 },
        { coinbase: false, coinstake: false, fee: 20000, size: 200 },
        { coinbase: false, coinstake: false, fee: 30000, size: 200 }
      ]);
      expect(await getBlackcoinBlockFee({ chain: 'BLK', network: 'mainnet', blockId: 'a'.repeat(64) }))
        .to.deep.equal({ feeTotal: 50000, mean: 125, median: 125, mode: 100 });
    });
  });

  describe('BlackcoinVerificationPeer', () => {
    it('allows negative fee on coinstake transactions but still flags non-coinstake NEG_FEE', async () => {
      const verifier = new BlackcoinVerificationPeer(makeWorkerConfig('mainnet'));
      const blockDoc = {
        chain: 'BLK',
        network: 'mainnet',
        hash: 'b'.repeat(64),
        height: 100,
        previousBlockHash: 'a'.repeat(64),
        nextBlockHash: 'c'.repeat(64),
        transactionCount: 2,
        processed: true
      };
      sandbox.stub(BitcoinBlockStorage, 'collection').value({
        findOne: sandbox.stub().resolves(blockDoc),
        countDocuments: sandbox.stub().resolves(1)
      });
      sandbox.stub(CoinStorage, 'collection').value({
        find: () => ({
          toArray: sandbox.stub().resolves([
            { mintTxid: 'cb', mintIndex: 0, mintHeight: 100, value: 0 },
            { mintTxid: 'cs', mintIndex: 0, mintHeight: 100, value: 0 },
            { mintTxid: 'cs', mintIndex: 1, mintHeight: 100, value: 100000 }
          ])
        })
      });
      const txFind = sandbox.stub();
      txFind.onCall(0).returns({
        toArray: sandbox.stub().resolves([
          { txid: 'cb', blockHash: blockDoc.hash, fee: 0, value: 0, coinbase: true, coinstake: false },
          { txid: 'cs', blockHash: blockDoc.hash, fee: -150000000, value: 100000, coinbase: false, coinstake: true }
        ])
      });
      txFind.onCall(1).returns({ toArray: sandbox.stub().resolves([]) });
      sandbox.stub(TransactionStorage, 'collection').value({ find: txFind });

      const ok = await verifier.validateDataForBlock(100, 101);
      expect(ok.success).to.equal(true);
      expect(ok.errors).to.deep.equal([]);

      // Non-coinstake negative fee still emits NEG_FEE
      const txFind2 = sandbox.stub();
      txFind2.onCall(0).returns({
        toArray: sandbox.stub().resolves([
          { txid: 'cb', blockHash: blockDoc.hash, fee: 0, value: 0, coinbase: true, coinstake: false },
          { txid: 'cs', blockHash: blockDoc.hash, fee: -100, value: 100000, coinbase: false, coinstake: false }
        ])
      });
      txFind2.onCall(1).returns({ toArray: sandbox.stub().resolves([]) });
      sandbox.stub(TransactionStorage, 'collection').value({ find: txFind2 });

      const bad = await verifier.validateDataForBlock(100, 101);
      expect(bad.success).to.equal(false);
      expect(bad.errors.map(e => e.type)).to.include('NEG_FEE');
    });

    it('uses BlackcoinBlockStorage.processBlock in resync()', async () => {
      const verifier = new BlackcoinVerificationPeer(makeWorkerConfig('mainnet'));
      const fakeBlock = { hash: 'b'.repeat(64) };
      sandbox.stub(ChainStateProvider, 'getLocatorHashes').resolves(['a'.repeat(64)]);
      sandbox.stub(verifier, 'getHeaders').resolves([{ hash: fakeBlock.hash } as any]);
      sandbox.stub(verifier, 'getBlock').resolves(fakeBlock as any);
      const blkProcess = sandbox.stub(BlackcoinBlockStorage, 'processBlock').resolves();
      const btcProcess = sandbox.stub(BitcoinBlockStorage, 'processBlock').resolves();
      sandbox.stub(BitcoinBlockStorage, 'collection').value({
        findOne: sandbox.stub().resolves(null),
        updateOne: sandbox.stub().resolves()
      });

      await verifier.resync(1, 2);
      expect(blkProcess.calledOnce).to.equal(true);
      expect(btcProcess.called).to.equal(false);
    });
  });

  describe('BLKStateProvider', () => {
    it('defaults chain to BLK', () => {
      const provider = new BLKStateProvider();
      expect(provider.chain).to.equal('BLK');
    });

    it('returns BLK/kvB fee estimates with fallback chain', async () => {
      const provider = new BLKStateProvider();
      sandbox.stub(CacheStorage, 'getGlobalAndRefresh').callsFake(async (_key, fn) => fn());
      sandbox.stub(Event, 'lastBlockTime').returns(new Date(0) as any);

      const asyncCall = sandbox.stub();
      asyncCall.withArgs('getmempoolinfo', []).resolves({ mempoolminfee: 0.001, minrelaytxfee: 0.002 });
      sandbox.stub(provider, 'getRPC').returns({ asyncCall } as any);

      expect(await provider.getFee({ chain: 'BLK', network: 'regtest', target: 2 }))
        .to.deep.equal({ feerate: 0.001, blocks: 2 });

      asyncCall.withArgs('getmempoolinfo', []).resolves({ mempoolminfee: 0, minrelaytxfee: 0 });
      asyncCall.withArgs('getnetworkinfo', []).resolves({ relayfee: 0.0015 });
      expect(await provider.getFee({ chain: 'BLK', network: 'regtest', target: 6 }))
        .to.deep.equal({ feerate: 0.0015, blocks: 6 });
    });

    it('validates blackcoin: URIs, addresses across all 3 networks, hashes, and heights', () => {
      const provider = new BLKStateProvider();
      expect(provider.isValid({ chain: 'BLK', network: 'mainnet', input: 'blackcoin:BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg?amount=1.2' }))
        .to.deep.equal({ isValid: true, type: 'addr' });
      expect(provider.isValid({ chain: 'BLK', network: 'testnet', input: 'tblk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6' }))
        .to.deep.equal({ isValid: true, type: 'addr' });
      expect(provider.isValid({ chain: 'BLK', network: 'regtest', input: 'blrt1qdavt4j2sd7dlhqsavtnfxvzppw6k7qy96c082t' }))
        .to.deep.equal({ isValid: true, type: 'addr' });
      expect(provider.isValid({ chain: 'BLK', network: 'mainnet', input: 'a'.repeat(64) }))
        .to.deep.equal({ isValid: true, type: 'blockOrTx' });
      expect(provider.isValid({ chain: 'BLK', network: 'mainnet', input: '12345' }))
        .to.deep.equal({ isValid: true, type: 'blockOrTx' });
      expect(provider.isValid({ chain: 'BLK', network: 'regtest', input: 'blackcoin:blk1qvyq0cc6rahyvsazfdje0twl7ez82ndmulk8xj6' }))
        .to.deep.equal({ isValid: false, type: 'invalid' });
    });
  });

  describe('BlackcoinTransactionStorage (isolated streamMintOps & streamTxOps)', () => {
    it('stores empty string for empty coinstake vout[0] and still recovers P2PK addresses', async () => {
      const posBlock = bitcoreLibBlk.Block.fromBuffer(Buffer.from(blkBlocks.mainnet_pos_2tx.raw, 'hex'));
      const coinstake = posBlock.transactions[1];
      const minted: any[] = [];
      const mintStream = new Readable({ objectMode: true, read() {} });
      mintStream.on('data', batch => minted.push(...batch));

      sandbox.stub(BlackcoinTransactionStorage, 'tagMintBatch').resolves();
      await BlackcoinTransactionStorage.streamMintOps({
        txs: [coinstake],
        height: blkBlocks.mainnet_pos_2tx.height,
        initialSyncComplete: true,
        chain: 'BLK',
        network: 'mainnet',
        mintStream
      });

      const vout0 = minted.find(op => op.updateOne.filter.mintIndex === 0);
      expect(vout0.updateOne.update.$set.address).to.equal('');
      expect(vout0.updateOne.update.$set.address).to.not.equal('false');

      // Confirm P2PK recovery still works unconditionally when toAddress() returns false
      const p2pkOutput = coinstake.outputs.find(o => o.script && o.script.classify() === 'Pay to public key');
      expect(p2pkOutput).to.exist;
      const p2pkIdx = coinstake.outputs.indexOf(p2pkOutput!);
      const p2pkOp = minted.find(m => m.updateOne.filter.mintIndex === p2pkIdx);
      expect(p2pkOp.updateOne.update.$set.address).to.match(/^B/);
    });

    it('persists coinstake=true for PoS coinstake and false for coinbase/regular txs', async () => {
      const posBlock = bitcoreLibBlk.Block.fromBuffer(Buffer.from(blkBlocks.mainnet_pos_2tx.raw, 'hex'));
      const [coinbase, coinstake] = posBlock.transactions;
      coinbase._hash = coinbase.hash;
      coinstake._hash = coinstake.hash;

      sandbox.stub(CoinStorage, 'collection').value({
        find: () => ({
          project: () => ({
            toArray: sandbox.stub().resolves([
              { spentTxid: coinstake.hash, value: coinstake.outputAmount - 150000000, wallets: [] }
            ])
          })
        })
      });

      const ops: any[] = [];
      const txStream = new Readable({ objectMode: true, read() {} });
      txStream.on('data', batch => ops.push(...batch));

      await BlackcoinTransactionStorage.streamTxOps({
        txs: [coinbase, coinstake],
        height: blkBlocks.mainnet_pos_2tx.height,
        initialSyncComplete: true,
        chain: 'BLK',
        network: 'mainnet',
        txStream
      });

      const cbOp = ops.find(o => o.updateOne.filter.txid === coinbase.hash);
      const csOp = ops.find(o => o.updateOne.filter.txid === coinstake.hash);
      expect(cbOp.updateOne.update.$set.coinstake).to.equal(false);
      expect(csOp.updateOne.update.$set.coinstake).to.equal(true);
    });
  });
});
