'use strict';

import { expect } from 'chai';
import { BitcoreLib, BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { ChainService } from '../../src/lib/chain';
import { BlkChain } from '../../src/lib/chain/blk';
import { BlockChainExplorer } from '../../src/lib/blockchainexplorer';
import { Common } from '../../src/lib/common';
import { Address } from '../../src/lib/model/address';
import { TxProposal } from '../../src/lib/model/txproposal';
import { WalletService } from '../../src/lib/server';
import config from '../../src/config';

const { Constants, Defaults, Utils } = Common;

describe('Chain BLK', function() {
  it('registers BlkChain in ChainService', function() {
    expect(ChainService.get('BLK')).to.be.instanceOf(BlkChain);
    expect(ChainService.get('blk')).to.be.instanceOf(BlkChain);
  });

  it('configures only livenet, testnet, and regtest with SegWit and Taproot enabled', function() {
    expect(Constants.CHAINS.BLK).to.equal('blk');
    expect(Constants.UTXO_CHAINS.BLK).to.equal('blk');
    expect(Constants.NATIVE_SEGWIT_CHAINS.BLK).to.equal('blk');
    expect(Constants.TAPROOT_CHAINS.BLK).to.equal('blk');
    expect(Constants.NETWORKS.blk).to.deep.equal(['livenet', 'testnet', 'regtest']);
    expect(Constants.NETWORK_ALIASES.blk.mainnet).to.equal('livenet');
    expect(Constants.CHAIN_NEW_BLOCK_THROTTLE_TIME_SECONDS.blk).to.deep.equal({ testnet: 300, livenet: 0 });
  });

  it('defaults all BLK fee levels to 100000 sat/kvB (100 sat/B)', function() {
    expect(Defaults.FEE_LEVELS.blk).to.have.lengthOf(5);
    for (const level of Defaults.FEE_LEVELS.blk) {
      expect(level.defaultValue).to.equal(100000);
    }
    expect(Defaults.MAX_FEE_PER_KB.blk).to.equal(10000 * 1000);
    expect(Defaults.MIN_TX_FEE.blk).to.equal(0);
    expect(Defaults.MAX_TX_FEE.blk).to.equal(0.05 * 1e8);
  });

  it('identifies Blackcoin addresses via Utils.getAddressCoin', function() {
    expect(Utils.getAddressCoin('BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg')).to.equal('blk');
    expect(Utils.getAddressCoin('blk1qvyq0cc6rahyvsazfdje0twl7ez82ndmulk8xj6')).to.equal('blk');
    expect(Utils.getAddressCoin('blk1p83n3au0rjylefxq2nc2xh2y4jzz4pm6zxj4mw5pagdjjr2a9f36sqs07sh')).to.equal('blk');
    expect(Utils.getAddressCoin('tblk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6')).to.equal('blk');
    expect(Utils.getAddressCoin('blrt1qdavt4j2sd7dlhqsavtnfxvzppw6k7qy96c082t')).to.equal('blk');
    expect(Utils.getAddressCoin('blrt1pfwxjqvtt4tcxrtdluukfmy2dv7xd2qzdfy6kajv5nwn4yam3wxkqdqgqm0')).to.equal('blk');
    // Without chain/network context, shared testnet/regtest Base58 prefixes (111/196) match 'btc' first.
    expect(Utils.getAddressCoin('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK')).to.equal('btc');
    expect(Utils.getAddressCoin('2N2hsoyTGgVVX7WvC5u1EB3QbuQ6LPaVL8r')).to.equal('btc');
    // With explicit chain/network context, BLK testnet/regtest Base58 addresses resolve to 'blk'.
    expect(Utils.getAddressCoin('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK', 'blk', 'testnet')).to.equal('blk');
    expect(Utils.getAddressCoin('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK', 'blk', 'regtest')).to.equal('blk');
    expect(Utils.getAddressCoin('2N2hsoyTGgVVX7WvC5u1EB3QbuQ6LPaVL8r', 'blk', 'regtest')).to.equal('blk');
    expect(Utils.translateAddress('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK', 'blk', 'blk', 'regtest'))
      .to.equal('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK');
  });

  it('preserves regtest network in Address.create for BLK Base58 addresses', function() {
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const regP2pkh = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToPublicKeyHash).toString();
    const regP2sh = BitcoreLibBlk.Address.createMultisig([pk.publicKey], 1, 'regtest').toString();

    const a1 = Address.create({ chain: 'blk', network: 'regtest', address: regP2pkh, type: 'P2PKH' });
    const a2 = Address.create({ chain: 'blk', network: 'regtest', address: regP2sh, type: 'P2SH' });
    expect(a1.network).to.equal('regtest');
    expect(a2.network).to.equal('regtest');
  });

  it('applies per-script Blackcoin dust thresholds in checkDust, UTXO helper, change threshold, and getEstimatedFee', function() {
    const blk = ChainService.get('blk') as BlkChain;
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const p2pkh = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToPublicKeyHash).toString();
    const p2sh = BitcoreLibBlk.Address.createMultisig([pk.publicKey], 1, 'regtest').toString();
    const p2wpkh = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
    const p2wsh = BitcoreLibBlk.Address.fromScript(
      new BitcoreLibBlk.Script().add(0).add(Buffer.alloc(32)),
      'regtest'
    ).toString();
    const p2tr = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToTaproot).toString();

    expect(blk.checkDust({ toAddress: p2wpkh, amount: 9800 })).to.be.undefined;
    expect(blk.checkDust({ toAddress: p2wpkh, amount: 9799 })).to.exist;
    expect(blk.checkDust({ toAddress: p2wsh, amount: 11000 })).to.be.undefined;
    expect(blk.checkDust({ toAddress: p2wsh, amount: 10999 })).to.exist;
    expect(blk.checkDust({ toAddress: p2tr, amount: 11000 })).to.be.undefined;
    expect(blk.checkDust({ toAddress: p2tr, amount: 10999 })).to.exist;
    expect(blk.checkDust({ toAddress: p2sh, amount: 18000 })).to.be.undefined;
    expect(blk.checkDust({ toAddress: p2sh, amount: 17999 })).to.exist;
    expect(blk.checkDust({ toAddress: p2pkh, amount: 18200 })).to.be.undefined;
    expect(blk.checkDust({ toAddress: p2pkh, amount: 18199 })).to.exist;
    expect(blk.checkDust({ script: '6a04deadbeef', amount: 0 })).to.be.undefined;

    expect(blk.getDustThresholdForUtxo({
      address: p2wpkh,
      scriptPubKey: BitcoreLibBlk.Script.fromAddress(p2wpkh).toHex()
    })).to.equal(9800);
    expect(blk.getDustThresholdForUtxo({
      address: p2tr,
      scriptPubKey: BitcoreLibBlk.Script.fromAddress(p2tr).toHex()
    })).to.equal(11000);
    expect(blk.getChangeDustThreshold({ addressType: 'P2WPKH', changeAddress: { address: p2wpkh } })).to.equal(9800);
    expect(blk.getChangeDustThreshold({ addressType: 'P2TR', changeAddress: { address: p2tr } })).to.equal(11000);

    // Low feePerKb floor uses per-script threshold (9,800 P2WPKH / 11,000 P2TR), not flat 18,200
    expect(blk.getEstimatedFee({
      feePerKb: 1000,
      inputs: [{ satoshis: 500000 }],
      outputs: [{ toAddress: p2wpkh, amount: 100000 }],
      changeAddress: { address: p2wpkh },
      addressType: 'P2WPKH',
      walletM: 1,
      walletN: 1
    }, {})).to.equal(9800);
    expect(blk.getEstimatedFee({
      feePerKb: 1000,
      inputs: [{ satoshis: 500000 }],
      outputs: [{ toAddress: p2tr, amount: 100000 }],
      changeAddress: { address: p2tr },
      addressType: 'P2TR',
      walletM: 1,
      walletN: 1
    }, {})).to.equal(11000);
  });

  it('builds a v2 BitcoreLibBlk transaction from a BLK TxProposal', function() {
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const addr = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
    const script = BitcoreLibBlk.Script.buildWitnessV0Out(pk.publicKey).toHex();
    const txp = TxProposal.fromObj({
      version: 3,
      walletId: 'blk-wallet',
      coin: 'blk',
      chain: 'blk',
      network: 'regtest',
      addressType: 'P2WPKH',
      requiredSignatures: 1,
      requiredRejections: 1,
      walletM: 1,
      walletN: 1,
      outputs: [{ toAddress: addr, amount: 100000 }],
      outputOrder: [0, 1],
      changeAddress: { address: addr, path: 'm/1/0', type: 'P2WPKH', network: 'regtest' },
      inputs: [{
        txid: 'aa'.repeat(32),
        vout: 0,
        address: addr,
        scriptPubKey: script,
        satoshis: 500000,
        confirmations: 20,
        path: 'm/0/0'
      }],
      inputPaths: ['m/0/0'],
      feeLevel: 'normal',
      feePerKb: 100000,
      fee: 14100,
      creatorId: 'creator',
      message: 'blk unit test',
      status: 'temporary',
      derivationStrategy: 'BIP44',
      actions: []
    }) as TxProposal;

    const tx = ChainService.getBitcoreTx(txp);
    expect(tx).to.be.instanceOf(BitcoreLibBlk.Transaction);
    expect(tx.version).to.equal(2);
    expect(tx.outputs).to.have.lengthOf(2);
  });

  it('does not signal RBF for BLK transactions even when txp.enableRBF is set', function() {
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const addr = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
    const script = BitcoreLibBlk.Script.buildWitnessV0Out(pk.publicKey).toHex();
    const txp = TxProposal.fromObj({
      version: 4,
      walletId: 'blk-wallet',
      coin: 'blk',
      chain: 'blk',
      network: 'regtest',
      addressType: 'P2WPKH',
      requiredSignatures: 1,
      requiredRejections: 1,
      walletM: 1,
      walletN: 1,
      enableRBF: true,
      outputs: [{ toAddress: addr, amount: 100000 }],
      outputOrder: [0, 1],
      changeAddress: { address: addr, path: 'm/1/0', type: 'P2WPKH', network: 'regtest' },
      inputs: [{
        txid: 'bb'.repeat(32),
        vout: 0,
        address: addr,
        scriptPubKey: script,
        satoshis: 500000,
        path: 'm/0/0'
      }],
      fee: 14100,
      status: 'temporary'
    }) as TxProposal;

    const tx = ChainService.getBitcoreTx(txp);
    expect(tx.inputs.every((input: any) => input.sequenceNumber === 0xffffffff)).to.equal(true);
    expect(txp.enableRBF).to.equal(true);
  });

  it('registers BitcoreLibBlk in Address.Bitcore and configures default V8 explorer entries', function() {
    expect(Address.Bitcore.blk).to.equal(BitcoreLibBlk);
    expect(config.blockchainExplorerOpts.blk.livenet).to.exist;
    expect(config.blockchainExplorerOpts.blk.testnet).to.exist;
    expect(() => BlockChainExplorer({ chain: 'blk', network: 'livenet' })).to.not.throw();
    expect(() => BlockChainExplorer({ chain: 'blk', network: 'testnet' })).to.not.throw();
  });

  it('accepts BLK regtest xpub in joinWallet while rejecting mismatched networks', async function() {
    const runJoin = (chain: string, walletNetwork: string, xPubKey: string) =>
      new Promise<any>(resolve => {
        const svc = Object.create(WalletService.prototype) as any;
        svc._runLocked = (_cb, fn) => fn(resolve);
        svc._upgradeNeeded = () => false;
        svc._verifySignature = () => false;
        svc.storage = {
          fetchWallet: (_id, cb) => cb(null, {
            id: 'w1',
            chain,
            network: walletNetwork,
            derivationStrategy: 'BIP44',
            n: 1,
            copayers: [],
            pubKey: new BitcoreLib.PrivateKey().toPublicKey().toString()
          })
        };
        const reqPub = new BitcoreLib.PrivateKey().toPublicKey().toString();
        svc.joinWallet({
          walletId: 'w1',
          name: 'me',
          chain,
          coin: chain,
          xPubKey,
          requestPubKey: reqPub,
          copayerSignature: '00'
        }, resolve);
      });

    const blkRegXpub = new BitcoreLibBlk.HDPrivateKey('regtest').hdPublicKey.toString();
    const btcLiveXpub = new BitcoreLib.HDPrivateKey('livenet').hdPublicKey.toString();
    const btcTestXpub = new BitcoreLib.HDPrivateKey('testnet').hdPublicKey.toString();

    const blkRegErr = await runJoin('blk', 'regtest', blkRegXpub);
    expect(blkRegErr?.message).to.not.equal('The wallet you are trying to join was created for a different network');

    const blkTestErr = await runJoin('blk', 'regtest', btcTestXpub);
    expect(blkTestErr?.message).to.equal('The wallet you are trying to join was created for a different network');

    const btcLiveErr = await runJoin('btc', 'regtest', btcLiveXpub);
    expect(btcLiveErr?.message).to.equal('The wallet you are trying to join was created for a different network');

    // All 8 non-UTXO chains must work through joinWallet without throwing TypeError
    for (const chain of ['eth', 'matic', 'arb', 'base', 'op', 'arc', 'xrp', 'sol']) {
      const nonUtxoErr = await runJoin(chain, 'livenet', btcLiveXpub);
      expect(nonUtxoErr?.message, `chain=${chain}`).to.equal('Bad request');
    }

    // With allowRegtest=true, BLK must still reject testnet tpub and tblk addresses
    const origAllowRegtest = config.allowRegtest;
    config.allowRegtest = true;
    try {
      expect(Utils.compareNetworks('regtest', 'testnet', 'blk')).to.equal(false);
      expect(Utils.compareNetworks('regtest', 'testnet', 'btc')).to.equal(true);
      const blkTestWithAllow = await runJoin('blk', 'regtest', btcTestXpub);
      expect(blkTestWithAllow?.message).to.equal('The wallet you are trying to join was created for a different network');
      const blkRegWithAllow = await runJoin('blk', 'regtest', blkRegXpub);
      expect(blkRegWithAllow?.message).to.equal('Bad request');
      expect(Utils.parseAddress('blk', 'tblk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6', 'regtest')).to.equal(null);
      expect(Utils.parseAddress('blk', 'blrt1qdavt4j2sd7dlhqsavtnfxvzppw6k7qy96c082t', 'regtest')?.network?.name).to.equal('regtest');
    } finally {
      config.allowRegtest = origAllowRegtest;
    }
  });

  it('keeps valid BLK SegWit/Taproot/P2SH receipts in _normalizeTxHistory', async function() {
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const p2wpkh = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
    const p2tr = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToTaproot).toString();
    const p2sh = BitcoreLibBlk.Address.createMultisig([pk.publicKey], 1, 'regtest').toString();
    const p2pkh = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToPublicKeyHash).toString();
    const svc = Object.create(WalletService.prototype) as any;
    const txs = [
      { txid: '1'.repeat(64), category: 'receive', address: p2wpkh, satoshis: 10000, height: 100, time: 1 },
      { txid: '2'.repeat(64), category: 'receive', address: p2wpkh, satoshis: 9799, height: 100, time: 1 },
      { txid: '3'.repeat(64), category: 'receive', address: p2tr, satoshis: 11000, height: 100, time: 1 },
      { txid: '4'.repeat(64), category: 'receive', address: p2tr, satoshis: 10999, height: 100, time: 1 },
      { txid: '5'.repeat(64), category: 'receive', address: p2sh, satoshis: 18000, height: 100, time: 1 },
      { txid: '6'.repeat(64), category: 'receive', address: p2sh, satoshis: 17999, height: 100, time: 1 },
      { txid: '7'.repeat(64), category: 'receive', address: p2pkh, satoshis: 18200, height: 100, time: 1 },
      { txid: '8'.repeat(64), category: 'receive', address: p2pkh, satoshis: 18199, height: 100, time: 1 }
    ];
    const dustFn = (o: any) => ChainService.getDustThresholdForUtxo('blk', o);
    const out: any[] = await new Promise((resolve, reject) =>
      svc._normalizeTxHistory('w1', txs, dustFn, 120, (err, res) => (err ? reject(err) : resolve(res)))
    );
    const kept = out.map(t => t.txid[0]);
    expect(kept).to.deep.equal(['1', '3', '5', '7']);
    for (const tx of out) {
      expect(tx.dust).to.equal(false);
    }
  });

  it('rejects tblk and accepts blrt/shared Base58 in validateAddress for BLK regtest with allowRegtest=true', function() {
    const origAllowRegtest = config.allowRegtest;
    config.allowRegtest = true;
    try {
      const blk = ChainService.get('blk');
      const regWallet: any = { chain: 'blk', network: 'regtest' };
      const pk = new BitcoreLibBlk.PrivateKey('regtest');
      const regBase58 = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToPublicKeyHash).toString();
      const tblkAddr = 'tblk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6';
      const blrtAddr = 'blrt1qdavt4j2sd7dlhqsavtnfxvzppw6k7qy96c082t';

      expect(() => blk.validateAddress(regWallet, blrtAddr, {})).to.not.throw();
      expect(() => blk.validateAddress(regWallet, regBase58, {})).to.not.throw();
      expect(() => blk.validateAddress(regWallet, tblkAddr, {})).to.throw('Incorrect address network');
      expect(() => blk.validateAddress(regWallet, 'blk1qvyq0cc6rahyvsazfdje0twl7ez82ndmulk8xj6', {})).to.throw('Incorrect address network');
      expect(() => blk.validateAddress(regWallet, 'not-an-address', {})).to.throw('Invalid address');
    } finally {
      config.allowRegtest = origAllowRegtest;
    }
  });

  it('estimates P2SH multisig input sizes accurately for OP_PUSHDATA1, OP_PUSHDATA2, and 3-byte varints', function() {
    const blk = ChainService.get('blk') as BlkChain;
    const p2sh22 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 2, walletN: 2 });
    const p2sh23 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 2, walletN: 3 });
    const p2sh33 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 3, walletN: 3 });
    const p2sh35 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 3, walletN: 5 });
    const p2sh88 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 8, walletN: 8 });
    const p2sh1515 = blk.getEstimatedSizeForSingleInput({ addressType: 'P2SH', requiredSignatures: 15, walletN: 15 });
    expect(p2sh22).to.be.at.least(259);
    expect(p2sh23).to.be.at.least(297);
    expect(p2sh33).to.be.at.least(370);
    expect(p2sh35).to.be.at.least(438);
    expect(p2sh88).to.be.at.least(906);
    expect(p2sh1515).to.be.at.least(1655);
  });
});
