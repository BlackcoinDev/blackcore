import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { IChain } from '../../../types/chain';
import { BtcChain } from '../../chain/btc';

export class BlkChain extends BtcChain implements IChain {
  constructor() {
    super(BitcoreLibBlk);
  }

  getBitcoreTx(txp, opts = { signed: true }) {
    // Blackcoin always creates/signs new transactions as v2 (no nTime);
    // BtcChain.getBitcoreTx() uses version 1 when txp.version <= 3.
    const originalVersion = txp.version;
    if (!(txp.version >= 4)) {
      txp.version = 4;
    }
    try {
      return super.getBitcoreTx(txp, opts);
    } finally {
      txp.version = originalVersion;
    }
  }
}
