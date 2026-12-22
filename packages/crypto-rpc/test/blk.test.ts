import sinon from 'sinon';
import { expect } from 'chai';
import { CryptoRpc } from '../index';
import { BlkRpc } from '../lib/blk/BlkRpc';

describe('BLK (Blackcoin) CryptoRpc unit tests', function() {
  afterEach(() => {
    sinon.restore();
  });

  it('registers BLK in RpcClasses and TokenClasses.BLK.native', () => {
    const rpc = new CryptoRpc({
      chain: 'BLK',
      host: '127.0.0.1',
      protocol: 'http',
      rpcPort: 35715,
      rpcUser: 'blackcoin',
      rpcPass: 'blackcoin',
      tokens: {
        BLK_NATIVE: { type: 'native' }
      }
    });

    expect(rpc.get('BLK')).to.be.instanceOf(BlkRpc);
    expect(rpc.get('BLK_NATIVE')).to.be.instanceOf(BlkRpc);
  });

  describe('estimateFee', () => {
    const makeRpc = () => new CryptoRpc({
      chain: 'BLK',
      host: '127.0.0.1',
      protocol: 'http',
      port: 35715,
      user: 'blackcoin',
      pass: 'blackcoin'
    }).get<BlkRpc>('BLK');

    it('converts mempoolminfee (BLK/kvB) to sat/byte using real blackmored shape', async () => {
      const blk = makeRpc();
      const stub = sinon.stub(blk, 'asyncCall').resolves({
        loaded: true,
        size: 35,
        bytes: 11304,
        mempoolminfee: 0.001,
        minrelaytxfee: 0.001
      });

      const rate = await blk.estimateFee({ nBlocks: 2 });
      expect(rate).to.equal(100);
      expect(stub.calledOnceWithExactly('getmempoolinfo', [])).to.equal(true);
    });

    it('handles higher dynamic mempoolminfee', async () => {
      const blk = makeRpc();
      sinon.stub(blk, 'asyncCall').resolves({ mempoolminfee: 0.0025, minrelaytxfee: 0.001 });
      expect(await blk.estimateFee()).to.equal(250);
    });

    it('falls back to minrelaytxfee and then getnetworkinfo().relayfee', async () => {
      const blk1 = makeRpc();
      sinon.stub(blk1, 'asyncCall').resolves({ mempoolminfee: 0, minrelaytxfee: 0.0015 });
      expect(await blk1.estimateFee()).to.equal(150);

      const blk2 = makeRpc();
      const stub2 = sinon.stub(blk2, 'asyncCall');
      stub2.withArgs('getmempoolinfo', []).resolves({ mempoolminfee: 0, minrelaytxfee: 0 });
      stub2.withArgs('getnetworkinfo', []).resolves({ version: 260202, protocolversion: 70016, relayfee: 0.001 });
      expect(await blk2.estimateFee()).to.equal(100);
      expect(stub2.calledWithExactly('getnetworkinfo', [])).to.equal(true);
    });

    it('throws when no valid fee rate is returned', async () => {
      const blk = makeRpc();
      sinon.stub(blk, 'asyncCall').resolves({});
      let caught: Error | undefined;
      try {
        await blk.estimateFee();
      } catch (e: any) {
        caught = e;
      }
      expect(caught).to.be.instanceOf(Error);
      expect(caught?.message).to.include('fee rate');
    });
  });

  describe('getTransaction({ detail: true })', () => {
    const makeRpc = () => new CryptoRpc({
      chain: 'BLK',
      host: '127.0.0.1',
      protocol: 'http',
      port: 35715,
      user: 'blackcoin',
      pass: 'blackcoin'
    }).get<BlkRpc>('BLK');

    it('detects PoS coinstake and sets coinstake=true, reward, and fee=0 (never negative)', async () => {
      const blk = makeRpc();
      const prevTx = {
        txid: 'aa'.repeat(32),
        confirmations: 600,
        vout: [
          {
            n: 0,
            value: 100.0,
            scriptPubKey: { address: 'BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', hex: '76a914a31c06bd463e3923bc1aadbde48b16976c08071788ac' }
          }
        ]
      };
      const coinstakeTx = {
        txid: 'bb'.repeat(32),
        confirmations: 5,
        vin: [{ txid: 'aa'.repeat(32), vout: 0 }],
        vout: [
          { n: 0, value: 0, scriptPubKey: { hex: '' } },
          { n: 1, value: 50.75, scriptPubKey: { address: 'BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', hex: '76a914a31c06bd463e3923bc1aadbde48b16976c08071788ac' } },
          { n: 2, value: 50.75, scriptPubKey: { address: 'BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', hex: '76a914a31c06bd463e3923bc1aadbde48b16976c08071788ac' } }
        ]
      };
      const stub = sinon.stub(blk, 'getRawTransaction');
      stub.withArgs({ txid: 'bb'.repeat(32), verbosity: undefined }).resolves(coinstakeTx);
      stub.withArgs({ txid: 'aa'.repeat(32), verbosity: undefined }).resolves(prevTx);

      const res = await blk.getTransaction({ txid: 'bb'.repeat(32), detail: true });
      expect(res.coinstake).to.equal(true);
      expect(res.reward).to.equal(150000000);
      expect(res.fee).to.equal(0);
      expect(res.unconfirmedInputs).to.equal(false);
      expect(res.vin[0].value).to.equal(100.0);
      expect(res.vin[0].address).to.equal('BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg');
    });

    it('computes positive integer fee for normal spend transactions', async () => {
      const blk = makeRpc();
      const prevTx = {
        txid: 'cc'.repeat(32),
        confirmations: 10,
        vout: [{ n: 0, value: 1.00000001, scriptPubKey: { address: 'BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', hex: '76a914a31c06bd463e3923bc1aadbde48b16976c08071788ac' } }]
      };
      const spendTx = {
        txid: 'dd'.repeat(32),
        confirmations: 0,
        vin: [{ txid: 'cc'.repeat(32), vout: 0 }],
        vout: [{ n: 0, value: 0.99977401, scriptPubKey: { hex: '76a914a31c06bd463e3923bc1aadbde48b16976c08071788ac' } }]
      };
      const stub = sinon.stub(blk, 'getRawTransaction');
      stub.withArgs({ txid: 'dd'.repeat(32), verbosity: undefined }).resolves(spendTx);
      stub.withArgs({ txid: 'cc'.repeat(32), verbosity: undefined }).resolves(prevTx);

      const res = await blk.getTransaction({ txid: 'dd'.repeat(32), detail: true });
      expect(res.coinstake).to.equal(false);
      expect(res.fee).to.equal(22600);
      expect(res.unconfirmedInputs).to.equal(false);
    });

    it('handles coinbase transactions without recursing on undefined txid', async () => {
      const blk = makeRpc();
      const coinbaseTx = {
        txid: 'ee'.repeat(32),
        confirmations: 20,
        vin: [{ coinbase: '03e45201' }],
        vout: [{ n: 0, value: 0, scriptPubKey: { hex: '' } }]
      };
      const stub = sinon.stub(blk, 'getRawTransaction').resolves(coinbaseTx);

      const res = await blk.getTransaction({ txid: 'ee'.repeat(32), detail: true });
      expect(res.coinstake).to.equal(false);
      expect(res.fee).to.equal(0);
      expect(res.unconfirmedInputs).to.equal(false);
      expect(stub.calledOnce).to.equal(true);
    });
  });
});
