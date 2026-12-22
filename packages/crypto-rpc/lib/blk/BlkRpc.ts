import BitcoinRPC from 'bitcoind-rpc';
import { BtcRpc, type BtcRpcConfig } from '../btc/BtcRpc';

export class BlkRpc extends BtcRpc {
  constructor(config: BtcRpcConfig) {
    super(config);
    const {
      protocol,
      host,
      port,
      user,
      pass
    } = config;
    this.rpc = new BitcoinRPC({ host, port, user, pass, protocol });
  }

  /**
   * Blackcoin Core removes estimatesmartfee (src/rpc/fees.cpp has no RPCs).
   * Query mempoolminfee (fallback minrelaytxfee, then getnetworkinfo.relayfee)
   * and convert BLK/kvB to sat/byte.
   */
  async estimateFee(_params?: { nBlocks?: number; mode?: string }) {
    const mempoolInfo = await this.asyncCall('getmempoolinfo', []);
    let feeRate = mempoolInfo?.mempoolminfee;
    if (!(feeRate > 0)) {
      feeRate = mempoolInfo?.minrelaytxfee;
    }
    if (!(feeRate > 0)) {
      const networkInfo = await this.asyncCall('getnetworkinfo', []);
      feeRate = networkInfo?.relayfee;
    }
    if (!(feeRate >= 0)) {
      throw new Error('Unable to determine Blackcoin fee rate from RPC');
    }
    const satoshisPerKb = Math.round(feeRate * 1e8);
    return satoshisPerKb / 1e3;
  }

  /**
   * Extends BtcRpc.getTransaction to avoid crashing on coinbase inputs and to
   * detect PoS coinstake transactions (setting coinstake=true, reward, fee=0
   * instead of reporting a negative fee).
   */
  async getTransaction({ txid, detail = false, verbosity }: { txid: string; detail?: boolean; verbosity?: number }) {
    const tx = await this.getRawTransaction({ txid, verbosity });

    if (tx && detail) {
      const isCoinbase = Array.isArray(tx.vin) && tx.vin.length > 0 && Boolean(tx.vin[0].coinbase);
      const isCoinstake =
        Array.isArray(tx.vin) &&
        tx.vin.length > 0 &&
        !isCoinbase &&
        Array.isArray(tx.vout) &&
        tx.vout.length >= 2 &&
        Number(tx.vout[0].value) === 0 &&
        (!tx.vout[0].scriptPubKey?.hex || tx.vout[0].scriptPubKey.hex === '');

      if (isCoinbase) {
        tx.coinstake = false;
        tx.unconfirmedInputs = false;
        tx.fee = 0;
        return tx;
      }

      for (const input of tx.vin) {
        const prevTx = await this.getTransaction({ txid: input.txid });
        const utxo = prevTx.vout[input.vout];
        const { value } = utxo;
        const address = utxo.scriptPubKey.address ||
          // Legacy
          (utxo.scriptPubKey.addresses && utxo.scriptPubKey.addresses.length && utxo.scriptPubKey.addresses[0]);
        Object.assign(input, {
          value,
          address,
          confirmations: prevTx.confirmations
        });
      }
      tx.unconfirmedInputs = tx.vin.some(input => !input.confirmations || input.confirmations < 1);
      const totalInputValue = tx.vin.reduce(
        (total, input) => total + Math.round(input.value * 1e8),
        0
      );
      const totalOutputValue = tx.vout.reduce(
        (total, output) => total + Math.round(output.value * 1e8),
        0
      );

      if (isCoinstake) {
        tx.coinstake = true;
        tx.reward = totalOutputValue - totalInputValue;
        tx.fee = 0;
      } else {
        tx.coinstake = false;
        tx.fee = totalInputValue - totalOutputValue;
      }
    }

    return tx;
  }
}
