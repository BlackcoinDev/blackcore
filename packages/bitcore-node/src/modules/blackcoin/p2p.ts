import { inherits } from 'util';
import { StateStorage } from '../../models/state';
import { ChainStateProvider } from '../../providers/chain-state';
import { SpentHeightIndicators } from '../../types/Coin';
import { BitcoinTransaction } from '../../types/namespaces/Bitcoin';
import { BitcoinP2PWorker } from '../bitcoin/p2p';
import { UtxoMultiThreadSync } from '../bitcoin/sync';
import { BlackcoinBlockStorage } from './block';
import { BlackcoinTransactionStorage } from './transaction';

export const BLACKCOIN_PROTOCOL_VERSION = 70016;
export const MSG_WITNESS_FLAG = 0x40000000;
export const MSG_WITNESS_TX = MSG_WITNESS_FLAG + 1;
export const MSG_WITNESS_BLOCK = MSG_WITNESS_FLAG + 2;
export const BLACKCOIN_NOOP_COMMANDS = [
  'wtxidrelay',
  'sendaddrv2',
  'sendcmpct',
  'addrv2',
  'sendheaders',
  'feefilter',
  'sendtxrcncl'
] as const;

export function makeNoopMessage(command: string, BaseMessage: any) {
  function NoopMessage(this: any, _arg: any, options: any) {
    BaseMessage.call(this, options);
    this.command = command;
  }
  inherits(NoopMessage, BaseMessage);
  NoopMessage.prototype.setPayload = function() {};
  NoopMessage.prototype.getPayload = function() {
    return Buffer.alloc(0);
  };
  return NoopMessage;
}

export function createBlackcoinHeadersMessage(bitcoreLib: any, bitcoreP2p: any) {
  const BaseMessage = bitcoreP2p.Messages.Message;
  const { BufferReader, BufferWriter } = bitcoreLib.encoding;

  function BlackcoinHeadersMessage(this: any, arg: any, options: any) {
    BaseMessage.call(this, options);
    this.BlockHeader = options.BlockHeader;
    this.command = 'headers';
    if (arg != null && !(Array.isArray(arg) && (arg.length === 0 || arg[0] instanceof this.BlockHeader))) {
      throw new TypeError('First argument is expected to be an array of BlockHeader instances');
    }
    this.headers = arg;
  }
  inherits(BlackcoinHeadersMessage, BaseMessage);

  BlackcoinHeadersMessage.prototype.setPayload = function(payload: Buffer) {
    this.headers = [];
    if (!payload || payload.length === 0) {
      return;
    }
    const parser = new BufferReader(payload);
    const count = parser.readVarintNum();
    for (let i = 0; i < count; i++) {
      const header = this.BlockHeader.fromRawBufferReader(parser);
      this.headers.push(header);
      const txnCount = parser.readVarintNum();
      if (txnCount !== 0) {
        throw new Error(`Expected 0 transactions in Blackcoin headers entry, got ${txnCount}`);
      }
      const sigLen = parser.readVarintNum();
      if (sigLen !== 0) {
        throw new Error(`Expected empty block signature in Blackcoin headers entry, got ${sigLen}`);
      }
    }
    if (!parser.finished()) {
      throw new Error('Trailing bytes in Blackcoin headers message payload');
    }
  };

  BlackcoinHeadersMessage.prototype.getPayload = function() {
    const bw = new BufferWriter();
    const headers = this.headers || [];
    bw.writeVarintNum(headers.length);
    for (const header of headers) {
      bw.write(header.toRaw());
      bw.writeUInt8(0); // empty vtx
      bw.writeUInt8(0); // empty vchBlockSig
    }
    return bw.concat();
  };

  return BlackcoinHeadersMessage;
}

export function configureBlackcoinP2P(worker: {
  bitcoreLib: any;
  bitcoreP2p: any;
  network: string;
  chainConfig: any;
  messages: any;
  pool: any;
}) {
  const { bitcoreLib, bitcoreP2p, network, chainConfig } = worker;
  const blkNetwork = bitcoreLib.Networks.get(network);
  if (!blkNetwork) {
    throw new Error(`Unknown Blackcoin network: ${network}`);
  }

  const messages = new bitcoreP2p.Messages({
    protocolVersion: BLACKCOIN_PROTOCOL_VERSION,
    network: blkNetwork,
    Block: bitcoreLib.Block,
    BlockHeader: bitcoreLib.BlockHeader,
    Transaction: bitcoreLib.Transaction,
    MerkleBlock: bitcoreLib.MerkleBlock
  });

  messages.add('headers', 'Headers', createBlackcoinHeadersMessage(bitcoreLib, bitcoreP2p));
  for (const cmd of BLACKCOIN_NOOP_COMMANDS) {
    messages.add(cmd, cmd, makeNoopMessage(cmd, bitcoreP2p.Messages.Message));
  }

  // Upgrade TX/BLOCK getdata requests to BIP144 witness inventory types so P2P
  // block/tx sizes and feeData match RPC getblock [hash, 0] (zero upstream edits).
  const baseGetData = messages.GetData;
  const upgradeInvType = (inv: { type: number; hash: Buffer }) => {
    if (inv.type === bitcoreP2p.Inventory.TYPE.TX) {
      return new bitcoreP2p.Inventory({ type: MSG_WITNESS_TX, hash: inv.hash });
    }
    if (inv.type === bitcoreP2p.Inventory.TYPE.BLOCK) {
      return new bitcoreP2p.Inventory({ type: MSG_WITNESS_BLOCK, hash: inv.hash });
    }
    return inv;
  };
  const witnessGetData: any = (inventory: any) =>
    baseGetData(Array.isArray(inventory) ? inventory.map(upgradeInvType) : inventory);
  witnessGetData._constructor = baseGetData._constructor;
  witnessGetData.fromBuffer = baseGetData.fromBuffer;
  witnessGetData.forBlock = (hash: string) =>
    baseGetData([bitcoreP2p.Inventory.forItem(MSG_WITNESS_BLOCK, hash)]);
  witnessGetData.forTransaction = (hash: string) =>
    baseGetData([bitcoreP2p.Inventory.forItem(MSG_WITNESS_TX, hash)]);
  witnessGetData.forFilteredBlock = baseGetData.forFilteredBlock;
  messages.GetData = witnessGetData;

  const pool = new bitcoreP2p.Pool({
    addrs: chainConfig.trustedPeers.map((peer: { host: string; port: number }) => ({
      ip: { v4: peer.host },
      port: peer.port
    })),
    dnsSeed: false,
    listenAddr: false,
    network: blkNetwork,
    messages
  });

  worker.messages = messages;
  worker.pool = pool;
}

export class BlackcoinP2PWorker extends BitcoinP2PWorker {
  constructor({ chain, network, chainConfig, blockModel = BlackcoinBlockStorage }) {
    super({ chain, network, chainConfig, blockModel });
    configureBlackcoinP2P(this as any);

    this.multiThreadSync.removeAllListeners();
    this.multiThreadSync = new UtxoMultiThreadSync({
      chain,
      network,
      config: chainConfig,
      callbacks: {
        getHeaders: () => (this as any).getHeadersForSync(),
        processBlock: (block) => this.processBlock(block),
        getLocalTip: () => ChainStateProvider.getLocalTip({ chain, network }),
        deserializeBlock: (rawHex) => this.bitcoreLib.Block.fromBuffer(Buffer.from(rawHex, 'hex'))
      }
    });
    this.multiThreadSync.once('INITIALSYNCDONE', async () => {
      this.initialSyncComplete = true;
      await StateStorage.collection.findOneAndUpdate(
        {},
        { $addToSet: { initialSyncComplete: `${chain}:${network}` } },
        { upsert: true }
      );
      this.events.emit('SYNCDONE');
    });
  }

  async processTransaction(tx: BitcoinTransaction): Promise<any> {
    const now = new Date();
    await this.write(() =>
      BlackcoinTransactionStorage.batchImport({
        chain: this.chain,
        network: this.network,
        txs: [tx],
        height: SpentHeightIndicators.pending,
        mempoolTime: now,
        blockTime: now,
        blockTimeNormalized: now,
        initialSyncComplete: true
      })
    );
  }
}
