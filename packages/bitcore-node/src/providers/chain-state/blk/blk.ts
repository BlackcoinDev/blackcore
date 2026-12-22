import { Validation } from '@bitpay-labs/crypto-wallet-core';
import { CacheStorage } from '../../../models/cache';
import { getBlackcoinBlockFee } from '../../../modules/blackcoin/block';
import { Event } from '../../../services/event';
import { InternalStateProvider } from '../internal/internal';
import type { GetEstimateSmartFeeParams } from '../../../types/namespaces/ChainStateProvider';

export class BLKStateProvider extends InternalStateProvider {
  constructor(chain: string = 'BLK') {
    super(chain);
  }

  async getFee(params: GetEstimateSmartFeeParams) {
    const { chain, network, target, mode } = params;
    const cacheKey = `getFee-${chain}-${network}-${target}${mode ? '-' + mode.toLowerCase() : ''}`;
    return CacheStorage.getGlobalAndRefresh(
      cacheKey,
      async () => {
        const rpc = this.getRPC(chain, network);
        const mempoolInfo = await rpc.asyncCall<{ mempoolminfee?: number; minrelaytxfee?: number }>(
          'getmempoolinfo',
          []
        );
        let feerate = mempoolInfo?.mempoolminfee;
        if (!(feerate! > 0)) {
          feerate = mempoolInfo?.minrelaytxfee;
        }
        if (!(feerate! > 0)) {
          const networkInfo = await rpc.asyncCall<{ relayfee?: number }>('getnetworkinfo', []);
          feerate = networkInfo?.relayfee;
        }
        if (!(feerate! >= 0)) {
          throw new Error('Unable to determine Blackcoin fee rate from RPC');
        }
        return { feerate, blocks: Number(target) };
      },
      5 * CacheStorage.Times.Minute,
      Event.lastBlockTime(chain, network)
    );
  }

  async getBlockFee(params: { chain: string; network: string; blockId: string }) {
    return getBlackcoinBlockFee(params);
  }

  public isValid(params: { chain: string; network: string; input: any }) {
    const { chain, network, input } = params;

    if (/^[0-9a-fA-F]{64}$/.test(input)) {
      return { isValid: true, type: 'blockOrTx' };
    }
    const addr = typeof input === 'string'
      ? (input.replace(/^blackcoin:/i, '').replace(/\?.*/, '') || input)
      : input;
    if (Validation.validateAddress(chain, network, addr)) {
      return { isValid: true, type: 'addr' };
    }
    if (isFinite(input)) {
      return { isValid: true, type: 'blockOrTx' };
    }
    return { isValid: false, type: 'invalid' };
  }
}
