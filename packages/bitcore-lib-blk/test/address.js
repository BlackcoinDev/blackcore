'use strict';

/* jshint maxstatements: 30 */

const chai = require('chai');
const should = chai.should();
const expect = chai.expect;

const bitcore = require('..');
const Address = bitcore.Address;
const Networks = bitcore.Networks;
const PrivateKey = bitcore.PrivateKey;
const Script = bitcore.Script;

const keyIoValid = require('./data/blackcoind/key_io_valid.json');
const keyIoInvalid = require('./data/blackcoind/key_io_invalid.json');

function mapChain(chain) {
  if (chain === 'main') return 'livenet';
  if (chain === 'test') return 'testnet';
  return 'regtest';
}

function typeFromScriptHex(hex) {
  if (hex.startsWith('76a9')) return 'pubkeyhash';
  if (hex.startsWith('a914')) return 'scripthash';
  if (hex.startsWith('0014')) return 'witnesspubkeyhash';
  if (hex.startsWith('0020')) return 'witnessscripthash';
  if (hex.startsWith('5120')) return 'taproot';
  return undefined;
}

describe('Address (Blackcoin vectors)', function() {
  const base58Addrs = keyIoValid.filter(d => !d[2].isPrivkey && (d[1].startsWith('76a9') || d[1].startsWith('a914')));
  const mainP2pkh = base58Addrs.filter(d => d[2].chain === 'main' && d[1].startsWith('76a9')).map(d => d[0]);
  const mainP2sh = base58Addrs.filter(d => d[2].chain === 'main' && d[1].startsWith('a914')).map(d => d[0]);
  const testP2pkh = base58Addrs.filter(d => d[2].chain === 'test' && d[1].startsWith('76a9')).map(d => d[0]);
  const testP2sh = base58Addrs.filter(d => d[2].chain === 'test' && d[1].startsWith('a914')).map(d => d[0]);
  const regP2pkh = base58Addrs.filter(d => d[2].chain === 'regtest' && d[1].startsWith('76a9')).map(d => d[0]);
  const regP2sh = base58Addrs.filter(d => d[2].chain === 'regtest' && d[1].startsWith('a914')).map(d => d[0]);

  it('can\'t build without data', function() {
    expect(function() {
      return new Address();
    }).to.throw('First argument is required, please include address data.');
  });

  it('throws on bad network param', function() {
    expect(function() {
      return new Address(mainP2pkh[0], 'badnet', 'pubkeyhash');
    }).to.throw();
  });

  it('throws on bad type param', function() {
    expect(function() {
      return new Address(mainP2pkh[0], 'livenet', 'pubkey');
    }).to.throw();
  });

  describe('blackmored key_io compliance (Base58)', function() {
    base58Addrs.forEach(function(d) {
      const network = mapChain(d[2].chain);
      const type = typeFromScriptHex(d[1]);
      it('validates ' + d[0] + ' (' + network + ' ' + type + ')', function() {
        const addr = new Address(d[0], network, type);
        addr.toString().should.equal(d[0]);
        addr.network.name.should.equal(network);
        Script.fromAddress(addr).toHex().should.equal(d[1]);
      });
    });

    keyIoValid.filter(d => d[2].isPrivkey).forEach(function(d) {
      const network = mapChain(d[2].chain);
      it('parses WIF ' + d[0].slice(0, 8) + '... (' + network + ')', function() {
        const key = PrivateKey.fromWIF(d[0]);
        key.toString().should.equal(d[1]);
        key.compressed.should.equal(d[2].isCompressed);
      });
    });

    keyIoInvalid.forEach(function(d) {
      if (typeof d[0] === 'string' && d[0].length > 0) {
        it('rejects invalid input ' + d[0].slice(0, 12) + '...', function() {
          expect(function() {
            return new Address(d[0]);
          }).to.throw(Error);
        });
      }
    });
  });

  describe('network validation', function() {
    it('accepts livenet addresses under livenet/mainnet and rejects under testnet/regtest', function() {
      for (const addr of mainP2pkh.concat(mainP2sh)) {
        Address.isValid(addr, 'livenet').should.equal(true);
        Address.isValid(addr, 'mainnet').should.equal(true);
        Address.isValid(addr, 'testnet').should.equal(false);
        Address.isValid(addr, 'regtest').should.equal(false);
      }
    });

    it('accepts testnet and regtest Base58 addresses explicitly and rejects under mainnet', function() {
      for (const addr of testP2pkh.concat(testP2sh)) {
        Address.isValid(addr, 'testnet').should.equal(true);
        Address.isValid(addr, 'mainnet').should.equal(false);
      }
      for (const addr of regP2pkh.concat(regP2sh)) {
        Address.isValid(addr, 'regtest').should.equal(true);
        Address.isValid(addr, 'mainnet').should.equal(false);
      }
    });

    it('handles surrounding whitespace and round-trips through object/buffer', function() {
      const padded = '  \t' + mainP2pkh[0] + ' \n';
      const addr = new Address(padded, 'livenet');
      addr.toString().should.equal(mainP2pkh[0]);
      Address.fromObject(addr.toObject()).toString().should.equal(mainP2pkh[0]);
      Address.fromBuffer(addr.toBuffer()).toString().should.equal(mainP2pkh[0]);
      addr.inspect().should.equal('<Address: ' + mainP2pkh[0] + ', type: pubkeyhash, network: livenet>');
    });

    it('creates valid Blackcoin P2PKH addresses from PrivateKey on all 3 networks', function() {
      const key = new PrivateKey();
      key.toAddress(Networks.livenet).toString()[0].should.equal('B');
      Address.isValid(key.toAddress(Networks.testnet).toString(), 'testnet').should.equal(true);
      Address.isValid(key.toAddress(Networks.regtest).toString(), 'regtest').should.equal(true);
    });
  });
});
