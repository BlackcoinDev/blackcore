'use strict';

var chai = chai || require('chai');
var bitcore = require('..');
var expect = chai.expect;
var Address = bitcore.Address;
var Networks = bitcore.Networks;
var should = chai.should();
var URI = bitcore.URI;

describe('URI', function() {
  /* jshint maxstatements: 30 */

  var livenetAddr = Address.fromPublicKeyHash(Buffer.alloc(20, 0x11), Networks.livenet).toString();
  var badLivenetAddr = livenetAddr.slice(0, -1) + (livenetAddr.slice(-1) === '1' ? '2' : '1');
  var testnetAddr = Address.fromPublicKeyHash(Buffer.alloc(20, 0x22), Networks.testnet).toString();
  var testnetAddr2 = Address.fromPublicKeyHash(Buffer.alloc(20, 0x33), Networks.testnet).toString();

  it('parses uri strings correctly (test vector)', function() {
    var uri;

    URI.parse.bind(URI, 'badURI').should.throw(TypeError);
    URI.parse.bind(URI, 'bitcoin:' + livenetAddr).should.throw(TypeError);

    uri = URI.parse('blackcoin:');
    expect(uri.address).to.be.equal(undefined);
    expect(uri.amount).to.be.equal(undefined);
    expect(uri.otherParam).to.be.equal(undefined);

    uri = URI.parse('blackcoin:' + livenetAddr);
    uri.address.should.equal(livenetAddr);
    expect(uri.amount).to.be.equal(undefined);
    expect(uri.otherParam).to.be.equal(undefined);

    uri = URI.parse('blackcoin:' + livenetAddr + '?amount=123.22');
    uri.address.should.equal(livenetAddr);
    uri.amount.should.equal('123.22');
    expect(uri.otherParam).to.be.equal(undefined);

    uri = URI.parse('blackcoin:' + livenetAddr + '?amount=123.22' +
                    '&other-param=something&req-extra=param');
    uri.address.should.equal(livenetAddr);
    uri.amount.should.equal('123.22');
    uri['other-param'].should.equal('something');
    uri['req-extra'].should.equal('param');
  });

  it('URIs can be validated statically (test vector)', function() {
    URI.isValid('blackcoin:' + livenetAddr).should.equal(true);
    URI.isValid('blackcoin:' + testnetAddr).should.equal(true);

    URI.isValid('blackcoin:' + livenetAddr + '?amount=1.2')
                .should.equal(true);
    URI.isValid('blackcoin:' + livenetAddr + '?amount=1.2&other=param')
                .should.equal(true);
    URI.isValid('blackcoin:' + livenetAddr + '?amount=1.2&req-other=param',
                ['req-other']).should.equal(true);
    URI.isValid('blackcoin:' + testnetAddr2 + '?amount=0.1&' +
                'r=https%3A%2F%2Ftest.blackcoin.org%2Fi%2F6DKgf8cnJC388irbXk5hHu').should.equal(true);

    URI.isValid('bitcoin:' + livenetAddr).should.equal(false);
    URI.isValid('blackcoin:').should.equal(false);
    URI.isValid('blackcoin:badUri').should.equal(false);
    URI.isValid('blackcoin:' + badLivenetAddr + '?amount=bad').should.equal(false);
    URI.isValid('blackcoin:' + badLivenetAddr + '?amount=1.2&req-other=param')
                .should.equal(false);
    URI.isValid('blackcoin:?r=https%3A%2F%2Ftest.blackcoin.org%2Fi%2F6DKgf8cnJC388irbXk5hHu')
                .should.equal(false);
  });

  it('fails on creation with no params', function() {
    (function(){
      return new URI();
    }).should.throw(TypeError);
  });

  it('do not need new keyword', function() {
    var uri = URI('blackcoin:' + livenetAddr);
    uri.should.be.instanceof(URI);
  });

  describe('instantiation from blackcoin uri', function() {
    var uri;

    it('parses address', function() {
      uri = new URI('blackcoin:' + livenetAddr);
      uri.address.should.be.instanceof(bitcore.Address);
      uri.network.should.equal(Networks.livenet);
    });

    it('parses amount', function() {
      uri = URI.fromString('blackcoin:' + livenetAddr + '?amount=123.22');
      uri.address.toString().should.equal(livenetAddr);
      uri.amount.should.equal(12322000000);
      expect(uri.otherParam).to.be.equal(undefined);
    });

    it('parses a testnet address', function() {
      uri = new URI('blackcoin:' + testnetAddr);
      uri.address.should.be.instanceof(bitcore.Address);
      uri.network.should.equal(Networks.testnet);
    });

    it('stores unknown parameters as "extras"', function() {
      uri = new URI('blackcoin:' + livenetAddr + '?amount=1.2&other=param');
      uri.address.should.be.instanceof(bitcore.Address);
      expect(uri.other).to.be.equal(undefined);
      uri.extras.other.should.equal('param');
    });

    it('throws error when a required feature is not supported', function() {
      (function() {
        return new URI('blackcoin:' + livenetAddr + '?amount=1.2&other=param&req-required=param');
      }).should.throw(Error);
    });

    it('has no false negative when checking supported features', function() {
      uri = new URI('blackcoin:' + livenetAddr + '?amount=1.2&other=param&' +
                    'req-required=param', ['req-required']);
      uri.address.should.be.instanceof(bitcore.Address);
      uri.amount.should.equal(120000000);
      uri.extras.other.should.equal('param');
      uri.extras['req-required'].should.equal('param');
    });
  });

  it('should create instance from object', function() {
    var uri;

    uri = new URI({
      address: livenetAddr
    });
    uri.address.should.be.instanceof(bitcore.Address);
    uri.network.should.equal(Networks.livenet);

    uri = new URI({
      address: testnetAddr
    });
    uri.address.should.be.instanceof(bitcore.Address);
    uri.network.should.equal(Networks.testnet);

    uri = new URI({
      address: livenetAddr,
      amount: 120000000,
      other: 'param'
    });
    uri.address.should.be.instanceof(bitcore.Address);
    uri.amount.should.equal(120000000);
    expect(uri.other).to.be.equal(undefined);
    uri.extras.other.should.equal('param');

    (function() {
      return new URI({
        address: livenetAddr,
        'req-required': 'param'
      });
    }).should.throw(Error);

    uri = new URI({
      address: livenetAddr,
      amount: 120000000,
      other: 'param',
      'req-required': 'param'
    }, ['req-required']);
    uri.address.should.be.instanceof(bitcore.Address);
    uri.amount.should.equal(120000000);
    uri.extras.other.should.equal('param');
    uri.extras['req-required'].should.equal('param');
  });

  it('should support double slash scheme', function() {
    var uri = new URI('blackcoin://' + livenetAddr);
    uri.address.toString().should.equal(livenetAddr);
  });

  it('should input/output String', function() {
    var str = 'blackcoin:' + livenetAddr + '?' +
              'message=Donation%20for%20project%20xyz&label=myLabel&other=xD';
    URI.fromString(str).toString().should.equal(str);
  });

  it('should input/output JSON', function() {
    var json = JSON.stringify({
      address: livenetAddr,
      message: 'Donation for project xyz',
      label: 'myLabel',
      other: 'xD'
    });
    JSON.stringify(URI.fromObject(JSON.parse(json))).should.equal(json);
  });

  it('should support numeric amounts', function() {
    var uri = new URI('blackcoin:' + livenetAddr + '?amount=12.10001');
    expect(uri.amount).to.be.equal(1210001000);
  });

  it('should support extra arguments', function() {
    var uri = new URI('blackcoin:' + livenetAddr + '?' +
                      'message=Donation%20for%20project%20xyz&label=myLabel&other=xD');

    should.exist(uri.message);
    uri.message.should.equal('Donation for project xyz');

    should.exist(uri.label);
    uri.label.should.equal('myLabel');

    should.exist(uri.extras.other);
    uri.extras.other.should.equal('xD');
  });

  it('should generate a valid URI', function() {
    new URI({
      address: livenetAddr,
    }).toString().should.equal(
      'blackcoin:' + livenetAddr
    );

    new URI({
      address: livenetAddr,
      amount: 110001000,
      message: 'Hello World',
      something: 'else'
    }).toString().should.equal(
      'blackcoin:' + livenetAddr + '?amount=1.10001&message=Hello%20World&something=else'
    );
  });

  it('should be case insensitive to protocol', function() {
    var uri1 = new URI('bLaCkCoIn:' + livenetAddr);
    var uri2 = new URI('blackcoin:' + livenetAddr);

    uri1.address.toString().should.equal(uri2.address.toString());
  });

  it('writes correctly the "r" parameter on string serialization', function() {
    var originalString = 'blackcoin:' + testnetAddr2 + '?amount=0.1&' +
                         'r=https%3A%2F%2Ftest.blackcoin.org%2Fi%2F6DKgf8cnJC388irbXk5hHu';
    var uri = new URI(originalString);
    uri.toString().should.equal(originalString);
  });

  it('displays nicely on the console (#inspect)', function() {
    var uri = 'blackcoin:' + livenetAddr;
    var instance = new URI(uri);
    instance.inspect().should.equal('<URI: ' + uri + '>');
  });

  it('fails early when fromString isn\'t provided a string', function() {
    expect(function() {
      return URI.fromString(1);
    }).to.throw();
  });

  it('fails early when fromJSON isn\'t provided a valid JSON string', function() {
    expect(function() {
      return URI.fromJSON('¹');
    }).to.throw();
  });
});
