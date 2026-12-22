'use strict';

/* jshint maxstatements: 30 */

const chai = require('chai');
const should = chai.should();
const expect = chai.expect;

const bitcore = require('..');
const Address = bitcore.Address;
const Networks = bitcore.Networks;
const PublicKey = bitcore.PublicKey;
const Script = bitcore.Script;

const keyIoValid = require('./data/blackcoind/key_io_valid.json');

function mapChain(chain) {
  if (chain === 'main') return 'livenet';
  if (chain === 'test') return 'testnet';
  return 'regtest';
}

function typeFromScriptHex(hex) {
  if (hex.startsWith('0014')) return Address.PayToWitnessPublicKeyHash;
  if (hex.startsWith('0020')) return Address.PayToWitnessScriptHash;
  if (hex.startsWith('5120')) return Address.PayToTaproot;
  return undefined;
}

describe('Witness & Taproot Address (Blackcoin vectors)', function() {
  const witnessAddrs = keyIoValid.filter(d => !d[2].isPrivkey && !d[1].startsWith('76a9') && !d[1].startsWith('a914'));
  const mainWitness = witnessAddrs.filter(d => d[2].chain === 'main');
  const testWitness = witnessAddrs.filter(d => d[2].chain === 'test');
  const regWitness = witnessAddrs.filter(d => d[2].chain === 'regtest');

  describe('blackmored key_io compliance (bech32 / bech32m)', function() {
    witnessAddrs.forEach(function(d) {
      const network = mapChain(d[2].chain);
      const type = typeFromScriptHex(d[1]);
      it('validates ' + d[0] + ' (' + network + ' ' + type + ')', function() {
        const addr = new Address(d[0], network, type);
        addr.toString().should.equal(d[0]);
        addr.network.should.equal(Networks.get(network));
        addr.type.should.equal(type);
        Script.fromAddress(addr).toHex().should.equal(d[1]);
        Address.fromScript(new Script(d[1]), network).toString().should.equal(d[0]);
      });
    });
  });

  describe('strict HRP network matching', function() {
    it('rejects mainnet blk1... addresses under testnet and regtest', function() {
      for (const d of mainWitness) {
        Address.isValid(d[0], 'mainnet').should.equal(true);
        Address.isValid(d[0], 'testnet').should.equal(false);
        Address.isValid(d[0], 'regtest').should.equal(false);
      }
    });

    it('rejects testnet tblk1... addresses under mainnet and regtest', function() {
      for (const d of testWitness) {
        Address.isValid(d[0], 'testnet').should.equal(true);
        Address.isValid(d[0], 'mainnet').should.equal(false);
        Address.isValid(d[0], 'regtest').should.equal(false);
      }
    });

    it('rejects regtest blrt1... addresses under mainnet and testnet', function() {
      for (const d of regWitness) {
        Address.isValid(d[0], 'regtest').should.equal(true);
        Address.isValid(d[0], 'mainnet').should.equal(false);
        Address.isValid(d[0], 'testnet').should.equal(false);
      }
    });

    it('rejects invalid checksums and type mismatches', function() {
      const sample = mainWitness[0][0];
      const bad = sample.slice(0, -1) + (sample.slice(-1) === 'q' ? 'p' : 'q');
      should.exist(Address.getValidationError(bad, 'livenet'));
      should.exist(Address.getValidationError(sample, 'livenet', Address.PayToWitnessScriptHash));
    });
  });

  describe('derivation & encoding', function() {
    it('encodes P2WPKH and P2TR with blk / tblk / blrt HRPs', function() {
      const pubkey = new PublicKey('0285e9737a74c30a873f74df05124f2aa6f53042c2fc0a130d6cbd7d16b944b004');
      Address.fromPublicKey(pubkey, Networks.livenet, Address.PayToWitnessPublicKeyHash).toString().startsWith('blk1q').should.equal(true);
      Address.fromPublicKey(pubkey, Networks.testnet, Address.PayToWitnessPublicKeyHash).toString().startsWith('tblk1q').should.equal(true);
      Address.fromPublicKey(pubkey, Networks.regtest, Address.PayToWitnessPublicKeyHash).toString().startsWith('blrt1q').should.equal(true);
      Address.fromPublicKey(pubkey, Networks.livenet, Address.PayToTaproot).toString().startsWith('blk1p').should.equal(true);
      Address.fromPublicKey(pubkey, Networks.testnet, Address.PayToTaproot).toString().startsWith('tblk1p').should.equal(true);
      Address.fromPublicKey(pubkey, Networks.regtest, Address.PayToTaproot).toString().startsWith('blrt1p').should.equal(true);
    });

    it('rejects uncompressed pubkeys for witness addresses', function() {
      const pubkey = new PublicKey('0485e9737a74c30a873f74df05124f2aa6f53042c2fc0a130d6cbd7d16b944b00' +
        '4833fef26c8be4c4823754869ff4e46755b85d851077771c220e2610496a29d98');
      expect(function() {
        return Address.fromPublicKey(pubkey, 'livenet', Address.PayToWitnessPublicKeyHash);
      }).to.throw('Witness addresses must use compressed public keys.');
    });

    it('creates P2WSH multisig addresses on all 3 Blackcoin networks', function() {
      const publics = [
        '02da5798ed0c055e31339eb9b5cef0d3c0ccdec84a62e2e255eb5c006d4f3e7f5b',
        '0272073bf0287c4469a2a011567361d42529cd1a72ab0d86aa104ecc89342ffeb0',
        '02738a516a78355db138e8119e58934864ce222c553a5407cf92b9c1527e03c1a2'
      ];
      Address.createMultisig(publics, 2, Networks.livenet, null, Address.PayToWitnessScriptHash).toString().startsWith('blk1q').should.equal(true);
      Address.createMultisig(publics, 2, Networks.testnet, null, Address.PayToWitnessScriptHash).toString().startsWith('tblk1q').should.equal(true);
      Address.createMultisig(publics, 2, Networks.regtest, null, Address.PayToWitnessScriptHash).toString().startsWith('blrt1q').should.equal(true);
    });
  });
});
