import { Readable } from 'stream';
import { IBtcTransaction, TransactionModel, TxOp } from '../../models/transaction';
import { StorageService } from '../../services/storage';
import { BitcoinTransaction } from '../../types/namespaces/Bitcoin';

export type IBlkTransaction = IBtcTransaction & {
  coinstake?: boolean;
};

export type BlkTxOp = Omit<TxOp, 'updateOne'> & {
  updateOne: Omit<TxOp['updateOne'], 'update'> & {
    update: {
      $set: TxOp['updateOne']['update']['$set'] & { coinstake?: boolean };
      $setOnInsert?: TxOp['updateOne']['update']['$set'] & { coinstake?: boolean };
    };
  };
};

export function isCoinstakeTx(tx: any): boolean {
  return typeof tx?.isCoinstake === 'function' && Boolean(tx.isCoinstake());
}

/**
 * Isolated Blackcoin transaction model that inherits TransactionModel without
 * modifying upstream src/models/transaction.ts:
 * - Converts non-P2PK literal "false" addresses (empty coinstake vout[0], OP_RETURN)
 *   to "" after super.streamMintOps() finishes its P2PK recovery branch.
 * - Persists `coinstake` on tx documents in streamTxOps().
 */
export class BlackcoinTransactionModel extends TransactionModel {
  constructor(storage?: StorageService) {
    super(storage);
  }

  async streamMintOps(params: {
    txs: Array<BitcoinTransaction>;
    height: number;
    parentChain?: string;
    forkHeight?: number;
    initialSyncComplete: boolean;
    chain: string;
    network: string;
    mintStream: Readable;
  }) {
    const targetStream = params.mintStream;
    const wrappedStream = {
      push(chunk: any) {
        if (Array.isArray(chunk)) {
          for (const op of chunk) {
            if (op?.updateOne?.update?.$set?.address === 'false') {
              op.updateOne.update.$set.address = '';
            }
          }
        }
        return targetStream.push(chunk);
      }
    } as unknown as Readable;

    return super.streamMintOps({ ...params, mintStream: wrappedStream });
  }

  async streamTxOps(params: Parameters<TransactionModel['streamTxOps']>[0]) {
    const { parentChain, forkHeight, height, network, txStream } = params;
    const coinstakeByTxid = new Map<string, boolean>();

    if (parentChain && forkHeight && height < forkHeight) {
      const parentTxs = (await this.collection
        .find({ blockHeight: height, chain: parentChain, network })
        .project({ txid: 1, coinstake: 1 })
        .toArray()) as Array<{ txid: string; coinstake?: boolean }>;
      for (const parentTx of parentTxs) {
        if (parentTx.coinstake !== undefined) {
          coinstakeByTxid.set(parentTx.txid, parentTx.coinstake);
        }
      }
    } else {
      for (const tx of params.txs) {
        const txid = tx._hash || tx.hash;
        if (txid) {
          coinstakeByTxid.set(txid, isCoinstakeTx(tx));
        }
      }
    }

    const wrappedStream = {
      push(chunk: any) {
        if (Array.isArray(chunk)) {
          for (const op of chunk as Array<BlkTxOp>) {
            const txid = op?.updateOne?.filter?.txid;
            const flag = txid ? coinstakeByTxid.get(txid) : undefined;
            if (flag !== undefined) {
              op.updateOne.update.$set.coinstake = flag;
            }
          }
        }
        return txStream.push(chunk);
      }
    } as unknown as Readable;

    return super.streamTxOps({ ...params, txStream: wrappedStream });
  }
}

export const BlackcoinTransactionStorage = new BlackcoinTransactionModel();
