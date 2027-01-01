'use strict';

import { expect } from 'chai';
import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { API } from '../src/lib/api';
import { Utils } from '../src/lib/common';
import { Key } from '../src/lib/key';
import { Verifier } from '../src/lib/verifier';

describe('BLK (Blackcoin) BWC support', function() {
  const key = new Key({
    seedData: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
    seedType: 'mnemonic'
  });

  it('uses SLIP-0044 coin type 10 on livenet and 1 on testnet/regtest', function() {
    expect(key.getBaseAddressDerivationPath({ chain: 'blk', network: 'livenet', n: 1, account: 0 }))
      .to.equal("m/44'/10'/0'");
    expect(key.getBaseAddressDerivationPath({ chain: 'blk', network: 'testnet', n: 1, account: 0 }))
      .to.equal("m/44'/1'/0'");
    expect(key.getBaseAddressDerivationPath({ chain: 'blk', network: 'regtest', n: 1, account: 0 }))
      .to.equal("m/44'/1'/0'");

    const mainCreds = key.createCredentials(null, { coin: 'blk', network: 'livenet', account: 0, n: 1 });
    const testCreds = key.createCredentials(null, { coin: 'blk', network: 'testnet', account: 0, n: 1 });
    const regCreds = key.createCredentials(null, { coin: 'blk', network: 'regtest', account: 0, n: 1 });

    expect(mainCreds.getRootPath()).to.equal("m/44'/10'/0'");
    expect(testCreds.getRootPath()).to.equal("m/44'/1'/0'");
    expect(regCreds.getRootPath()).to.equal("m/44'/1'/0'");
  });

  it('validates publicKeyRing completeness for BLK wallets', function() {
    const single = key.createCredentials(null, { coin: 'blk', network: 'regtest', account: 0, n: 1 });
    expect(single.isComplete()).to.equal(true);

    const multi = key.createCredentials(null, { coin: 'blk', network: 'regtest', account: 0, m: 2, n: 2 });
    expect(multi.isComplete()).to.equal(false);
  });

  it('recognizes blk chain and parses Blackcoin addresses across all 3 networks', function() {
    expect(Utils.getChain('blk')).to.equal('blk');
    expect(Utils.isUtxoChain('blk')).to.equal(true);
    expect(new BitcoreLibBlk.Address('BKKXLHc4fZxYgnQTdmFVyev1iZzTZL3vPg', 'livenet').network.name).to.equal('livenet');
    expect(new BitcoreLibBlk.Address('blk1qvyq0cc6rahyvsazfdje0twl7ez82ndmulk8xj6', 'livenet').network.name).to.equal('livenet');
    expect(new BitcoreLibBlk.Address('tblk1qcrh3yqn4nlleplcez2yndq2ry8h9ncg3ldtse6', 'testnet').network.name).to.equal('testnet');
    expect(new BitcoreLibBlk.Address('blrt1qdavt4j2sd7dlhqsavtnfxvzppw6k7qy96c082t', 'regtest').network.name).to.equal('regtest');
  });

  it('canonicalizes equivalent Blackcoin Bech32 addresses in Verifier.checkPaypro', function() {
    const lower = 'blk1qvyq0cc6rahyvsazfdje0twl7ez82ndmulk8xj6';
    const upper = lower.toUpperCase();
    const txp: any = {
      version: 3,
      coin: 'blk',
      chain: 'blk',
      network: 'livenet',
      amount: 100000,
      outputs: [{ toAddress: lower, amount: 100000 }]
    };
    const payproOk: any = {
      chain: 'blk',
      network: 'livenet',
      instructions: [{ toAddress: upper, amount: 100000 }]
    };
    expect(Verifier.checkPaypro(txp, payproOk)).to.equal(true);

    // Invalid address must fail verification
    const payproBad: any = {
      chain: 'blk',
      network: 'livenet',
      instructions: [{ toAddress: 'not-a-blackcoin-address', amount: 100000 }]
    };
    expect(Verifier.checkPaypro(txp, payproBad)).to.equal(false);

    // Sanity check BitcoreLibBlk instance matches
    expect(new BitcoreLibBlk.Address(lower, 'livenet').toString()).to.equal(lower);
  });

  it('always builds v2 transactions for BLK even when txp.version <= 3', function() {
    const pk = new BitcoreLibBlk.PrivateKey('regtest');
    const addr = pk.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
    const script = BitcoreLibBlk.Script.buildWitnessV0Out(pk.publicKey).toHex();
    const tx = Utils.buildTx({
      version: 3,
      coin: 'blk',
      chain: 'blk',
      network: 'regtest',
      addressType: 'P2WPKH',
      requiredSignatures: 1,
      enableRBF: true,
      outputs: [{ toAddress: addr, amount: 100000 }],
      outputOrder: [0, 1],
      changeAddress: { address: addr, path: 'm/1/0' },
      inputs: [{
        txid: 'aa'.repeat(32),
        vout: 0,
        address: addr,
        scriptPubKey: script,
        satoshis: 500000,
        path: 'm/0/0'
      }],
      fee: 14100
    });
    expect(tx.version).to.equal(2);
    expect(tx.inputs.every((input: any) => input.sequenceNumber === 0xffffffff)).to.equal(true);
  });

  it('serializes BLK regtest extended keys with livenet xpub/xprv bytes', function() {
    const regCreds = key.createCredentials(null, { coin: 'blk', chain: 'blk', network: 'regtest', account: 0, n: 1 });
    expect(regCreds.xPubKey).to.match(/^xpub/);
    expect(() => new BitcoreLibBlk.HDPublicKey(regCreds.xPubKey, 'regtest')).to.not.throw();

    const testCreds = key.createCredentials(null, { coin: 'blk', chain: 'blk', network: 'testnet', account: 0, n: 1 });
    expect(testCreds.xPubKey).to.match(/^tpub/);
    expect(() => new BitcoreLibBlk.HDPublicKey(testCreds.xPubKey, 'testnet')).to.not.throw();
  });

  it('recovers BLK P2WPKH, P2TR, and P2WSH addressType in serverAssistedImport', async function() {
    const words = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const blkKey = new Key({ seedData: words, seedType: 'mnemonic' });
    const blkSingle = blkKey.createCredentials(null, { coin: 'blk', chain: 'blk', network: 'livenet', account: 0, n: 1 });
    const blkMulti = blkKey.createCredentials(null, { coin: 'blk', chain: 'blk', network: 'livenet', account: 0, m: 2, n: 2 });
    const otherKey = new Key({ seedType: 'new' });
    let existCalls = 0;
    const makeFakeClient = () => ({
      baseUrl: 'http://127.0.0.1:0/bws/api',
      transports: [],
      log: null,
      emit: () => {},
      request: {
        setCredentials: () => {},
        post: async (_url: string, _body: any) => {
          existCalls++;
          return { body: existCalls === 1 ? [blkSingle.copayerId, blkMulti.copayerId] : [] };
        }
      },
      bulkClient: {
        getStatusAll: async (credsList: any[]) => {
          const singleCreds = credsList.find(c => c.chain === 'blk' && c.network === 'livenet' && c.n === 1);
          const multiCreds = credsList.find(c => c.chain === 'blk' && c.network === 'livenet' && c.n === 2);
          const otherCreds = otherKey.createCredentials(null, { coin: 'blk', chain: 'blk', network: 'livenet', account: 0, m: 2, n: 2 });
          const makeSingle = (id: string, addressType: string) => ({
            success: true,
            status: {
              preferences: {},
              wallet: {
                id,
                name: id,
                m: 1,
                n: 1,
                status: 'complete',
                addressType,
                copayers: [{
                  id: singleCreds.copayerId,
                  name: 'me',
                  xPubKey: singleCreds.xPubKey,
                  requestPubKey: singleCreds.requestPubKey,
                  requestPubKeys: [{ key: singleCreds.requestPubKey, signature: 'sig' }]
                }]
              }
            }
          });
          const makeMulti = (id: string, addressType: string) => ({
            success: true,
            status: {
              preferences: {},
              wallet: {
                id,
                name: id,
                m: 2,
                n: 2,
                status: 'complete',
                addressType,
                copayers: [
                  {
                    id: multiCreds.copayerId,
                    name: 'me',
                    xPubKey: multiCreds.xPubKey,
                    requestPubKey: multiCreds.requestPubKey,
                    requestPubKeys: [{ key: multiCreds.requestPubKey, signature: 'sig' }]
                  },
                  {
                    id: otherCreds.copayerId,
                    name: 'peer',
                    xPubKey: otherCreds.xPubKey,
                    requestPubKey: otherCreds.requestPubKey,
                    requestPubKeys: [{ key: otherCreds.requestPubKey, signature: 'sig' }]
                  }
                ]
              }
            }
          });
          return [
            makeSingle('blk-p2wpkh', 'P2WPKH'),
            makeSingle('blk-p2tr', 'P2TR'),
            makeMulti('blk-p2wsh', 'P2WSH')
          ];
        }
      }
    });

    const origClone = API.clone;
    const fakeClient: any = makeFakeClient();
    (API as any).clone = () => {
      const c = new API({ baseUrl: fakeClient.baseUrl, doNotVerifyPayPro: true });
      (c as any).request = fakeClient.request;
      (c as any).bulkClient = fakeClient.bulkClient;
      (c as any)._processStatus = () => {};
      return c;
    };
    try {
      const apiClient = new API({ baseUrl: fakeClient.baseUrl, doNotVerifyPayPro: true });
      const res = await API.serverAssistedImport({ words }, apiClient);
      const byId = Object.fromEntries(res.clients.map(c => [c.credentials.walletId, c.credentials.addressType]));
      expect(byId['blk-p2wpkh']).to.equal('P2WPKH');
      expect(byId['blk-p2tr']).to.equal('P2TR');
      expect(byId['blk-p2wsh']).to.equal('P2WSH');
    } finally {
      (API as any).clone = origClone;
    }
  });
});
