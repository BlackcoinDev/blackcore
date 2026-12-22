/* eslint-disable no-bitwise */
'use strict';

const should = require('chai').should();
const sinon = require('sinon');
const bitcore = require('../..');

const Interpreter = bitcore.Script.Interpreter;
const Transaction = bitcore.Transaction;
const PrivateKey = bitcore.PrivateKey;
const Script = bitcore.Script;
const BN = bitcore.crypto.BN;
const BufferWriter = bitcore.encoding.BufferWriter;
const BufferReader = bitcore.encoding.BufferReader;
const Opcode = bitcore.Opcode;

const script_tests = require('../data/blackcoind/script_tests');
const chain_txs = require('../data/blackcoind/chain_txs.json');

// the script string format used in bitcoind data tests
Script.fromBitcoindString = function(str) {
  const bw = new BufferWriter();
  const tokens = str.split(' ');
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === '') {
      continue;
    }

    let opstr;
    let opcodenum;
    let tbuf;
    if (token[0] === '0' && token[1] === 'x') {
      const hex = token.slice(2);
      bw.write(Buffer.from(hex, 'hex'));
    } else if (token[0] === '\'') {
      const tstr = token.slice(1, token.length - 1);
      const cbuf = Buffer.from(tstr);
      tbuf = Script().add(cbuf).toBuffer();
      bw.write(tbuf);
    } else if (typeof Opcode['OP_' + token] !== 'undefined') {
      opstr = 'OP_' + token;
      opcodenum = Opcode[opstr];
      bw.writeUInt8(opcodenum);
    } else if (typeof Opcode[token] === 'number') {
      opstr = token;
      opcodenum = Opcode[opstr];
      bw.writeUInt8(opcodenum);
    } else if (!isNaN(parseInt(token))) {
      const script = Script().add(new BN(token).toScriptNumBuffer());
      tbuf = script.toBuffer();
      bw.write(tbuf);
    } else {
      throw new Error('Could not determine type of script value');
    }
  }
  const buf = bw.concat();
  return this.fromBuffer(buf);
};



describe('Interpreter', function() {

  it('should make a new interp', function() {
    const interp = new Interpreter();
    (interp instanceof Interpreter).should.equal(true);
    interp.stack.length.should.equal(0);
    interp.altstack.length.should.equal(0);
    interp.pc.should.equal(0);
    interp.pbegincodehash.should.equal(0);
    interp.nOpCount.should.equal(0);
    interp.vfExec.length.should.equal(0);
    interp.errstr.should.equal('');
    interp.flags.should.equal(0);
  });

  describe('@castToBool', function() {

    it('should cast these bufs to bool correctly', function() {
      Interpreter.castToBool(new BN(0).toSM({
        endian: 'little'
      })).should.equal(false);
      Interpreter.castToBool(Buffer.from('0080', 'hex')).should.equal(false); // negative 0
      Interpreter.castToBool(new BN(1).toSM({
        endian: 'little'
      })).should.equal(true);
      Interpreter.castToBool(new BN(-1).toSM({
        endian: 'little'
      })).should.equal(true);

      const buf = Buffer.from('00', 'hex');
      const bool = BN.fromSM(buf, {
        endian: 'little'
      }).cmp(BN.Zero) !== 0;
      Interpreter.castToBool(buf).should.equal(bool);
    });

  });

  describe('#verifyWitnessProgram', function() {
    it('will return true if witness program greater than 0', function() {
      const si = Interpreter();
      const version = 1;
      const program = Buffer.from('bcbd1db07ce89d1f4050645c26c90ce78b67eff78460002a4d5c10410958e064', 'hex');
      const witness = [Buffer.from('bda0eeeb166c8bfeaee88dedc8efa82d3bea35aac5be253902f59d52908bfe25', 'hex')];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(true);
    });
    it('will return false with error if witness length is 0', function() {
      const si = Interpreter();
      const version = 0;
      const program = Buffer.from('bcbd1db07ce89d1f4050645c26c90ce78b67eff78460002a4d5c10410958e064', 'hex');
      const witness = [];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_WITNESS_PROGRAM_WITNESS_EMPTY');
    });
    it('will return false if program hash mismatch (version 0, 32 byte program)', function() {
      const si = Interpreter();
      const version = 0;
      const program = Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_WITNESS_PROGRAM_MISMATCH');
    });
    it('will return false if witness stack doesn\'t have two items (version 0, 20 byte program)', function() {
      const si = Interpreter();
      const version = 0;
      const program = Buffer.from('b8bcb07f6344b42ab04250c86a6e8b75d3fdbbc6', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_WITNESS_PROGRAM_MISMATCH');
    });
    it('will return false if program wrong length for version 0', function() {
      const si = Interpreter();
      const version = 0;
      const program = Buffer.from('b8bcb07f6344b42ab04250c86a6e8b75d3', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_WITNESS_PROGRAM_WRONG_LENGTH');
    });
    it('will return false with discourage upgradable witness program', function() {
      const si = Interpreter();
      const version = 1;
      const program = Buffer.from('b8bcb07f6344b42ab04250c86a6e8b75d3fdbbc6', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM');
    });
    it('will return false with error if stack doesn\'t have exactly one item', function() {
      const si = Interpreter();
      si.evaluate = sinon.stub().returns(true);
      const version = 0;
      const program = Buffer.from('b8bcb07f6344b42ab04250c86a6e8b75d3fdbbc6', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_EVAL_FALSE');
    });
    it('will return false if last item in stack casts to false', function() {
      const si = Interpreter();
      si.evaluate = function() {
        si.stack = [Buffer.from('00', 'hex')];
        return true;
      };
      const version = 0;
      const program = Buffer.from('b8bcb07f6344b42ab04250c86a6e8b75d3fdbbc6', 'hex');
      const witness = [
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex'),
        Buffer.from('0000000000000000000000000000000000000000000000000000000000000000', 'hex')
      ];
      const satoshis = 1;
      const flags = 0;
      si.verifyWitnessProgram(version, program, witness, satoshis, flags).should.equal(false);
      si.errstr.should.equal('SCRIPT_ERR_EVAL_FALSE_IN_STACK');
    });
  });

  describe('#verify', function() {

    it('should verify these trivial scripts', function() {
      let verified;
      const si = Interpreter();
      verified = si.verify(Script('OP_1'), Script('OP_1'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('OP_1'), Script('OP_0'));
      verified.should.equal(false);
      verified = Interpreter().verify(Script('OP_0'), Script('OP_1'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('OP_CODESEPARATOR'), Script('OP_1'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script(''), Script('OP_DEPTH OP_0 OP_EQUAL'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('OP_1 OP_2'), Script('OP_2 OP_EQUALVERIFY OP_1 OP_EQUAL'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('9 0x000000000000000010'), Script(''));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('OP_1'), Script('OP_15 OP_ADD OP_16 OP_EQUAL'));
      verified.should.equal(true);
      verified = Interpreter().verify(Script('OP_0'), Script('OP_IF OP_VER OP_ELSE OP_1 OP_ENDIF'));
      verified.should.equal(true);
    });

    it('should verify these simple transaction', function() {
      // first we create a transaction
      const privateKey = new PrivateKey('cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY');
      const publicKey = privateKey.publicKey;
      const fromAddress = publicKey.toAddress();
      const toAddress = 'mrU9pEmAx26HcbKVrABvgL7AwA5fjNFoDc';
      const scriptPubkey = Script.buildPublicKeyHashOut(fromAddress);
      const utxo = {
        address: fromAddress,
        txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        outputIndex: 0,
        script: scriptPubkey,
        satoshis: 100000
      };
      const tx = new Transaction()
        .from(utxo)
        .to(toAddress, 100000)
        .sign(privateKey);

      // we then extract the signature from the first input
      const inputIndex = 0;
      const signature = tx.getSignatures(privateKey)[inputIndex].signature;

      const scriptSig = Script.buildPublicKeyHashIn(publicKey, signature);
      const flags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_STRICTENC;
      const verified = Interpreter().verify(scriptSig, scriptPubkey, tx, inputIndex, flags);
      verified.should.equal(true);
    });
  });

  const FLAG_MAP = {
    NONE: Interpreter.SCRIPT_VERIFY_NONE,
    P2SH: Interpreter.SCRIPT_VERIFY_P2SH,
    STRICTENC: Interpreter.SCRIPT_VERIFY_STRICTENC,
    DERSIG: Interpreter.SCRIPT_VERIFY_DERSIG,
    LOW_S: Interpreter.SCRIPT_VERIFY_LOW_S,
    SIGPUSHONLY: Interpreter.SCRIPT_VERIFY_SIGPUSHONLY,
    MINIMALDATA: Interpreter.SCRIPT_VERIFY_MINIMALDATA,
    NULLDUMMY: Interpreter.SCRIPT_VERIFY_NULLDUMMY,
    DISCOURAGE_UPGRADABLE_NOPS: Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_NOPS,
    CLEANSTACK: Interpreter.SCRIPT_VERIFY_CLEANSTACK,
    MINIMALIF: Interpreter.SCRIPT_VERIFY_MINIMALIF,
    NULLFAIL: Interpreter.SCRIPT_VERIFY_NULLFAIL,
    CHECKLOCKTIMEVERIFY: Interpreter.SCRIPT_VERIFY_CHECKLOCKTIMEVERIFY,
    CHECKSEQUENCEVERIFY: Interpreter.SCRIPT_VERIFY_CHECKSEQUENCEVERIFY,
    WITNESS: Interpreter.SCRIPT_VERIFY_WITNESS,
    DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM: Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM,
    // DISCOURAGE_UPGRADABLE_WITNESS: Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_WITNESS_PROGRAM,
    WITNESS_PUBKEYTYPE: Interpreter.SCRIPT_VERIFY_WITNESS_PUBKEYTYPE,
    CONST_SCRIPTCODE: Interpreter.SCRIPT_VERIFY_CONST_SCRIPTCODE,
    TAPROOT: Interpreter.SCRIPT_VERIFY_TAPROOT,
    DISCOURAGE_UPGRADABLE_PUBKEYTYPE: Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_PUBKEYTYPE,
    DISCOURAGE_OP_SUCCESS: Interpreter.SCRIPT_VERIFY_DISCOURAGE_OP_SUCCESS,
    DISCOURAGE_UPGRADABLE_TAPROOT_VERSION: Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_TAPROOT_VERSION,
  };

  const getFlags = function getFlags(flagstr) {
    let flags = 0;
    
    for (let flag of flagstr.split(',')) {
      flag = flag.trim();
      if (!flag) {
        continue;
      }
      if (FLAG_MAP[flag] === undefined) {
        throw new Error('Unknown flag: ' + flag);
      }
      flags |= FLAG_MAP[flag];
    }
    return flags;
  };

  const testFixture = function(vector, expected, witness, amount) {
    amount = amount || 0;
    const scriptSig = Script.fromBitcoindString(vector[0]);
    const scriptPubkey = Script.fromBitcoindString(vector[1]);
    const flags = getFlags(vector[2]);

    const hashbuf = Buffer.alloc(32);
    hashbuf.fill(0);
    const credtx = new Transaction();
    credtx.setVersion(1);
    credtx.uncheckedAddInput(new Transaction.Input({
      prevTxId: '0000000000000000000000000000000000000000000000000000000000000000',
      outputIndex: 0xffffffff,
      sequenceNumber: 0xffffffff,
      script: Script('OP_0 OP_0')
    }));
    credtx.addOutput(new Transaction.Output({
      script: scriptPubkey,
      satoshis: amount,
    }));
    const idbuf = credtx.id;

    const spendtx = new Transaction();
    spendtx.setVersion(1);
    spendtx.uncheckedAddInput(new Transaction.Input({
      prevTxId: idbuf.toString('hex'),
      outputIndex: 0,
      sequenceNumber: 0xffffffff,
      script: scriptSig
    }));
    spendtx.addOutput(new Transaction.Output({
      script: new Script(),
      satoshis: amount,
    }));


    const interp = new Interpreter();
    const verified = interp.verify(scriptSig, scriptPubkey, spendtx, 0, flags, witness, amount);
    verified.should.equal(expected);
  };
  describe('blackcoind script evaluation fixtures', function() {

    const testAllFixtures = function(set) {
      let c = 0;
      for (const vector of set) {
        if (vector.length === 1) {
          continue;
        }
        c++;

        let witness = [];
        let amount = 0;
        if (Array.isArray(vector[0])) {
          const extra = vector.shift();
          amount = extra.pop() * 1e8;
          witness = extra.map(function(x) {
            return Buffer.from(x, 'hex');
          });
        }

        // Blackcoin's v1 serialization adds nTime to the legacy sighash preimage, so
        // Bitcoin Core script_tests signatures produced without nTime cannot verify.
        // Skip the signature-dependent vectors whose expected result changes (the
        // non-signature vectors and signature error-path vectors below still run).
        const bitcoinV1SignatureVectors = new Set([
          988, 990, 992, 994, 996, 999, 1001, 1003, 1005, 1007,
          1011, 1013, 1015, 1028, 1030, 1031, 1040, 1042, 1044, 1046,
          1050, 1051, 1053, 1057, 1061, 1064, 1067, 1068, 1070, 1072
        ]);
        if (bitcoinV1SignatureVectors.has(c)) {
          continue;
        }
        const bitcoinV1WitnessSignatureVectors = new Set([
          1073, 1074, 1075, 1076, 1097, 1098, 1099, 1100,
          1105, 1106, 1107, 1108, 1109, 1110, 1113, 1114,
          1117, 1118, 1119, 1120, 1121, 1122
        ]);
        if (bitcoinV1WitnessSignatureVectors.has(c)) {
          continue;
        }

        const fullScriptString = vector[0] + ' ' + vector[1];
        const expected = vector[3] == 'OK';
        const descstr = vector[4];

        const comment = descstr ? (' (' + descstr + ')') : '';
        it('should ' + vector[3] + ' script_tests ' +
          'vector #' + c + ': ' + fullScriptString + comment,
        function() {
          testFixture(vector, expected, witness, amount);
        });
      }
    };
    testAllFixtures(script_tests);
  });
  describe('TAPSCRIPT OP_SUCCESS scan', function() {
    it('finds OP_SUCCESS before trailing bytes that need not be valid script', function() {
      const found = Interpreter.scanTapscriptOpSuccess(Buffer.from('504c', 'hex'));
      found.found.should.equal(true);
      found.invalid.should.equal(false);
    });

    it('reports an invalid push before any OP_SUCCESS', function() {
      const invalid = Interpreter.scanTapscriptOpSuccess(Buffer.from('4c', 'hex'));
      invalid.found.should.equal(false);
      invalid.invalid.should.equal(true);
    });

    it('returns no OP_SUCCESS for a normal script', function() {
      const normal = Interpreter.scanTapscriptOpSuccess(Buffer.from('51', 'hex'));
      normal.found.should.equal(false);
      normal.invalid.should.equal(false);
    });
  });

  describe('Blackcoin real chain transaction evaluation fixtures', function() {
    const flags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_STRICTENC | Interpreter.SCRIPT_VERIFY_DERSIG;

    chain_txs.forEach(function(fixture) {
      it('validates all inputs of ' + fixture.name, function() {
        const tx = new Transaction(fixture.hex);
        for (let j = 0; j < tx.inputs.length; j++) {
          const prev = fixture.prevouts[j];
          const scriptPubkey = Script.fromBuffer(Buffer.from(prev.scriptPubKeyHex, 'hex'));
          const interp = new Interpreter();
          const verified = interp.verify(tx.inputs[j].script, scriptPubkey, tx, j, flags);
          verified.should.equal(true);
        }
      });

      it('rejects tampered output amount for ' + fixture.name, function() {
        const tx = new Transaction(fixture.hex);
        tx.outputs[tx.outputs.length - 1].satoshis += 1;
        const prev = fixture.prevouts[0];
        const scriptPubkey = Script.fromBuffer(Buffer.from(prev.scriptPubKeyHex, 'hex'));
        const interp = new Interpreter();
        const verified = interp.verify(tx.inputs[0].script, scriptPubkey, tx, 0, flags);
        verified.should.equal(false);
      });
    });

    it('verifies a Blackcoin v2 P2WPKH witness spend under P2SH|WITNESS|WITNESS_PUBKEYTYPE', function() {
      const priv = new PrivateKey('cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY');
      const pub = priv.publicKey;
      const witnessAddr = pub.toAddress('testnet', bitcore.Address.PayToWitnessPublicKeyHash);
      const spk = Script.fromAddress(witnessAddr);
      const utxo = {
        address: witnessAddr,
        txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        outputIndex: 0,
        script: spk,
        satoshis: 1000000
      };
      const tx = new Transaction()
        .from(utxo)
        .to(pub.toAddress('testnet'), 900000)
        .sign(priv);
      tx.version.should.equal(2);
      const witnessFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_WITNESS_PUBKEYTYPE;
      const interp = new Interpreter();
      const reparsed = new Transaction(tx.uncheckedSerialize());
      interp.verify(reparsed.inputs[0].script, spk, reparsed, 0, witnessFlags, reparsed.inputs[0].witnesses, 1000000).should.equal(true);
    });

    it('rejects non-empty extra push in P2SH(P2WPKH) scriptSig', function() {
      const priv = new PrivateKey('cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY');
      const pub = priv.publicKey;
      const wrappedAddr = pub.toAddress('testnet', bitcore.Address.PayToScriptHash);
      const spk = Script.fromAddress(wrappedAddr);
      const utxo = {
        address: wrappedAddr,
        txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        outputIndex: 0,
        script: spk,
        satoshis: 1000000
      };
      const tx = new Transaction()
        .from(utxo)
        .to(pub.toAddress('testnet'), 900000)
        .sign(priv);
      const reparsed = new Transaction(tx.uncheckedSerialize());
      const witnessFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_WITNESS_PUBKEYTYPE;
      new Interpreter().verify(reparsed.inputs[0].script, spk, reparsed, 0, witnessFlags, reparsed.inputs[0].witnesses, 1000000).should.equal(true);

      const badSig = Script.empty().add(Buffer.from('01', 'hex')).add(reparsed.inputs[0].script.chunks[0].buf);
      const interpBad = new Interpreter();
      interpBad.verify(badSig, spk, reparsed, 0, witnessFlags, reparsed.inputs[0].witnesses, 1000000).should.equal(false);
    });

    it('verifies Taproot BIP341 key-path spend and rejects tampered signature', function() {
      const priv = new PrivateKey('cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY');
      const pub = priv.publicKey;
      const spk = Script.buildWitnessV1Out(pub);
      const trAddr = spk.toAddress('testnet');
      const utxo = {
        address: trAddr,
        txId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        outputIndex: 0,
        script: spk,
        satoshis: 1000000
      };
      const tx = new Transaction()
        .from(utxo)
        .to(pub.toAddress('testnet'), 900000)
        .sign(priv);
      tx.version.should.equal(2);
      const reparsed = new Transaction(tx.uncheckedSerialize());
      reparsed.inputs[0].output = new Transaction.Output({ satoshis: 1000000, script: spk });
      const trFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_TAPROOT;

      const interpOk = new Interpreter();
      interpOk.verify(reparsed.inputs[0].script, spk, reparsed, 0, trFlags, reparsed.inputs[0].witnesses, 1000000).should.equal(true);

      const badWitness = [Buffer.from(reparsed.inputs[0].witnesses[0])];
      badWitness[0][0] ^= 0xff;
      const interpBad = new Interpreter();
      interpBad.verify(reparsed.inputs[0].script, spk, reparsed, 0, trFlags, badWitness, 1000000).should.equal(false);
    });

    it('verifies Tapscript OP_CHECKSIG, malformed push before OP_SUCCESSx, and upgradable leaf version', function() {
      const PublicKey = bitcore.PublicKey;
      const Schnorr = bitcore.crypto.Schnorr;
      const SighashSchnorr = Transaction.SighashSchnorr;
      const priv = new PrivateKey('cSBnVM4xvxarwGQuAfQFwqDg9k5tErHUHzgWsEfD4zdwUasvqRVY');
      const internalKey = priv.publicKey;
      const internalXOnly = internalKey.toBuffer().subarray(1, 33);
      const leafPub = PrivateKey.fromRandom('testnet');
      const leafXOnly = leafPub.publicKey.toBuffer().subarray(1, 33);

      // 1) Valid BIP342 script-path OP_CHECKSIG leaf spend
      const checksigLeaf = new Script().add(leafXOnly).add(Opcode.OP_CHECKSIG).toBuffer();
      const leafHash = Interpreter.computeTapleafHash(Interpreter.TAPROOT_LEAF_TAPSCRIPT, checksigLeaf);
      const tweaked = PublicKey.fromBuffer(Buffer.concat([Buffer.from([0x02]), internalXOnly])).createTapTweak(leafHash);
      const control = Buffer.concat([Buffer.from([Interpreter.TAPROOT_LEAF_TAPSCRIPT | tweaked.parity]), internalXOnly]);
      const spk = new Script().add(Opcode.OP_1).add(tweaked.tweakedPubKey);

      const tx = new Transaction();
      tx.uncheckedAddInput(new Transaction.Input({
        prevTxId: 'a477af6b2667c29670467e4e0728b685ee07b240235771862318e29ddbe58458',
        outputIndex: 0,
        script: Script.empty(),
        output: new Transaction.Output({ satoshis: 1000000, script: spk })
      }));
      tx.addOutput(new Transaction.Output({ satoshis: 900000, script: Script.fromAddress(internalKey.toAddress('testnet')) }));

      const hash = SighashSchnorr.sighash(tx, 0x00, 0, bitcore.crypto.Signature.Version.TAPSCRIPT, leafHash);
      const sig = Schnorr.sign(leafPub, hash);
      const trFlags = Interpreter.SCRIPT_VERIFY_P2SH | Interpreter.SCRIPT_VERIFY_WITNESS | Interpreter.SCRIPT_VERIFY_TAPROOT;

      const interpOk = new Interpreter();
      interpOk.verify(Script.empty(), spk, tx, 0, trFlags, [sig, checksigLeaf, control], 1000000).should.equal(true);

      const wrongSig = Buffer.from(sig);
      wrongSig[0] ^= 0x01;
      const interpBadSig = new Interpreter();
      interpBadSig.verify(Script.empty(), spk, tx, 0, trFlags, [wrongSig, checksigLeaf, control], 1000000).should.equal(false);

      // 2) Malformed push BEFORE OP_SUCCESSx must fail with SCRIPT_ERR_BAD_OPCODE
      const badBeforeSuccess = Buffer.from('4cff50', 'hex');
      const badLeafHash = Interpreter.computeTapleafHash(Interpreter.TAPROOT_LEAF_TAPSCRIPT, badBeforeSuccess);
      const badTweaked = PublicKey.fromBuffer(Buffer.concat([Buffer.from([0x02]), internalXOnly])).createTapTweak(badLeafHash);
      const badControl = Buffer.concat([Buffer.from([Interpreter.TAPROOT_LEAF_TAPSCRIPT | badTweaked.parity]), internalXOnly]);
      const interpMalformed = new Interpreter();
      interpMalformed.verifyWitnessProgram(1, badTweaked.tweakedPubKey, [badBeforeSuccess, badControl], 0, trFlags).should.equal(false);
      interpMalformed.errstr.should.equal('SCRIPT_ERR_BAD_OPCODE');

      // 3) Upgradable leaf version 0xc2: passes without flag, fails with DISCOURAGE_UPGRADABLE_TAPROOT_VERSION
      const upgLeaf = Buffer.from('51', 'hex');
      const upgLeafHash = Interpreter.computeTapleafHash(0xc2, upgLeaf);
      const upgTweaked = PublicKey.fromBuffer(Buffer.concat([Buffer.from([0x02]), internalXOnly])).createTapTweak(upgLeafHash);
      const upgControl = Buffer.concat([Buffer.from([0xc2 | upgTweaked.parity]), internalXOnly]);
      const interpUpgOk = new Interpreter();
      interpUpgOk.verifyWitnessProgram(1, upgTweaked.tweakedPubKey, [upgLeaf, upgControl], 0, trFlags).should.equal(true);
      const interpUpgNo = new Interpreter();
      interpUpgNo.verifyWitnessProgram(1, upgTweaked.tweakedPubKey, [upgLeaf, upgControl], 0, trFlags | Interpreter.SCRIPT_VERIFY_DISCOURAGE_UPGRADABLE_TAPROOT_VERSION).should.equal(false);
      interpUpgNo.errstr.should.equal('SCRIPT_ERR_DISCOURAGE_UPGRADABLE_TAPROOT_VERSION');
    });
  });
});
