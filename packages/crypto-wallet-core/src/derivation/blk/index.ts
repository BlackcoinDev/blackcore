import BitcoreLibBlk from '@bitpay-labs/bitcore-lib-blk';
import { AbstractBitcoreLibDeriver } from '../btc';

export class BlkDeriver extends AbstractBitcoreLibDeriver {
  bitcoreLib = BitcoreLibBlk;
}
