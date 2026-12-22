import BitcoreBlk from '@bitpay-labs/bitcore-lib-blk';
import type { IValidation } from '../../types/validation';

export class BlkValidation implements IValidation {
  validateAddress(network: string, address: string): boolean {
    const Address = BitcoreBlk.Address;
    return Address.isValid(address, network);
  }

  validateUri(addressUri: string): boolean {
    const URI = BitcoreBlk.URI;
    return URI.isValid(addressUri);
  }
}
