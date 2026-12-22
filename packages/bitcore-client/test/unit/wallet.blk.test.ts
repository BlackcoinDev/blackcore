import { expect } from 'chai';
import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { Wallet } from '../../src/wallet';

describe('Wallet BLK support', function() {
  it('treats BLK as a UTXO chain backed by BitcoreLibBlk', function() {
    const blkWallet = Object.assign(Object.create(Wallet.prototype), { chain: 'BLK' }) as Wallet;
    expect(blkWallet.isUtxoChain()).to.equal(true);
    expect(blkWallet.getLib()).to.equal(BitcoreLibBlk);
  });

  it('derives BLK addresses for p2pkh, p2sh, p2wpkh, and p2tr across mainnet (10) and regtest (1)', async function() {
    const mainHd = new BitcoreLibBlk.HDPrivateKey('livenet');
    const regHd = new BitcoreLibBlk.HDPrivateKey('regtest');

    const derive = async (network: string, masterKey: string, addressType: string) => {
      const w = Object.assign(Object.create(Wallet.prototype), {
        chain: 'BLK',
        network,
        addressType,
        addressIndex: 0,
        unlocked: { masterKey }
      }) as Wallet;
      return w.derivePrivateKey(false, 0);
    };

    expect((await derive('mainnet', mainHd.toString(), 'p2pkh')).address).to.match(/^B/);
    expect((await derive('mainnet', mainHd.toString(), 'p2sh')).address).to.match(/^b/);
    expect((await derive('mainnet', mainHd.toString(), 'p2wpkh')).address).to.match(/^blk1q/);
    expect((await derive('mainnet', mainHd.toString(), 'taproot')).address).to.match(/^blk1p/);

    expect((await derive('regtest', regHd.toString(), 'p2wpkh')).address).to.match(/^blrt1q/);
    expect((await derive('regtest', regHd.toString(), 'taproot')).address).to.match(/^blrt1p/);
  });
});
