'use strict';

import { expect } from 'chai';
import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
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
  });
});
