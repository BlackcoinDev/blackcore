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

  it('creates regtest BLK wallets from a mnemonic with Blackcoin xpub bytes and derives addresses (lite & non-lite)', async function() {
    const phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const makeMemoryStorage = () => {
      const wallets = new Map<string, any>();
      return {
        loadWallet: async ({ name }) => wallets.get(name) || null,
        saveWallet: async ({ wallet }) => { wallets.set(wallet.name, wallet); },
        addKeys: async () => {},
        addKeysSafe: async () => {},
        updateWallet: async () => {}
      } as any;
    };

    for (const lite of [false, true]) {
      const storage = makeMemoryStorage();
      const origWrite = process.stdout.write;
      process.stdout.write = (() => true) as any;
      let wallet: Wallet;
      try {
        wallet = await Wallet.create({
          name: `blk-regtest-${lite ? 'lite' : 'full'}`,
          chain: 'BLK',
          network: 'regtest',
          phrase,
          password: 'pw',
          addressType: 'p2wpkh',
          lite,
          storage,
          baseUrl: 'http://127.0.0.1:0/api'
        } as any);
      } finally {
        process.stdout.write = origWrite;
      }

      expect(wallet.xPubKey).to.match(/^xpub/);
      expect(() => new BitcoreLibBlk.HDPublicKey(wallet.xPubKey, 'regtest')).to.not.throw();
      expect(wallet.deriveAddress(0, false)).to.match(/^blrt1q/);

      (wallet as any).client = { importAddresses: async () => {} };
      if (!lite) {
        await wallet.unlock('pw');
      }
      const pair = await wallet.nextAddressPair(true);
      expect(pair).to.have.lengthOf(2);
      expect(pair[0]).to.match(/^blrt1q/);
      expect(pair[1]).to.match(/^blrt1q/);
    }
  });

  it('keeps Wallet.create working for BTC, BCH, LTC, and DOGE', async function() {
    const phrase = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    for (const chain of ['BTC', 'BCH', 'LTC', 'DOGE']) {
      const wallets = new Map<string, any>();
      const storage = {
        loadWallet: async ({ name }) => wallets.get(name) || null,
        saveWallet: async ({ wallet }) => { wallets.set(wallet.name, wallet); },
        addKeys: async () => {},
        addKeysSafe: async () => {},
        updateWallet: async () => {}
      } as any;
      const origWrite = process.stdout.write;
      process.stdout.write = (() => true) as any;
      try {
        const wallet = await Wallet.create({
          name: `compat-${chain.toLowerCase()}`,
          chain,
          network: 'mainnet',
          phrase,
          password: 'pw',
          storage,
          baseUrl: 'http://127.0.0.1:0/api'
        } as any);
        expect(wallet.xPubKey).to.be.a('string').and.not.empty;
      } finally {
        process.stdout.write = origWrite;
      }
    }
  });
});
