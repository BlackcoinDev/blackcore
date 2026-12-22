import logger from '../../logger';
import { BitcoinBlock, IBtcBlock } from '../../models/block';
import { CoinStorage } from '../../models/coin';
import { EventStorage } from '../../models/events';
import { StorageService } from '../../services/storage';
import { BitcoinBlockType } from '../../types/namespaces/Bitcoin';
import { BlackcoinTransactionStorage, IBlkTransaction, isCoinstakeTx } from './transaction';

export async function getBlackcoinBlockFee(params: {
  chain: string;
  network: string;
  blockId: string;
}): Promise<NonNullable<IBtcBlock['feeData']>> {
  const { chain, network, blockId } = params;
  const transactions = (blockId.length >= 64
    ? await BlackcoinTransactionStorage.collection.find({ chain, network, blockHash: blockId }).toArray()
    : await BlackcoinTransactionStorage.collection.find({ chain, network, blockHeight: parseInt(blockId, 10) }).toArray()
  ) as Array<IBlkTransaction>;
  if (transactions.length <= 1) {
    return { feeTotal: 0, mean: 0, median: 0, mode: 0 };
  }

  let feeRateSum = 0;
  let feeTotal = 0;
  const feeRates: number[] = [];
  const freq: Record<number, number> = {};
  let mode = 0;
  let maxCount = 0;

  for (const tx of transactions) {
    if (tx.coinbase || tx.coinstake) continue;
    const rate = tx.fee && tx.size ? tx.fee / tx.size : 0;
    feeRates.push(rate);
    feeRateSum += rate;
    feeTotal += tx.fee || 0;

    freq[rate] = (freq[rate] || 0) + 1;
    if (freq[rate] > maxCount) {
      mode = rate;
      maxCount = freq[rate];
    }
  }

  if (feeRates.length === 0) {
    return { feeTotal: 0, mean: 0, median: 0, mode: 0 };
  }

  const mean = feeRateSum / feeRates.length;
  feeRates.sort((a, b) => a - b);
  const median = feeRates.length % 2 === 1
    ? feeRates[Math.floor(feeRates.length / 2)]
    : (feeRates[feeRates.length / 2 - 1] + feeRates[feeRates.length / 2]) / 2;

  return { feeTotal, mean, median, mode };
}

export class BlackcoinBlock extends BitcoinBlock {
  constructor(storage?: StorageService) {
    super(storage);
  }

  async processBlock(params: {
    block: BitcoinBlockType;
    parentChain?: string;
    forkHeight?: number;
    initialSyncComplete: boolean;
    chain: string;
    network: string;
    initialHeight?: number;
  }) {
    const { chain, network, block, parentChain, forkHeight, initialSyncComplete } = params;
    const blockOp = await this.getBlockOp(params);
    const convertedBlock = blockOp.updateOne.update.$set;
    const { height, timeNormalized, time } = convertedBlock;

    const previousBlock = await this.collection.findOne({ hash: convertedBlock.previousBlockHash, chain, network });

    await this.collection.bulkWrite([blockOp]);
    if (previousBlock) {
      await this.collection.updateOne(
        { chain, network, hash: previousBlock.hash },
        { $set: { nextBlockHash: convertedBlock.hash } }
      );
      logger.debug('Updating previous block.nextBlockHash %o', convertedBlock.hash);
    }

    await BlackcoinTransactionStorage.batchImport({
      txs: block.transactions,
      blockHash: convertedBlock.hash,
      blockTime: new Date(time),
      blockTimeNormalized: new Date(timeNormalized),
      height,
      chain,
      network,
      parentChain,
      forkHeight,
      initialSyncComplete
    });

    if (initialSyncComplete) {
      EventStorage.signalBlock(convertedBlock);
    }

    const feeData = await this.getBlockFee({ chain, network, blockId: block.hash });

    await this.collection.updateOne(
      { hash: convertedBlock.hash, chain, network },
      { $set: { processed: true, feeData } }
    );
  }

  async getBlockOp(params: { block: BitcoinBlockType; chain: string; network: string; initialHeight?: number }) {
    const op = await super.getBlockOp(params);
    const { block, chain, network } = params;
    const coinstake = block.transactions.length > 1 ? block.transactions[1] : undefined;

    if (isCoinstakeTx(coinstake)) {
      const inputs = coinstake!.inputs.map(input => input.toObject());
      let inputTotal = 0;
      let missingInput = false;

      for (const input of inputs) {
        const coin = await CoinStorage.collection.findOne({
          chain,
          network,
          mintTxid: input.prevTxId,
          mintIndex: input.outputIndex
        });
        if (!coin) {
          logger.warn(
            `Missing coinstake input coin for ${chain}:${network} block ${block.hash}: ${input.prevTxId}:${input.outputIndex}`
          );
          missingInput = true;
          break;
        }
        inputTotal += coin.value;
      }

      if (!missingInput) {
        op.updateOne.update.$set.reward = coinstake!.outputAmount - inputTotal;
      }
    }

    return op;
  }

  async getBlockFee(params: { chain: string; network: string; blockId: string }) {
    return getBlackcoinBlockFee(params);
  }
}

export const BlackcoinBlockStorage = new BlackcoinBlock();
