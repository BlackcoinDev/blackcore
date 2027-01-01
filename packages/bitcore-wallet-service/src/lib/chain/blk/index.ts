import { BitcoreLibBlk } from '@bitpay-labs/crypto-wallet-core';
import { singleton } from 'preconditions';
import { IChain } from '../../../types/chain';
import { BtcChain } from '../../chain/btc';
import { Common } from '../../common';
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

  getEstimatedSizeForSingleInput(txp, opts = { conservativeEstimation: false }) {
    const est = super.getEstimatedSizeForSingleInput(txp, opts);
    if (txp.addressType === 'P2SH') {
      // BtcChain uses a flat 46B overhead for P2SH multisig, which undercounts
      // OP_PUSHDATA1 (+1B for redeemScript > 75B), OP_PUSHDATA2 (+2B for
      // redeemScript > 255B, i.e. n >= 8), and 3B scriptSig varint (+2B when
      // scriptSig > 252B), causing exact 100 sat/B fees to fall below
      // Blackcoin's consensus min fee (bad-txns-fee-not-enough).
      const m = txp.requiredSignatures || 1;
      const n = txp.walletN || 1;
      const redeemScriptLen = 3 + n * 34;
      const redeemPushLen = redeemScriptLen > 255 ? 3 : redeemScriptLen > 75 ? 2 : 1;
      const scriptSigLen = 1 + m * 73 + redeemPushLen + redeemScriptLen;
      const varintLen = scriptSigLen > 252 ? 3 : 1;
      const exactInputSize = 32 + 4 + varintLen + scriptSigLen + 4;
      return Math.max(
        est,
        exactInputSize + this.getInputSizeSafetyMargin({ conservativeEstimation: opts.conservativeEstimation })
      );
    }
    return est;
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
    // Blackcoin also disables BIP125 RBF, so never opt inputs into replacement.
    const originalVersion = txp.version;
    const originalEnableRBF = txp.enableRBF;
    if (!(txp.version >= 4)) {
      txp.version = 4;
    }
    txp.enableRBF = false;
    try {
      return super.getBitcoreTx(txp, opts);
    } finally {
      txp.version = originalVersion;
      txp.enableRBF = originalEnableRBF;
    }
  }
}
