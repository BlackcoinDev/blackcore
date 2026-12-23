import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { singleton } from 'preconditions';
import { IChain } from '../../../types/chain';
import { Common } from '../../common';
import { BtcChain } from '../../chain/btc';
import { Errors } from '../../errors/errordefinitions';

const $ = singleton();
const { Defaults, Utils } = Common;

export class BlkChain extends BtcChain implements IChain {
  constructor() {
    super(BitcoreLibBlk);
  }

  getDustThresholdForScript(script): number {
    return BitcoreLibBlk.Transaction.prototype._getDustThreshold(script);
  }

  getDustThresholdForAddress(address?: string): number {
    if (!address) {
      return BitcoreLibBlk.Transaction.DUST_AMOUNT;
    }
    try {
      const script = BitcoreLibBlk.Script.fromAddress(address);
      return this.getDustThresholdForScript(script);
    } catch {
      return BitcoreLibBlk.Transaction.DUST_AMOUNT;
    }
  }

  getDustThresholdForAddressType(addressType?: string): number {
    let script;
    switch (addressType) {
      case 'P2WPKH':
        script = new BitcoreLibBlk.Script().add(0).add(Buffer.alloc(20));
        break;
      case 'P2WSH':
      case 'P2TR':
        script = new BitcoreLibBlk.Script().add(addressType === 'P2TR' ? 81 : 0).add(Buffer.alloc(32));
        break;
      case 'P2SH':
        script = BitcoreLibBlk.Script.fromHex('a914' + '00'.repeat(20) + '87');
        break;
      case 'P2PKH':
      default:
        script = BitcoreLibBlk.Script.fromHex('76a914' + '00'.repeat(20) + '88ac');
        break;
    }
    return this.getDustThresholdForScript(script);
  }

  getDustThresholdForUtxo(utxo): number {
    if (utxo?.scriptPubKey) {
      try {
        const script = BitcoreLibBlk.Script.fromHex(utxo.scriptPubKey);
        return this.getDustThresholdForScript(script);
      } catch {
        // Fall through to address-based lookup.
      }
    }
    return this.getDustThresholdForAddress(utxo?.address);
  }

  getChangeDustThreshold(txp?): number {
    const threshold = txp?.changeAddress?.address
      ? this.getDustThresholdForAddress(txp.changeAddress.address)
      : this.getDustThresholdForAddressType(txp?.addressType);
    return Math.max(Defaults.MIN_OUTPUT_AMOUNT, threshold);
  }

  checkDust(output) {
    let scriptThreshold: number;
    if (output.script && typeof output.script === 'string') {
      try {
        scriptThreshold = this.getDustThresholdForScript(BitcoreLibBlk.Script.fromHex(output.script));
      } catch {
        scriptThreshold = BitcoreLibBlk.Transaction.DUST_AMOUNT;
      }
    } else if (output.toAddress) {
      scriptThreshold = this.getDustThresholdForAddress(output.toAddress);
    } else {
      scriptThreshold = BitcoreLibBlk.Transaction.DUST_AMOUNT;
    }

    const dustThreshold = scriptThreshold === 0 ? 0 : Math.max(Defaults.MIN_OUTPUT_AMOUNT, scriptThreshold);
    if (output.amount < dustThreshold) {
      return Errors.DUST_AMOUNT;
    }
  }

  getEstimatedFee(txp, opts) {
    $.checkState(Utils.isNumber(txp.feePerKb), 'Failed state: txp.feePerKb is not a number at <getEstimatedFee()>');
    let fee;

    if (txp.inputs.length && !txp.changeAddress && txp.outputs.length) {
      const totalInputs = txp.inputs.reduce((sum, x) => sum + Number(x.satoshis), 0);
      const totalOutputs = txp.outputs.reduce((sum, x) => sum + Number(x.amount), 0);
      if (totalInputs && totalOutputs) {
        fee = totalInputs - totalOutputs;
      }
    }

    if (!fee) {
      fee = (txp.feePerKb * this.getEstimatedSize(txp, opts)) / 1000;
      fee = Math.max(fee, this.getChangeDustThreshold(txp));
    }
    return parseInt(fee.toFixed(0));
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
