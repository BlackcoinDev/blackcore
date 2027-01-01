'use strict';

const BN = require('../crypto/bn');
const Hash = require('../crypto/hash');
const BufferReader = require('../encoding/bufferreader');
const BufferWriter = require('../encoding/bufferwriter');
const Networks = require('../networks');
const BufferUtil = require('../util/buffer');
const $ = require('../util/preconditions');

/**
 * Instantiate a BlockHeader from a Buffer, JSON object, or Object with
 * the properties of the BlockHeader
 *
 * @param {*} - A Buffer, JSON string, or Object
 * @returns {BlockHeader} - An instance of block header
 * @constructor
 */
const BlockHeader = function BlockHeader(arg) {
  if (!(this instanceof BlockHeader)) {
    return new BlockHeader(arg);
  }
  const info = BlockHeader._from(arg);
  this.version = info.version;
  this.prevHash = info.prevHash;
  this.merkleRoot = info.merkleRoot;
  this.time = info.time;
  this.timestamp = info.time;
  this.bits = info.bits;
  this.nonce = info.nonce;
  this.flags = info.flags || 0;

  if (info.hash) {
    $.checkState(
      this.hash === info.hash,
      'Argument object hash property does not match block hash.'
    );
  }

  return this;
};

/**
 * @param {*} - A Buffer, JSON string or Object
 * @returns {Object} - An object representing block header data
 * @throws {TypeError} - If the argument was not recognized
 * @private
 */
BlockHeader._from = function _from(arg) {
  let info = {};
  if (BufferUtil.isBuffer(arg)) {
    info = BlockHeader._fromBufferReader(BufferReader(arg));
  } else if (typeof arg === 'object' && arg !== null) {
    info = BlockHeader._fromObject(arg);
  } else {
    throw new TypeError('Unrecognized argument for BlockHeader');
  }
  return info;
};

/**
 * @param {Object} - A JSON string
 * @returns {Object} - An object representing block header data
 * @private
 */
BlockHeader._fromObject = function _fromObject(data) {
  $.checkArgument(data, 'data is required');
  let prevHash = data.prevHash;
  let merkleRoot = data.merkleRoot;
  if (typeof data.prevHash === 'string') {
    prevHash = BufferUtil.reverse(Buffer.from(data.prevHash, 'hex'));
  }
  if (typeof data.merkleRoot === 'string') {
    merkleRoot = BufferUtil.reverse(Buffer.from(data.merkleRoot, 'hex'));
  }
  const info = {
    hash: data.hash,
    version: data.version,
    prevHash: prevHash,
    merkleRoot: merkleRoot,
    time: data.time,
    timestamp: data.time,
    bits: data.bits,
    nonce: data.nonce,
    flags: data.flags || 0
  };
  return info;
};

/**
 * @param {Object} - A plain JavaScript object
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromObject = function fromObject(obj) {
  const info = BlockHeader._fromObject(obj);
  return new BlockHeader(info);
};

/**
 * @param {Binary} - Raw block binary data or buffer
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromRawBlock = function fromRawBlock(data) {
  if (!BufferUtil.isBuffer(data)) {
    data = Buffer.from(data, 'binary');
  }
  const br = BufferReader(data);
  br.pos = BlockHeader.Constants.START_OF_HEADER;
  const info = BlockHeader._fromBufferReader(br);
  return new BlockHeader(info);
};

/**
 * @param {Buffer} - A buffer of the block header
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromBuffer = function fromBuffer(buf) {
  const info = BlockHeader._fromBufferReader(BufferReader(buf));
  return new BlockHeader(info);
};

/**
 * @param {string} - A hex encoded buffer of the block header
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromString = function fromString(str) {
  const buf = Buffer.from(str, 'hex');
  return BlockHeader.fromBuffer(buf);
};

/**
 * @param {BufferReader} - A BufferReader of the block header
 * @returns {Object} - An object representing block header data
 * @private
 */
BlockHeader._fromBufferReader = function _fromBufferReader(br, withFlags) {
  const info = {};
  info.version = br.readInt32LE();
  info.prevHash = br.read(32);
  info.merkleRoot = br.read(32);
  info.time = br.readUInt32LE();
  info.bits = br.readUInt32LE();
  info.nonce = br.readUInt32LE();
  info.flags = withFlags ? br.readUInt32LE() : 0;
  return info;
};

/**
 * @param {BufferReader} - A BufferReader of the block header (disk format, 80B)
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromBufferReader = function fromBufferReader(br) {
  const info = BlockHeader._fromBufferReader(br, false);
  return new BlockHeader(info);
};

/**
 * @param {BufferReader} - A BufferReader of the block header (wire format with nFlags, 84B)
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromRawBufferReader = function fromRawBufferReader(br) {
  const info = BlockHeader._fromBufferReader(br, true);
  return new BlockHeader(info);
};

/**
 * @param {Buffer} - A wire-format buffer of the block header (84B with nFlags)
 * @returns {BlockHeader} - An instance of block header
 */
BlockHeader.fromRaw = function fromRaw(buf) {
  return BlockHeader.fromRawBufferReader(BufferReader(buf));
};

/**
 * @returns {Object} - A plain object of the BlockHeader
 */
BlockHeader.prototype.toObject = BlockHeader.prototype.toJSON = function toObject() {
  return {
    hash: this.hash,
    version: this.version,
    prevHash: BufferUtil.reverse(this.prevHash).toString('hex'),
    merkleRoot: BufferUtil.reverse(this.merkleRoot).toString('hex'),
    time: this.time,
    bits: this.bits,
    nonce: this.nonce,
    flags: this.flags || 0
  };
};

/**
 * @returns {Buffer} - An 80-byte disk-format Buffer of the BlockHeader (never includes nFlags)
 */
BlockHeader.prototype.toBuffer = function toBuffer() {
  return this.toBufferWriter(undefined, false).concat();
};

/**
 * @returns {Buffer} - An 84-byte wire-format Buffer of the BlockHeader (includes nFlags)
 */
BlockHeader.prototype.toRaw = function toRaw() {
  return this.toBufferWriter(undefined, true).concat();
};

/**
 * @returns {string} - A hex encoded string of the BlockHeader
 */
BlockHeader.prototype.toString = function toString() {
  return this.toBuffer().toString('hex');
};

/**
 * @param {BufferWriter} - An existing instance BufferWriter
 * @param {Boolean=} withFlags - Include 4-byte SER_POSMARKER nFlags (wire format)
 * @returns {BufferWriter} - An instance of BufferWriter representation of the BlockHeader
 */
BlockHeader.prototype.toBufferWriter = function toBufferWriter(bw, withFlags) {
  if (!bw) {
    bw = new BufferWriter();
  }
  bw.writeInt32LE(this.version);
  bw.write(this.prevHash);
  bw.write(this.merkleRoot);
  bw.writeUInt32LE(this.time);
  bw.writeUInt32LE(this.bits);
  bw.writeUInt32LE(this.nonce);
  if (withFlags) {
    bw.writeUInt32LE((this.flags || 0) >>> 0);
  }
  return bw;
};

/**
 * Returns the target difficulty for this block
 * @param {Number} bits
 * @returns {BN} An instance of BN with the decoded difficulty bits
 */
BlockHeader.prototype.getTargetDifficulty = function getTargetDifficulty(bits) {
  bits = bits || this.bits;

  // eslint-disable-next-line no-bitwise
  let target = new BN(bits & 0xffffff);
  // eslint-disable-next-line no-bitwise
  let mov = 8 * ((bits >>> 24) - 3);
  while (mov-- > 0) {
    target = target.mul(new BN(2));
  }
  return target;
};

/**
 * Matches blackcoin-more GetDifficulty() (src/rpc/blockchain.cpp)
 * @return {Number}
 */
BlockHeader.prototype.getDifficulty = function getDifficulty() {
  // eslint-disable-next-line no-bitwise
  let nShift = (this.bits >> 24) & 0xff;
  // eslint-disable-next-line no-bitwise
  let dDiff = 0x0000ffff / (this.bits & 0x00ffffff);

  while (nShift < 29) {
    dDiff *= 256.0;
    nShift++;
  }
  while (nShift > 29) {
    dDiff /= 256.0;
    nShift--;
  }

  return dDiff;
};

/**
 * @returns {Buffer} - The little endian hash buffer of the header
 */
BlockHeader.prototype._getHash = function hash() {
  const buf = this.toBuffer(); // always 80-byte disk header, never nFlags
  if (this.version > 6) {
    return Hash.sha256sha256(buf);
  }
  return Hash.scrypt(buf);
};

const idProperty = {
  configurable: false,
  enumerable: true,
  /**
   * @returns {string} - The big endian hash buffer of the header
   */
  get: function() {
    if (!this._id) {
      this._id = BufferReader(this._getHash()).readReverse().toString('hex');
    }
    return this._id;
  },
  set: function () {/** no op */}
};
Object.defineProperty(BlockHeader.prototype, 'id', idProperty);
Object.defineProperty(BlockHeader.prototype, 'hash', idProperty);

/**
 * Matches blackcoin-more FutureDrift() (src/validation.cpp): +15s after
 * Protocol V2, +10m before it, and +24h on regtest.
 * @param {string|Network=} network - Optional network; regtest gets the loose rule
 * @returns {Boolean} - If timestamp is not too far in the future
 */
BlockHeader.prototype.validTimestamp = function validTimestamp(network) {
  const currentTime = Math.round(new Date().getTime() / 1000);
  let maxTimeOffset = BlockHeader.Constants.MAX_TIME_OFFSET;
  // Consensus::Params::IsProtocolV2(nTime)
  if (currentTime <= BlockHeader.Constants.PROTOCOL_V2_TIME ||
      currentTime === BlockHeader.Constants.PROTOCOL_V2_TIME_EXCEPTION) {
    maxTimeOffset = BlockHeader.Constants.MAX_LEGACY_TIME_OFFSET;
  }
  if (Networks.get(network)?.name === 'regtest') {
    maxTimeOffset = BlockHeader.Constants.MAX_REGTEST_TIME_OFFSET;
  }
  if (this.time > currentTime + maxTimeOffset) {
    return false;
  }
  return true;
};

/**
 * @returns {Boolean} - If the proof-of-work hash satisfies the target difficulty
 */
BlockHeader.prototype.validProofOfWork = function validProofOfWork() {
  const pow = new BN(BufferReader(this._getHash()).readReverse().toString('hex'), 'hex');
  const target = this.getTargetDifficulty();

  if (pow.cmp(target) > 0) {
    return false;
  }
  return true;
};

/**
 * @returns {string} - A string formatted for the console
 */
BlockHeader.prototype.inspect = function inspect() {
  return '<BlockHeader ' + this.id + '>';
};

BlockHeader.Constants = {
  START_OF_HEADER: 8, // Start buffer position in raw block data
  MAX_TIME_OFFSET: 15, // Protocol V2+ FutureDrift (seconds)
  MAX_LEGACY_TIME_OFFSET: 10 * 60, // Pre-Protocol V2 FutureDrift (seconds)
  MAX_REGTEST_TIME_OFFSET: 24 * 60 * 60, // Regtest FutureDrift (seconds)
  PROTOCOL_V2_TIME: 1407053625,
  PROTOCOL_V2_TIME_EXCEPTION: 1407053678,
  LARGEST_HASH: new BN('10000000000000000000000000000000000000000000000000000000000000000', 'hex')
};

module.exports = BlockHeader;
