import logger from '../../logger';
import { BitcoinBlockStorage } from '../../models/block';
import { ChainStateProvider } from '../../providers/chain-state';
import { VerificationPeer } from '../bitcoin/VerificationPeer';
import { BlackcoinBlockStorage } from './block';
import { configureBlackcoinP2P } from './p2p';
import { IBlkTransaction } from './transaction';

export class BlackcoinVerificationPeer extends VerificationPeer {
  constructor({ chain, network, chainConfig, blockModel = BlackcoinBlockStorage }) {
    super({ chain, network, chainConfig, blockModel });
    configureBlackcoinP2P(this as any);
  }

  async resync(start: number, end: number) {
    const { chain, network } = this;
    let currentHeight = Math.max(1, start);
    while (currentHeight < end) {
      const locatorHashes = await ChainStateProvider.getLocatorHashes({
        chain,
        network,
        startHeight: Math.max(1, currentHeight - 30),
        endHeight: currentHeight
      });
      const headers = await this.getHeaders(locatorHashes);
      if (!headers.length) {
        logger.info(`${chain}:${network} up to date.`);
        break;
      }
      const headerCount = Math.min(headers.length, end - currentHeight);
      logger.info(`Re-Syncing ${headerCount} blocks for ${chain} ${network}`);
      let lastLog = Date.now();
      for (const header of headers) {
        if (currentHeight <= end) {
          const block = await this.getBlock(header.hash);
          await this.blockModel.processBlock({ chain, network, block, initialSyncComplete: true });
          const nextBlock = await BitcoinBlockStorage.collection.findOne({
            chain,
            network,
            previousBlockHash: block.hash
          });
          if (nextBlock) {
            await BitcoinBlockStorage.collection.updateOne(
              { chain, network, hash: block.hash },
              { $set: { nextBlockHash: nextBlock.hash } }
            );
          }
        }
        currentHeight++;
        if (Date.now() - lastLog > 100) {
          logger.info('Re-Sync: %o', {
            chain,
            network,
            height: currentHeight
          });
          lastLog = Date.now();
        }
      }
    }
  }

  async validateDataForBlock(blockNum: number, tipHeight: number, log = false) {
    const result = await super.validateDataForBlock(blockNum, tipHeight, false);
    const errors = result.errors.filter(err => {
      if (err.type === 'NEG_FEE') {
        const tx = err.payload?.tx as IBlkTransaction | undefined;
        if (tx?.coinstake) {
          return false;
        }
      }
      return true;
    });
    if (log) {
      for (const err of errors) {
        console.log(JSON.stringify(err));
      }
    }
    return { success: errors.length === 0, errors };
  }
}
