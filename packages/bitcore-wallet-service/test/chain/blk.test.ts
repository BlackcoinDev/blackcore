'use strict';

import { expect } from 'chai';
import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { ChainService } from '../../src/lib/chain';
import { BlkChain } from '../../src/lib/chain/blk';
import { BlockChainExplorer } from '../../src/lib/blockchainexplorer';
import { Common } from '../../src/lib/common';
import { Address } from '../../src/lib/model/address';
import { TxProposal } from '../../src/lib/model/txproposal';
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
    // Limitation: testnet/regtest Base58 prefixes (111/196) are shared with BTC/LTC,
    // so single-arg getAddressCoin() matches 'btc' first; pass chain/network explicitly instead.
    expect(Utils.getAddressCoin('n4Pwd9oG5Y5tRnPbX84J95tRJhMeJHvcrK')).to.equal('btc');
    expect(Utils.getAddressCoin('2N2hsoyTGgVVX7WvC5u1EB3QbuQ6LPaVL8r')).to.equal('btc');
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

  it('registers BitcoreLibBlk in Address.Bitcore and configures default V8 explorer entries', function() {
    expect(Address.Bitcore.blk).to.equal(BitcoreLibBlk);
    expect(config.blockchainExplorerOpts.blk.livenet).to.exist;
    expect(config.blockchainExplorerOpts.blk.testnet).to.exist;
    expect(() => BlockChainExplorer({ chain: 'blk', network: 'livenet' })).to.not.throw();
    expect(() => BlockChainExplorer({ chain: 'blk', network: 'testnet' })).to.not.throw();
  });
});
