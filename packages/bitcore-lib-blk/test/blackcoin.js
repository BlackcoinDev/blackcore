'use strict';

const chai = require('chai');

const expect = chai.expect;
const should = chai.should();

const bitcore = require('../');

const Address = bitcore.Address;
const Block = bitcore.Block;
const BlockHeader = bitcore.BlockHeader;
const BufferWriter = bitcore.encoding.BufferWriter;
const Hash = bitcore.crypto.Hash;
const Message = bitcore.Message;
const Networks = bitcore.Networks;
const PrivateKey = bitcore.PrivateKey;
const Script = bitcore.Script;
const Signature = bitcore.crypto.Signature;
const Transaction = bitcore.Transaction;
const URI = bitcore.URI;
const sighash = require('../lib/transaction/sighash');
const sighashWitness = require('../lib/transaction/sighashwitness');

describe('Blackcoin (bitcore-lib-blk)', function() {
  describe('Networks', function() {
    it('defines only livenet (mainnet), testnet, and regtest', function() {
      expect(Networks.livenet).to.exist;
      expect(Networks.mainnet).to.equal(Networks.livenet);
      expect(Networks.get('mainnet')).to.equal(Networks.livenet);
      expect(Networks.testnet).to.exist;
      expect(Networks.regtest).to.exist;
      expect(Networks.testnet3).to.equal(undefined);
      expect(Networks.testnet4).to.equal(undefined);
      expect(Networks.signet).to.equal(undefined);
    });

    it('matches blackcoin-more-284 chainparams', function() {
      expect(Networks.livenet.port).to.equal(15714);
      expect(Networks.livenet.networkMagic.toString('hex')).to.equal('70352205');
      expect(Networks.livenet.pubkeyhash).to.equal(25);
      expect(Networks.livenet.scripthash).to.equal(85);
      expect(Networks.livenet.privatekey).to.equal(153);
      expect(Networks.livenet.bech32prefix).to.equal('blk');
      expect(Networks.livenet.xpubkey).to.equal(0x0488b21e);
      expect(Networks.livenet.xprivkey).to.equal(0x0488ade4);

      expect(Networks.testnet.port).to.equal(25714);
      expect(Networks.testnet.networkMagic.toString('hex')).to.equal('cdf2c0ef');
      expect(Networks.testnet.pubkeyhash).to.equal(111);
      expect(Networks.testnet.scripthash).to.equal(196);
      expect(Networks.testnet.privatekey).to.equal(239);
      expect(Networks.testnet.bech32prefix).to.equal('tblk');
      expect(Networks.testnet.xpubkey).to.equal(0x043587cf);
      expect(Networks.testnet.xprivkey).to.equal(0x04358394);

      expect(Networks.regtest.port).to.equal(35714);
      expect(Networks.regtest.networkMagic.toString('hex')).to.equal('70352206');
      expect(Networks.regtest.pubkeyhash).to.equal(111);
      expect(Networks.regtest.scripthash).to.equal(196);
      expect(Networks.regtest.privatekey).to.equal(239);
      expect(Networks.regtest.bech32prefix).to.equal('blrt');
      expect(Networks.regtest.xpubkey).to.equal(0x0488b21e);
      expect(Networks.regtest.xprivkey).to.equal(0x0488ade4);
      expect(Networks.regtest.dnsSeeds).to.deep.equal([]);
    });
  });

  describe('Address network validation', function() {
    const hash20 = Buffer.alloc(20, 0x11);
    const hash32 = Buffer.alloc(32, 0x22);

    it('validates Base58 explicitly across livenet, testnet, and regtest', function() {
      const mainP2pkh = Address.fromPublicKeyHash(hash20, Networks.livenet).toString();
      const testP2pkh = Address.fromPublicKeyHash(hash20, Networks.testnet).toString();
      const regP2pkh = Address.fromPublicKeyHash(hash20, Networks.regtest).toString();
      const regP2sh = Address.fromScriptHash(hash20, Networks.regtest).toString();

      expect(Address.isValid(mainP2pkh, 'mainnet')).to.equal(true);
      expect(Address.isValid(mainP2pkh, 'testnet')).to.equal(false);
      expect(Address.isValid(mainP2pkh, 'regtest')).to.equal(false);

      expect(Address.isValid(testP2pkh, 'testnet')).to.equal(true);
      expect(Address.isValid(regP2pkh, 'regtest')).to.equal(true);
      expect(Address.isValid(regP2sh, 'regtest')).to.equal(true);
      expect(Address.isValid(regP2pkh, 'mainnet')).to.equal(false);
    });

    it('validates bech32/bech32m strictly by HRP (rejects cross-network xpubkey matches)', function() {
      const mainBech32 = Address.fromObject({ hash: hash20.toString('hex'), network: Networks.livenet, type: Address.PayToWitnessPublicKeyHash }).toString();
      const testBech32 = Address.fromObject({ hash: hash20.toString('hex'), network: Networks.testnet, type: Address.PayToWitnessPublicKeyHash }).toString();
      const regBech32 = Address.fromObject({ hash: hash20.toString('hex'), network: Networks.regtest, type: Address.PayToWitnessPublicKeyHash }).toString();
      const regTaproot = Address.fromObject({ hash: hash32.toString('hex'), network: Networks.regtest, type: Address.PayToTaproot }).toString();

      expect(mainBech32.startsWith('blk1')).to.equal(true);
      expect(testBech32.startsWith('tblk1')).to.equal(true);
      expect(regBech32.startsWith('blrt1')).to.equal(true);
      expect(regTaproot.startsWith('blrt1p')).to.equal(true);

      expect(Address.isValid(mainBech32, 'mainnet')).to.equal(true);
      expect(Address.isValid(mainBech32, 'regtest')).to.equal(false);
      expect(Address.isValid(regBech32, 'regtest')).to.equal(true);
      expect(Address.isValid(regBech32, 'mainnet')).to.equal(false);
      expect(Address.isValid(testBech32, 'testnet')).to.equal(true);
      expect(Address.isValid(testBech32, 'regtest')).to.equal(false);
      expect(Address.isValid(regTaproot, 'regtest')).to.equal(true);
    });

    it('accepts Base58 addresses starting with [bB]L[kK] (blackcoin-more#55)', function() {
      const p2sh = 'bLkzP6W2Lrv9kMP5JdG7WRrPo52AMvYdWi';
      const p2pkh = 'BLKZnbdxRAZCUtoPcVjZ6Q8RuS1XSKQtu9';
      const blk1Base58 = 'BLK1uP3PzUihiqzVDKE8iLim3m4Ssx9NzJ';

      expect(Address.isValid(p2sh, 'mainnet')).to.equal(true);
      expect(Address.fromString(p2sh, 'livenet').type).to.equal(Address.PayToScriptHash);
      expect(Script.fromAddress(p2sh).toHex()).to.equal('a91458143897566fdb5f2e7c67cff03244970d47d0be87');
      expect(URI.isValid('blackcoin:' + p2sh)).to.equal(true);

      expect(Address.isValid(p2pkh, 'mainnet')).to.equal(true);
      expect(Address.fromString(p2pkh, 'livenet').type).to.equal(Address.PayToPublicKeyHash);
      expect(Script.fromAddress(p2pkh).toHex()).to.equal('76a914ae163346fb3dc882322cb33174e2a73acf6caee388ac');
      expect(URI.isValid('blackcoin:' + p2pkh)).to.equal(true);

      expect(Address.isValid(blk1Base58, 'mainnet')).to.equal(true);
      expect(Address.fromString(blk1Base58, 'livenet').type).to.equal(Address.PayToPublicKeyHash);
      expect(Script.fromAddress(blk1Base58).toHex()).to.equal('76a914adfb95ee58934649ad5d4923edc5d59ed4dfe53b88ac');
      expect(URI.isValid('blackcoin:' + blk1Base58)).to.equal(true);
    });
  });

  describe('BlockHeader & Block', function() {
    it('matches Blackcoin mainnet genesis header scrypt hash and 80B/84B formats', function() {
      const header = new BlockHeader({
        version: 1,
        prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
        merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
        time: 1393221600,
        bits: 0x1e0fffff,
        nonce: 164482,
        flags: 1
      });

      expect(header.toBuffer().length).to.equal(80);
      expect(header.toRaw().length).to.equal(84);
      expect(header.hash).to.equal('000001faef25dec4fbcf906e6242621df2c183bf232f263d0ba5b101911e4563');
      expect(header.validProofOfWork()).to.equal(true);

      const roundTripWire = BlockHeader.fromRaw(header.toRaw());
      expect(roundTripWire.flags).to.equal(1);
      expect(roundTripWire.hash).to.equal(header.hash);

      const roundTripDisk = BlockHeader.fromBuffer(header.toBuffer());
      expect(roundTripDisk.flags).to.equal(0);
      expect(roundTripDisk.hash).to.equal(header.hash);
    });

    it('uses double-SHA256 for nVersion > 6 headers', function() {
      const header = new BlockHeader({
        version: 7,
        prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
        merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
        time: 1700000000,
        bits: 0x1f00ffff,
        nonce: 42,
        flags: 1
      });

      const expected = Hash.sha256sha256(header.toBuffer());
      expect(header._getHash().equals(expected)).to.equal(true);
    });

    it('exposes Block.prototype.fromRaw/toRaw and round-trips vchBlockSig + nFlags', function() {
      should.exist(Block.prototype.fromRaw);
      should.exist(Block.prototype.toRaw);

      const tx = new Transaction();
      tx.version = 1;
      tx.nTime = 1393221600;
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: '0000000000000000000000000000000000000000000000000000000000000000',
        outputIndex: 0xffffffff,
        script: Script.empty()
      }));
      tx.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));

      const sig = Buffer.from('deadbeef010203', 'hex');
      const block = new Block({
        header: {
          version: 7,
          prevHash: '0000000000000000000000000000000000000000000000000000000000000000',
          merkleRoot: '12630d16a97f24b287c8c2594dda5fb98c9e6c70fc61d44191931ea2aa08dc90',
          time: 1700000000,
          bits: 0x1f00ffff,
          nonce: 7,
          flags: 1
        },
        transactions: [tx],
        blockSig: sig
      });

      const diskBuf = block.toBuffer();
      const wireBuf = block.toRaw();
      expect(wireBuf.length).to.equal(diskBuf.length + 4);

      const fromDisk = Block.fromBuffer(diskBuf);
      expect(fromDisk.header.flags).to.equal(0);
      expect(fromDisk.blockSig.equals(sig)).to.equal(true);
      expect(fromDisk.transactions[0].nTime).to.equal(1393221600);

      const fromWire = Block.fromRaw(wireBuf);
      expect(fromWire.header.flags).to.equal(1);
      expect(fromWire.blockSig.equals(sig)).to.equal(true);
      expect(fromWire.transactions[0].nTime).to.equal(1393221600);
    });
  });

  describe('Transaction v1/v2, coinstake, MAX_MONEY, dust, and sighash', function() {
    it('defaults new transactions to v2 without serialized nTime', function() {
      const tx = new Transaction();
      expect(tx.version).to.equal(2);
      expect(Object.prototype.hasOwnProperty.call(tx.toObject(), 'nTime')).to.equal(false);
    });

    it('round-trips historical v1 transactions with nTime (including toObject/fromObject)', function() {
      const tx = new Transaction();
      tx.version = 1;
      tx.nTime = 1393221600;
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: '11'.repeat(32),
        outputIndex: 0,
        script: Script.empty()
      }));
      tx.addOutput(new Transaction.Output({
        satoshis: 500000,
        script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x33), Networks.livenet))
      }));

      const buf = tx.toBuffer();
      const parsed = new Transaction(buf);
      expect(parsed.version).to.equal(1);
      expect(parsed.nTime).to.equal(1393221600);
      expect(parsed.hash).to.equal(tx.hash);

      const obj = tx.toObject();
      expect(obj.nTime).to.equal(1393221600);
      const fromObj = new Transaction(obj);
      expect(fromObj.nTime).to.equal(1393221600);
      expect(fromObj.hash).to.equal(tx.hash);
    });

    it('includes nTime exactly once in legacy sighash and after version in BIP143 sighash for v1', function() {
      const tx = new Transaction();
      tx.version = 1;
      tx.nTime = 1400000000;
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: '22'.repeat(32),
        outputIndex: 1,
        script: Script.empty()
      }));
      const p2pkh = Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x44), Networks.livenet));
      tx.addOutput(new Transaction.Output({ satoshis: 100000, script: p2pkh }));

      // Legacy sighash should equal sha256d(txWithScriptCode.toBuffer() || SIGHASH_ALL) reversed
      const txCopy = Transaction.shallowCopy(tx);
      txCopy.inputs[0].setScript(p2pkh);
      const preimage = new BufferWriter().write(txCopy.toBuffer()).writeInt32LE(Signature.SIGHASH_ALL).toBuffer();
      const expectedLegacy = Buffer.from(Hash.sha256sha256(preimage)).reverse();
      const actualLegacy = sighash.sighash(tx, Signature.SIGHASH_ALL, 0, p2pkh);
      expect(actualLegacy.equals(expectedLegacy)).to.equal(true);

      // BIP143 sighash must differ when nTime changes on v1
      const satBuf = Buffer.alloc(8);
      satBuf.writeBigUInt64LE(BigInt(200000));
      const h1 = sighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, p2pkh.toBuffer(), satBuf);
      tx.nTime = 1400000001;
      const h2 = sighashWitness.sighash(tx, Signature.SIGHASH_ALL, 0, p2pkh.toBuffer(), satBuf);
      expect(h1.equals(h2)).to.equal(false);
    });

    it('detects coinstake transactions accurately', function() {
      const cs = new Transaction();
      cs.uncheckedAddInput(new Transaction.Input({
        prevTxId: '33'.repeat(32),
        outputIndex: 0,
        script: Script.empty()
      }));
      cs.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
      cs.addOutput(new Transaction.Output({
        satoshis: 1000000,
        script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x55), Networks.livenet))
      }));
      expect(cs.isCoinstake()).to.equal(true);

      const cb = new Transaction();
      cb.uncheckedAddInput(new Transaction.Input({
        prevTxId: '00'.repeat(32),
        outputIndex: 0xffffffff,
        script: Script.empty()
      }));
      cb.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
      cb.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
      expect(cb.isCoinbase()).to.equal(true);
      expect(cb.isCoinstake()).to.equal(false);
    });

    it('sets MAX_MONEY to exact INT64_MAX string and allows > 21M BLK', function() {
      expect(Transaction.MAX_MONEY).to.equal('9223372036854775807');
      const tx = new Transaction();
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: '44'.repeat(32),
        outputIndex: 0,
        script: Script.empty()
      }));
      tx.addOutput(new Transaction.Output({
        satoshis: 25000000 * 1e8,
        script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x66), Networks.livenet))
      }));
      expect(tx._hasDustOutputs({})).to.equal(undefined);
    });

    it('computes per-script dust thresholds at DUST_RELAY_TX_FEE = 100000 sat/kvB', function() {
      const tx = new Transaction();
      const pubKey = new PrivateKey().toPublicKey();
      const hash20 = Buffer.alloc(20, 0x77);
      const hash32 = Buffer.alloc(32, 0x88);

      const p2pkh = Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(hash20, Networks.livenet));
      const p2sh = Script.buildScriptHashOut(Address.fromScriptHash(hash20, Networks.livenet));
      const p2wpkh = Script.buildWitnessV0Out(pubKey);
      const p2wsh = Script.fromASM(`OP_0 ${hash32.toString('hex')}`);
      const p2tr = Script.fromASM(`OP_1 ${hash32.toString('hex')}`);
      const p2pk = Script.buildPublicKeyOut(pubKey);
      const dataOut = Script.buildDataOut('blackcoin');

      expect(tx._getDustThreshold(p2pkh)).to.equal(18200);
      expect(tx._getDustThreshold(p2sh)).to.equal(18000);
      expect(tx._getDustThreshold(p2wpkh)).to.equal(9800);
      expect(tx._getDustThreshold(p2wsh)).to.equal(11000);
      expect(tx._getDustThreshold(p2tr)).to.equal(11000);
      expect(tx._getDustThreshold(p2pk)).to.equal(19200);
      expect(tx._getDustThreshold(dataOut)).to.equal(0);

      tx.addOutput(new Transaction.Output({ satoshis: 9800, script: p2wpkh }));
      expect(tx._hasDustOutputs({})).to.equal(undefined);
      tx.addOutput(new Transaction.Output({ satoshis: 18199, script: p2pkh }));
      expect(tx._hasDustOutputs({})).to.be.instanceof(Error);
    });

    it('accounts for v1 nTime in _estimateSize()', function() {
      const tx = new Transaction();
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: '11'.repeat(32),
        outputIndex: 0,
        script: Script.empty()
      }));
      tx.addOutput(new Transaction.Output({
        satoshis: 100000,
        script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x12), Networks.livenet))
      }));
      tx.version = 2;
      const v2Size = tx._estimateSize();
      tx.version = 1;
      tx.nTime = 1400000000;
      const v1Size = tx._estimateSize();
      expect(v1Size).to.equal(v2Size + 4);
    });

    it('matching CheckTransaction: rejects empty normal outputs and checks stripped size', function() {
      const makeTx = () => {
        const tx = new Transaction();
        tx.uncheckedAddInput(new Transaction.Input({
          prevTxId: '22'.repeat(32),
          outputIndex: 0,
          script: Script.empty()
        }));
        tx.addOutput(new Transaction.Output({
          satoshis: 100000,
          script: Script.buildPublicKeyHashOut(Address.fromPublicKeyHash(Buffer.alloc(20, 0x23), Networks.livenet))
        }));
        return tx;
      };

      const emptyOut = makeTx();
      emptyOut.addOutput(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
      expect(emptyOut.verify()).to.equal('transaction txout 1 is empty');

      const coinstake = makeTx();
      coinstake.outputs.unshift(new Transaction.Output({ satoshis: 0, script: Script.empty() }));
      expect(coinstake.isCoinstake()).to.equal(true);
      expect(coinstake.verify()).to.equal(true);

      const witnessSized = makeTx();
      witnessSized.toBuffer = (noWitness) => ({ length: noWitness ? 1000000 : 2500000 });
      expect(witnessSized.verify()).to.equal(true);

      const oversized = makeTx();
      oversized.toBuffer = (noWitness) => ({ length: noWitness ? 1000001 : 2500001 });
      expect(oversized.verify()).to.equal('transaction over the maximum block size');
    });
  });

  describe('Message & URI', function() {
    it('uses BlackCoin Signed Message prefix', function() {
      expect(Message.MAGIC_BYTES.toString('utf8')).to.equal('BlackCoin Signed Message:\n');
    });

    it('parses and formats blackcoin: URIs and rejects bitcoin: URIs', function() {
      const addr = Address.fromPublicKeyHash(Buffer.alloc(20, 0x99), Networks.livenet).toString();
      const uriStr = `blackcoin:${addr}?amount=1.5&label=test`;
      expect(URI.isValid(uriStr)).to.equal(true);
      expect(URI.isValid(`bitcoin:${addr}`)).to.equal(false);

      const uri = new URI(uriStr);
      expect(uri.address.toString()).to.equal(addr);
      expect(uri.amount).to.equal(150000000);
      expect(uri.toString().startsWith(`blackcoin:${addr}`)).to.equal(true);
    });
  });

  describe('Review regression suite', function() {
    it('preserves regtest across HDPrivateKey/HDPublicKey construction, derivation, and serialization', function() {
      const seed = Buffer.alloc(32, 0x42);
      const master = bitcore.HDPrivateKey.fromSeed(seed, 'regtest');
      expect(master.network).to.equal(Networks.regtest);
      expect(master.toObject().network).to.equal('regtest');
      expect(master.privateKey.toWIF().startsWith('c')).to.equal(true);

      const child = master.deriveChild("m/44'/1'/0'/0/0");
      expect(child.network).to.equal(Networks.regtest);
      expect(child.privateKey.toWIF().startsWith('c')).to.equal(true);
      expect(child.publicKey.toAddress(child.network, Address.PayToWitnessPublicKeyHash).toString().startsWith('blrt1')).to.equal(true);

      const xpub = master.hdPublicKey;
      expect(xpub.network).to.equal(Networks.regtest);
      expect(xpub.toObject().network).to.equal('regtest');
      expect(xpub.deriveChild(0).network).to.equal(Networks.regtest);

      const reimportedPub = new bitcore.HDPublicKey(xpub.xpubkey, 'regtest');
      expect(reimportedPub.network).to.equal(Networks.regtest);
      expect(reimportedPub.publicKey.toAddress(reimportedPub.network, Address.PayToWitnessPublicKeyHash).toString().startsWith('blrt1')).to.equal(true);

      const reimportedPriv = new bitcore.HDPrivateKey(master.xprivkey, 'regtest');
      expect(reimportedPriv.network).to.equal(Networks.regtest);

      // Factory paths preserve explicit regtest network
      expect(new bitcore.HDPrivateKey(null, 'regtest').network).to.equal(Networks.regtest);
      expect(bitcore.HDPublicKey.fromString(xpub.xpubkey, 'regtest').network).to.equal(Networks.regtest);

      // Constructing HDPublicKey from xprivkey with explicit network must derive instead of throwing
      const fromXprvReg = new bitcore.HDPublicKey(master.xprivkey, 'regtest');
      expect(fromXprvReg.network).to.equal(Networks.regtest);
      expect(fromXprvReg.xpubkey).to.equal(xpub.xpubkey);

      const liveMaster = bitcore.HDPrivateKey.fromSeed(seed, 'livenet');
      expect(new bitcore.HDPublicKey(liveMaster.xprivkey, 'livenet').network).to.equal(Networks.livenet);

      const testMaster = bitcore.HDPrivateKey.fromSeed(seed, 'testnet');
      expect(new bitcore.HDPublicKey(testMaster.xprivkey, 'testnet').network).to.equal(Networks.testnet);
      expect(() => new bitcore.HDPublicKey(testMaster.xprivkey, 'livenet')).to.throw(bitcore.errors.InvalidNetwork);
    });

    it('imports regtest WIF with explicit regtest network and rejects livenet WIF', function() {
      const k = new PrivateKey(Networks.regtest);
      const wif = k.toWIF();
      expect(wif.startsWith('c')).to.equal(true);

      const imported = new PrivateKey(wif, 'regtest');
      expect(imported.network).to.equal(Networks.regtest);
      expect(imported.toAddress(null, Address.PayToWitnessPublicKeyHash).toString().startsWith('blrt1')).to.equal(true);

      const fromWif = PrivateKey.fromWIF(wif, 'regtest');
      expect(fromWif.network).to.equal(Networks.regtest);
      expect(fromWif.toAddress(null, Address.PayToWitnessPublicKeyHash).toString().startsWith('blrt1')).to.equal(true);
      expect(PrivateKey.fromString(wif, 'regtest').network).to.equal(Networks.regtest);

      const liveWif = new PrivateKey(Networks.livenet).toWIF();
      expect(() => new PrivateKey(liveWif, 'regtest')).to.throw(TypeError, 'Private key network mismatch');
    });

    it('matches Blackcoin IsUnspendable() and MAX_OP_RETURN_RELAY = 223 full script size in dust/data policy', function() {
      const tx = new Transaction();
      const opRet100 = Script.buildDataOut(Buffer.alloc(100, 0xaa));
      const opRet220 = Script.buildDataOut(Buffer.alloc(220, 0xbb));
      const opRet221 = Script.buildDataOut(Buffer.alloc(221, 0xbc));
      const opRet500 = Script.buildDataOut(Buffer.alloc(500, 0xcc));
      const oversized = Script.fromBuffer(Buffer.alloc(10001, 0x51));

      expect(opRet100.isDataOut()).to.equal(true);
      expect(opRet220.toBuffer().length).to.equal(223);
      expect(opRet220.isDataOut()).to.equal(true);
      expect(opRet221.toBuffer().length).to.equal(224);
      expect(opRet221.isDataOut()).to.equal(false);
      expect(opRet500.isDataOut()).to.equal(false);

      expect(tx._getDustThreshold(opRet100)).to.equal(0);
      expect(tx._getDustThreshold(opRet220)).to.equal(0);
      expect(tx._getDustThreshold(opRet221)).to.equal(0);
      expect(tx._getDustThreshold(opRet500)).to.equal(0);
      expect(tx._getDustThreshold(oversized)).to.equal(0);

      tx.addData(Buffer.alloc(100, 0xaa));
      tx.addData(Buffer.alloc(220, 0xbb));
      expect(tx._hasDustOutputs({})).to.equal(undefined);

      // Output with unparseable script (_script === null) must not throw TypeError
      const nullScriptTx = new Transaction();
      const out = new Transaction.Output({ satoshis: 0, script: Buffer.from([0x4c]) });
      expect(out.script).to.equal(null);
      nullScriptTx.addOutput(out);
      expect(() => nullScriptTx._hasDustOutputs({})).to.not.throw();
    });

    it('rejects malformed MerkleBlock proofs cleanly without throwing or partial matches', function() {
      const blocks = require('./data/blackcoind/blocks.json');
      const multi = blocks.merkleblock_proofs.find((p) => p.name === 'mainnet_pos_modern_multi');
      expect(multi).to.exist;

      const mb = bitcore.MerkleBlock.fromBuffer(Buffer.from(multi.proofHex, 'hex'));
      expect(mb.validMerkleTree()).to.equal(true);
      mb.hashes.pop();

      expect(mb.validMerkleTree()).to.equal(false);
      expect(() => mb.filterdTxsHash()).to.throw(bitcore.errors.MerkleBlock.InvalidMerkleTree);
      const internalTxid = Buffer.from(multi.txids[0], 'hex').reverse().toString('hex');
      expect(mb.hasTransaction(internalTxid)).to.equal(false);

      // Single-transaction block (one hash) must still report a filtered match.
      const internalLeaf = Buffer.alloc(32, 0x55).toString('hex');
      const singleHeader = new BlockHeader({
        version: 1,
        prevHash: Buffer.alloc(32),
        merkleRoot: Buffer.from(internalLeaf, 'hex'),
        time: 1700000000,
        bits: 0x1f00ffff,
        nonce: 0
      });
      const single = new bitcore.MerkleBlock({
        header: singleHeader,
        numTransactions: 1,
        hashes: [internalLeaf],
        flags: [1]
      });
      expect(single.validMerkleTree()).to.equal(true);
      expect(single.filterdTxsHash()).to.deep.equal([internalLeaf]);
      expect(single.hasTransaction(internalLeaf)).to.equal(true);
      expect(single.hasTransaction(Buffer.alloc(32, 0x66).toString('hex'))).to.equal(false);

      // Root mismatch must fail hasTransaction() as well as validMerkleTree().
      const badRoot = new bitcore.MerkleBlock({
        header: singleHeader,
        numTransactions: 1,
        hashes: [Buffer.alloc(32, 0x56).toString('hex')],
        flags: [1]
      });
      expect(badRoot.validMerkleTree()).to.equal(false);
      expect(badRoot.hasTransaction(Buffer.alloc(32, 0x56).toString('hex'))).to.equal(false);

      // Empty tree / exhausted flags are invalid rather than reading past flags.
      const emptyTree = new bitcore.MerkleBlock({
        header: singleHeader,
        numTransactions: 0,
        hashes: [],
        flags: [0]
      });
      expect(emptyTree.validMerkleTree()).to.equal(false);
      expect(() => emptyTree.filterdTxsHash()).to.throw(bitcore.errors.MerkleBlock.InvalidMerkleTree);
      expect(emptyTree.hasTransaction(internalLeaf)).to.equal(false);

      const exhausted = new bitcore.MerkleBlock({
        header: singleHeader,
        numTransactions: 32,
        hashes: [internalLeaf],
        flags: [0xff]
      });
      expect(exhausted.validMerkleTree()).to.equal(false);
    });

    it('round-trips Taproot Address.toBuffer() and Address.fromBuffer() across all networks', function() {
      const hash32 = Buffer.alloc(32, 0x22);
      for (const net of [Networks.livenet, Networks.testnet, Networks.regtest]) {
        const addr = Address.fromObject({ hash: hash32.toString('hex'), network: net, type: Address.PayToTaproot });
        const buf = addr.toBuffer();
        expect(buf.toString('utf8')).to.equal(addr.toString());
        const reparsed = Address.fromBuffer(buf, net);
        expect(reparsed.toString()).to.equal(addr.toString());
        expect(reparsed.isPayToTaproot()).to.equal(true);
      }
    });

    it('evaluates BIP342 OP_SUCCESSx before malformed trailing bytes in verifyWitnessProgram()', function() {
      const Interpreter = bitcore.Script.Interpreter;
      const PublicKey = bitcore.PublicKey;
      const internalKey = PrivateKey.fromRandom(Networks.livenet).publicKey;
      const internalXOnly = internalKey.toBuffer().subarray(1, 33);
      // OP_SUCCESS80 (0x50) followed by truncated/malformed OP_PUSHDATA1 (0x4c 0xff)
      const tapscriptBuf = Buffer.from('504cff', 'hex');
      const tapleafHash = Interpreter.computeTapleafHash(Interpreter.TAPROOT_LEAF_TAPSCRIPT, tapscriptBuf);
      const tweaked = PublicKey.fromBuffer(Buffer.concat([Buffer.from([0x02]), internalXOnly])).createTapTweak(tapleafHash);
      const control = Buffer.concat([Buffer.from([Interpreter.TAPROOT_LEAF_TAPSCRIPT | tweaked.parity]), internalXOnly]);
      const program = tweaked.tweakedPubKey;
      expect(program.length).to.equal(32);
      expect(Interpreter.verifyTaprootCommitment(control, program, tapleafHash)).to.equal(true);
      const witness = [tapscriptBuf, control];

      const interpAllowed = new Interpreter();
      const ok = interpAllowed.verifyWitnessProgram(1, program, witness, 0, Interpreter.SCRIPT_VERIFY_TAPROOT);
      expect(ok).to.equal(true);

      const interpDiscouraged = new Interpreter();
      const blocked = interpDiscouraged.verifyWitnessProgram(
        1,
        program,
        witness,
        0,
        Interpreter.SCRIPT_VERIFY_TAPROOT | Interpreter.SCRIPT_VERIFY_DISCOURAGE_OP_SUCCESS
      );
      expect(blocked).to.equal(false);
      expect(interpDiscouraged.errstr).to.equal('SCRIPT_ERR_DISCOURAGE_OP_SUCCESS');
    });
  });
});
