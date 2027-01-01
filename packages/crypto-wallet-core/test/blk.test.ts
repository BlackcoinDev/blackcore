import { expect } from 'chai';
import {
  BitcoreLib,
  BitcoreLibBlk,
  Constants,
  Deriver,
  Message,
  Transactions,
  Validation
} from '../src';

describe('BLK (Blackcoin) crypto-wallet-core', () => {
  it('loads BitcoreLib and BitcoreLibBlk together without versionGuard conflict', () => {
    expect(BitcoreLib).to.exist;
    expect(BitcoreLibBlk).to.exist;
    expect(Constants.UTXO_CHAINS).to.include('blk');
    expect(Constants.CHAINS).to.include('blk');
    expect(Constants.MULTISIG_CHAINS).to.include('blk');
    expect(Constants.UNITS.blk.toSatoshis).to.equal(1e8);
  });

  describe('Derivation & SLIP-0044 paths', () => {
    it('returns SLIP-0044 coin type 10 for mainnet/livenet and 1 for testnet/regtest', () => {
      expect(Deriver.pathFor('BLK', 'mainnet')).to.equal("m/44'/10'/0'");
      expect(Deriver.pathFor('BLK', 'livenet')).to.equal("m/44'/10'/0'");
      expect(Deriver.pathFor('BLK', 'testnet')).to.equal("m/44'/1'/0'");
      expect(Deriver.pathFor('BLK', 'regtest')).to.equal("m/44'/1'/0'");
      expect(Deriver.pathFor('BLK', 'mainnet', 2)).to.equal("m/44'/10'/2'");
    });

    it('derives addresses across P2PKH, P2SH, P2WPKH, and P2TR on mainnet, testnet, and regtest', () => {
      const seed = Buffer.alloc(32, 0x11);
      const cases = [
        { network: 'livenet', p2pkhPrefix: 'B', p2shPrefix: 'b', bech32Prefix: 'blk1q', taprootPrefix: 'blk1p', coinType: 10 },
        { network: 'testnet', p2pkhPrefix: 'm', p2shPrefix: '2', bech32Prefix: 'tblk1q', taprootPrefix: 'tblk1p', coinType: 1 },
        { network: 'regtest', p2pkhPrefix: 'm', p2shPrefix: '2', bech32Prefix: 'blrt1q', taprootPrefix: 'blrt1p', coinType: 1 }
      ];

      for (const c of cases) {
        const master = BitcoreLibBlk.HDPrivateKey.fromSeed(seed, c.network);
        const p44 = master.deriveChild(`m/44'/${c.coinType}'/0'`);
        const p49 = master.deriveChild(`m/49'/${c.coinType}'/0'`);
        const p84 = master.deriveChild(`m/84'/${c.coinType}'/0'`);
        const p86 = master.deriveChild(`m/86'/${c.coinType}'/0'`);

        const a44 = Deriver.deriveAddress('BLK', c.network, p44.hdPublicKey.xpubkey, 0, false, BitcoreLibBlk.Address.PayToPublicKeyHash);
        const a49 = Deriver.deriveAddress('BLK', c.network, p49.hdPublicKey.xpubkey, 0, false, BitcoreLibBlk.Address.PayToScriptHash);
        const a84 = Deriver.deriveAddress('BLK', c.network, p84.hdPublicKey.xpubkey, 0, false, BitcoreLibBlk.Address.PayToWitnessPublicKeyHash);
        const a86 = Deriver.deriveAddress('BLK', c.network, p86.hdPublicKey.xpubkey, 0, false, BitcoreLibBlk.Address.PayToTaproot);

        expect(a44.startsWith(c.p2pkhPrefix) || (c.network !== 'livenet' && a44.startsWith('n'))).to.equal(true);
        expect(a49.startsWith(c.p2shPrefix)).to.equal(true);
        expect(a84.startsWith(c.bech32Prefix)).to.equal(true);
        expect(a86.startsWith(c.taprootPrefix)).to.equal(true);

        const derivedPriv = Deriver.derivePrivateKey('BLK', c.network, p84.xprivkey, 0, false, BitcoreLibBlk.Address.PayToWitnessPublicKeyHash);
        expect(derivedPriv.address).to.equal(a84);

        expect(Validation.validateAddress('BLK', c.network, a44)).to.equal(true);
        expect(Validation.validateAddress('BLK', c.network, a84)).to.equal(true);
        expect(Validation.validateAddress('BLK', c.network, a86)).to.equal(true);
      }
    });
  });

  describe('Validation', () => {
    it('validates Blackcoin addresses strictly by network/HRP and blackcoin: URIs', () => {
      const hash20 = Buffer.alloc(20, 0x33);
      const mainP2pkh = BitcoreLibBlk.Address.fromPublicKeyHash(hash20, 'livenet').toString();
      const mainBech32 = BitcoreLibBlk.Address.fromObject({
        hash: hash20.toString('hex'),
        network: 'livenet',
        type: BitcoreLibBlk.Address.PayToWitnessPublicKeyHash
      }).toString();
      const regBech32 = BitcoreLibBlk.Address.fromObject({
        hash: hash20.toString('hex'),
        network: 'regtest',
        type: BitcoreLibBlk.Address.PayToWitnessPublicKeyHash
      }).toString();
      const testBech32 = BitcoreLibBlk.Address.fromObject({
        hash: hash20.toString('hex'),
        network: 'testnet',
        type: BitcoreLibBlk.Address.PayToWitnessPublicKeyHash
      }).toString();

      expect(Validation.validateAddress('BLK', 'mainnet', mainP2pkh)).to.equal(true);
      expect(Validation.validateAddress('BLK', 'mainnet', mainBech32)).to.equal(true);
      expect(Validation.validateAddress('BLK', 'regtest', mainBech32)).to.equal(false);
      expect(Validation.validateAddress('BLK', 'regtest', regBech32)).to.equal(true);
      expect(Validation.validateAddress('BLK', 'mainnet', regBech32)).to.equal(false);
      expect(Validation.validateAddress('BLK', 'testnet', testBech32)).to.equal(true);
      expect(Validation.validateAddress('BLK', 'regtest', testBech32)).to.equal(false);

      expect(Validation.validateUri('BLK', `blackcoin:${mainP2pkh}?amount=1.25`)).to.equal(true);
      expect(Validation.validateUri('BLK', `bitcoin:${mainP2pkh}?amount=1.25`)).to.equal(false);
    });
  });

  describe('Transactions (v2 + 100 sat/B feeRate coin selection)', () => {
    it('creates and signs v2 transactions and budgets default 100 sat/B feeRate across multiple UTXOs', () => {
      const priv = new BitcoreLibBlk.PrivateKey('regtest');
      const addr = priv.toAddress('regtest').toString();
      const dest = new BitcoreLibBlk.PrivateKey('regtest').toAddress('regtest').toString();
      const script = BitcoreLibBlk.Script.fromAddress(addr).toHex();

      // UTXO 1 alone covers recipient (100000) but NOT recipient + ~22600 fee at 100 sat/B
      const utxos = [
        { txId: '11'.repeat(32), outputIndex: 0, satoshis: 105000, script, address: addr, mintHeight: 1 },
        { txId: '22'.repeat(32), outputIndex: 0, satoshis: 100000, script, address: addr, mintHeight: 2 }
      ];

      const rawTx = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 100000 }],
        utxos,
        change: addr
      });
      const unsigned = new BitcoreLibBlk.Transaction(rawTx);
      expect(unsigned.version).to.equal(2);
      expect(unsigned.nTime).to.equal(0);
      expect(unsigned.inputs.length).to.equal(2);

      const signedHex = Transactions.sign({
        chain: 'BLK',
        tx: rawTx,
        keys: [{ privKey: priv.toWIF(), pubKey: priv.publicKey.toString() }],
        utxos
      }) as string;
      const signed = new BitcoreLibBlk.Transaction(signedHex);
      expect(signed.version).to.equal(2);
      expect(signed.verify()).to.equal(true);
      const totalIn = utxos.reduce((s, u) => s + u.satoshis, 0);
      const totalOut = signed.outputs.reduce((s, o) => s + o.satoshis, 0);
      expect(totalIn - totalOut).to.be.at.least(Math.floor(signed.toBuffer().length * 100) - 200);
    });

    it('throws insufficient funds when UTXOs cover recipient but not default 100 sat/B fee', () => {
      const priv = new BitcoreLibBlk.PrivateKey('regtest');
      const addr = priv.toAddress('regtest').toString();
      const dest = new BitcoreLibBlk.PrivateKey('regtest').toAddress('regtest').toString();
      const script = BitcoreLibBlk.Script.fromAddress(addr).toHex();
      const utxos = [{ txId: 'aa'.repeat(32), outputIndex: 0, satoshis: 101000, script, address: addr }];

      expect(() =>
        Transactions.create({
          chain: 'BLK',
          recipients: [{ address: dest, amount: 100000 }],
          utxos,
          change: addr
        })
      ).to.throw('insufficient funds');
    });

    it('creates and signs v2 P2WPKH and P2SH-P2WPKH via Transactions.create, and P2WSH directly via bitcore-lib-blk, meeting feeRate', () => {
      const priv = new BitcoreLibBlk.PrivateKey('regtest');
      const priv2 = new BitcoreLibBlk.PrivateKey('regtest');
      const addr = priv.toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
      const dest = new BitcoreLibBlk.PrivateKey('regtest').toAddress('regtest', BitcoreLibBlk.Address.PayToWitnessPublicKeyHash).toString();
      const script = BitcoreLibBlk.Script.fromAddress(addr).toHex();
      const utxos = [{ txId: '33'.repeat(32), outputIndex: 0, satoshis: 500000, script, address: addr }];

      // Default 100 sat/B (min relay) on P2WPKH with change output
      const rawDefault = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 200000 }],
        utxos,
        change: addr
      });
      const signedDefaultHex = Transactions.sign({
        chain: 'BLK',
        tx: rawDefault,
        keys: [{ privKey: priv.toWIF(), pubKey: priv.publicKey.toString() }],
        utxos
      }) as string;
      const signedDefault = new BitcoreLibBlk.Transaction(signedDefaultHex);
      expect(signedDefault.version).to.equal(2);
      expect(signedDefault.hasWitnesses()).to.equal(true);
      expect(signedDefault.verify()).to.equal(true);
      const defaultFee = utxos[0].satoshis - signedDefault.outputs.reduce((s, o) => s + o.satoshis, 0);
      expect(defaultFee).to.be.at.least(Math.ceil(signedDefault.vsize * 100));

      // Explicit feeRate 150 on P2WPKH
      const rawRate = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 200000 }],
        utxos,
        change: addr,
        feeRate: 150
      });
      const signedRateHex = Transactions.sign({
        chain: 'BLK',
        tx: rawRate,
        keys: [{ privKey: priv.toWIF(), pubKey: priv.publicKey.toString() }],
        utxos
      }) as string;
      const signedRate = new BitcoreLibBlk.Transaction(signedRateHex);
      expect(signedRate.version).to.equal(2);
      expect(signedRate.hasWitnesses()).to.equal(true);
      expect(signedRate.verify()).to.equal(true);
      const rateFee = utxos[0].satoshis - signedRate.outputs.reduce((s, o) => s + o.satoshis, 0);
      expect(rateFee).to.be.at.least(Math.ceil(signedRate.vsize * 150));

      // P2SH-P2WPKH at default 100 sat/B
      const wrappedAddr = priv.toAddress('regtest', BitcoreLibBlk.Address.PayToScriptHash).toString();
      const wrappedUtxos = [{
        txId: '44'.repeat(32),
        outputIndex: 0,
        satoshis: 500000,
        script: BitcoreLibBlk.Script.fromAddress(wrappedAddr).toHex(),
        address: wrappedAddr
      }];
      const rawWrapped = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 200000 }],
        utxos: wrappedUtxos,
        change: wrappedAddr
      });
      const signedWrappedHex = Transactions.sign({
        chain: 'BLK',
        tx: rawWrapped,
        keys: [{ privKey: priv.toWIF(), pubKey: priv.publicKey.toString() }],
        utxos: wrappedUtxos
      }) as string;
      const signedWrapped = new BitcoreLibBlk.Transaction(signedWrappedHex);
      expect(signedWrapped.verify()).to.equal(true);
      const wrappedFee = wrappedUtxos[0].satoshis - signedWrapped.outputs.reduce((s, o) => s + o.satoshis, 0);
      expect(wrappedFee).to.be.at.least(Math.ceil(signedWrapped.vsize * 100));

      // P2WSH 2-of-2 multisig at default 100 sat/B (caller-managed via bitcore-lib-blk, same as BTCTxProvider)
      const p2wshAddr = BitcoreLibBlk.Address.createMultisig(
        [priv.publicKey, priv2.publicKey],
        2,
        'regtest',
        false,
        BitcoreLibBlk.Address.PayToWitnessScriptHash
      ).toString();
      const p2wshUtxos = [{
        txId: '55'.repeat(32),
        outputIndex: 0,
        satoshis: 500000,
        script: BitcoreLibBlk.Script.fromAddress(p2wshAddr).toHex(),
        address: p2wshAddr
      }];
      const txWsh = new BitcoreLibBlk.Transaction()
        .setVersion(2)
        .from(p2wshUtxos, [priv.publicKey, priv2.publicKey], 2)
        .to(dest, 200000)
        .change(p2wshAddr)
        .sign([priv, priv2]);
      expect(txWsh.verify()).to.equal(true);
      expect(txWsh.getFee()).to.be.at.least(Math.ceil(txWsh.vsize * 100));

      // Explicit absolute fee
      const rawFee = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 200000 }],
        utxos,
        change: addr,
        fee: 25000
      });
      const txFee = new BitcoreLibBlk.Transaction(rawFee);
      expect(txFee.version).to.equal(2);
      const feeOut = txFee.outputs.reduce((s, o) => s + o.satoshis, 0);
      expect(utxos[0].satoshis - feeOut).to.equal(25000);
    });

    it('ignores replaceByFee because Blackcoin disables RBF', () => {
      const priv = new BitcoreLibBlk.PrivateKey('regtest');
      const addr = priv.toAddress('regtest').toString();
      const dest = new BitcoreLibBlk.PrivateKey('regtest').toAddress('regtest').toString();
      const script = BitcoreLibBlk.Script.fromAddress(addr).toHex();
      const raw = Transactions.create({
        chain: 'BLK',
        recipients: [{ address: dest, amount: 100000 }],
        utxos: [{ txId: '77'.repeat(32), outputIndex: 0, satoshis: 500000, script, address: addr }],
        change: addr,
        replaceByFee: true
      });
      const tx = new BitcoreLibBlk.Transaction(raw);
      for (const input of tx.inputs) {
        expect(input.sequenceNumber).to.equal(0xffffffff);
      }
    });
  });

  describe('Message signing', () => {
    it('uses BlackCoin Signed Message magic prefix (distinct from BTC)', () => {
      const msg = 'hello blackcoin';
      const blkHash = Message.getMessageHash({ chain: 'blk', message: msg, encoding: 'hex' });
      const btcHash = Message.getMessageHash({ chain: 'btc', message: msg, encoding: 'hex' });
      expect(blkHash).to.not.equal(btcHash);

      const priv = new BitcoreLibBlk.PrivateKey('livenet');
      const signed = Message.signMessage({ chain: 'blk', message: msg, privateKey: priv.toWIF(), encoding: 'base64' });
      expect(new BitcoreLibBlk.Message(msg).verify(priv.toAddress('livenet'), signed.signature)).to.equal(true);

      const hd = new BitcoreLibBlk.HDPrivateKey('livenet');
      const derivedSigned = Message.signMessageWithPath({
        chain: 'blk',
        message: msg,
        hdPrivateKey: hd.xprivkey,
        derivationPath: "m/44'/10'/0'/0/0",
        encoding: 'base64'
      });
      const childAddr = hd.deriveChild("m/44'/10'/0'/0/0").privateKey.toAddress('livenet');
      expect(new BitcoreLibBlk.Message(msg).verify(childAddr, derivedSigned.signature)).to.equal(true);
    });
  });
});
