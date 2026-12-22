'use strict';

var expect = require('chai').expect;
var should = require('chai').should();
var bitcore = require('..');
var networks = bitcore.Networks;

describe('Networks', function() {

  var customnet;

  it('should contain only livenet, testnet, and regtest', function() {
    should.exist(networks.livenet);
    should.exist(networks.mainnet);
    should.exist(networks.testnet);
    should.exist(networks.regtest);
    should.exist(networks.defaultNetwork);
    networks.mainnet.should.equal(networks.livenet);
    should.equal(networks.testnet3, undefined);
    should.equal(networks.testnet4, undefined);
    should.equal(networks.signet, undefined);
  });

  it('should not replace testnet network with regtest', function() {
    const beforeEnable = networks.testnet;
    networks.enableRegtest();
    networks.testnet.should.deep.equal(beforeEnable);

    networks.disableRegtest();
    networks.testnet.should.deep.equal(beforeEnable);
  });

  it('will get network based on string "regtest" and "mainnet" values', function() {
    networks.get('regtest').should.equal(networks.regtest);
    networks.get('mainnet').should.equal(networks.livenet);
    networks.get('testnet').should.equal(networks.testnet);
  });

  it('should be able to define a custom Network', function() {
    var custom = {
      name: 'customnet',
      alias: 'mynet',
      pubkeyhash: 0x10,
      privatekey: 0x90,
      scripthash: 0x08,
      xpubkey: 0x0278b20e,
      xprivkey: 0x0278ade4,
      networkMagic: 0xe7beb4d4,
      port: 20001,
      dnsSeeds: [
        'localhost',
        'mynet.localhost'
      ]
    };
    networks.add(custom);
    customnet = networks.get('customnet');
    for (var key in custom) {
      if (key !== 'networkMagic') {
        customnet[key].should.equal(custom[key]);
      } else {
        var expected = Buffer.from('e7beb4d4', 'hex');
        customnet[key].should.deep.equal(expected);
      }
    }
  });

  it('can remove a custom network', function() {
    networks.remove(customnet);
    var net = networks.get('customnet');
    should.equal(net, undefined);
  });

  it('should not set a network map for an undefined value', function() {
    var custom = {
      name: 'somenet',
      pubkeyhash: 0x13,
      privatekey: 0x93,
      scripthash: 0x11,
      xpubkey: 0x0278b20f,
      xprivkey: 0x0278ade5,
      networkMagic: 0xe7beb4d5,
      port: 20008,
      dnsSeeds: [
        'somenet.localhost'
      ]
    };
    networks.add(custom);
    var network = networks.get(undefined);
    should.not.exist(network);
    var somenet = networks.get('somenet');
    should.exist(somenet);
    somenet.name.should.equal('somenet');
  });

  it('can remove a custom network by name', function() {
    var net = networks.get('somenet');
    should.exist(net);
    networks.remove('somenet');
    net = networks.get('somenet');
    should.equal(net, undefined);
  });

  var constants = ['name', 'alias', 'pubkeyhash', 'scripthash', 'bech32prefix', 'xpubkey', 'xprivkey', 'networkMagic', 'port'];

  constants.forEach(function(key){
    it('should have constant ' + key + ' for livenet, testnet, and regtest', function(){
      networks.livenet.hasOwnProperty(key).should.equal(true);
      networks.testnet.hasOwnProperty(key).should.equal(true);
      networks.regtest.hasOwnProperty(key).should.equal(true);
    });
  });

  it('tests only for the specified key', function() {
    expect(networks.get(0x6f, 'pubkeyhash')).to.equal(networks.testnet);
    expect(networks.get(0x6f, 'privatekey')).to.equal(undefined);
  });

  it('can test for multiple keys', function() {
    expect(networks.get(0x6f, ['pubkeyhash', 'scripthash'])).to.equal(networks.testnet);
    expect(networks.get(0xc4, ['pubkeyhash', 'scripthash'])).to.equal(networks.testnet);
    expect(networks.get(0x6f, ['privatekey', 'port'])).to.equal(undefined);
  });

  it('converts to string using the "name" property', function() {
    networks.livenet.toString().should.equal('livenet');
    networks.testnet.toString().should.equal('testnet');
    networks.regtest.toString().should.equal('regtest');
  });

  it('network object should be immutable', function() {
    expect(networks.testnet.name).to.equal('testnet');
    var fn = function() { networks.testnet.name = 'livenet'; };
    expect(fn).to.throw(TypeError);
  });

  it('should have Blackcoin network magic, ports, and bech32 prefixes', function() {
    var buffUtil = require('../lib/util/buffer');
    buffUtil.isBuffer(networks.livenet.networkMagic).should.equal(true);
    networks.livenet.networkMagic.toString('hex').should.equal('70352205');
    networks.livenet.port.should.equal(15714);
    networks.livenet.bech32prefix.should.equal('blk');

    buffUtil.isBuffer(networks.testnet.networkMagic).should.equal(true);
    networks.testnet.networkMagic.toString('hex').should.equal('cdf2c0ef');
    networks.testnet.port.should.equal(25714);
    networks.testnet.bech32prefix.should.equal('tblk');

    buffUtil.isBuffer(networks.regtest.networkMagic).should.equal(true);
    networks.regtest.networkMagic.toString('hex').should.equal('70352206');
    networks.regtest.port.should.equal(35714);
    networks.regtest.bech32prefix.should.equal('blrt');
    networks.regtest.dnsSeeds.should.deep.equal([]);
  });

});
