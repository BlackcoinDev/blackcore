import assert from 'assert';
import BitcoreLibBlk from '@bitpay-labs/bitcore-lib-blk';
import { BTCTxProvider, EveryUtxoType } from '../btc';

const DEFAULT_MIN_RELAY_FEE_RATE = 100; // sat/byte (blackcoin-more DEFAULT_MIN_RELAY_TX_FEE = 100000 sat/kvB)

export class BLKTxProvider extends BTCTxProvider {
  lib = BitcoreLibBlk;

  private buildTx(
    utxos: EveryUtxoType[],
    recipients: Array<{ address: string; amount: number | string }>,
    change?: string,
    fee?: number,
    feeRate?: number,
    lockUntilDate?: number,
    lockUntilBlock?: number
  ) {
    const blkUtxos = utxos.map(utxo => this.standardizeUtxo(utxo));
    const tx = new this.lib.Transaction().setVersion(2).from(blkUtxos);
    if (fee != null) {
      tx.fee(fee);
    } else if (feeRate != null) {
      tx.feePerByte(feeRate);
    }
    if (change) {
      tx.change(change);
    }
    for (const recipient of recipients) {
      tx.to(recipient.address, Number(recipient.amount));
    }
    // Blackcoin disables BIP125 replace-by-fee (blackcoin-more);
    // replaceByFee is accepted for API compatibility but never signaled.
    if (lockUntilBlock > 0) {
      tx.lockUntilBlockHeight(lockUntilBlock);
    } else if (lockUntilDate > 0) {
      tx.lockUntilDate(lockUntilDate);
    }
    return tx;
  }

  private selectCoinsForFeeRate(
    recipients: Array<{ address: string; amount: number | string }>,
    utxos: EveryUtxoType[],
    feeRate: number,
    change?: string
  ): EveryUtxoType[] {
    let ordered = utxos;
    if (ordered.length > 0 && ordered.every(utxo => utxo.mintHeight != undefined)) {
      ordered = [...ordered].sort((a, b) => a.mintHeight - b.mintHeight);
    }

    const recipientSum = recipients.reduce((sum, cur) => sum + Number(cur.amount), 0);
    let utxoSum = 0;
    const selected: EveryUtxoType[] = [];

    for (const utxo of ordered) {
      selected.push(utxo);
      utxoSum += Number(
        utxo.satoshis ?? utxo.value ?? this.lib.Unit.fromBTC(utxo.amount ?? 0).toSatoshis()
      );
      if (utxoSum < recipientSum) {
        continue;
      }
      const candidate = this.buildTx(selected, recipients, change, undefined, feeRate);
      const estSize = candidate._estimateSize();
      const neededFee = Math.ceil(estSize * feeRate);
      if (utxoSum >= recipientSum + neededFee) {
        return selected;
      }
    }

    assert(false, 'insufficient funds');
  }

  /**
   * Builds an unsigned v2 Blackcoin transaction and budgets feeRate during coin selection.
   * Multisig/P2WSH creation remains caller-managed (same as BTCTxProvider).
   */
  create(params: {
    recipients: Array<{ address: string; amount: number | string }>;
    utxos?: EveryUtxoType[];
    change?: string;
    feeRate?: number | string;
    fee?: number | string;
    isSweep?: boolean;
    replaceByFee?: boolean;
    lockUntilDate?: number;
    lockUntilBlock?: number;
  }): string {
    const {
      recipients,
      utxos = [],
      change,
      feeRate,
      fee,
      isSweep,
      lockUntilDate,
      lockUntilBlock
    } = params;

    // Blackcoin disables RBF; params.replaceByFee is intentionally ignored.
    const explicitFee = fee != null ? Number(fee) : undefined;
    const effectiveFeeRate =
      explicitFee == null
        ? feeRate != null
          ? Number(feeRate)
          : DEFAULT_MIN_RELAY_FEE_RATE
        : undefined;

    const filteredUtxos = isSweep
      ? utxos
      : explicitFee != null
        ? this.selectCoins(recipients, utxos, explicitFee)
        : this.selectCoinsForFeeRate(recipients, utxos, effectiveFeeRate, change);

    const tx = this.buildTx(
      filteredUtxos,
      recipients,
      change,
      explicitFee,
      effectiveFeeRate,
      lockUntilDate,
      lockUntilBlock
    );

    return tx.uncheckedSerialize();
  }
}
