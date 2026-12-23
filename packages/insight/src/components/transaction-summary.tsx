import {FC, memo} from 'react';
import {Transaction} from '../utilities/models';
import {SharedTile} from './shared';

interface TransactionSummaryProps {
  transaction: Transaction;
}
const TransactionSummary: FC<TransactionSummaryProps> = ({transaction}) => {
  const {size, fee, coinbase, coinstake} = transaction;
  const isStake = !coinbase && (Boolean(coinstake) || fee < 0);
  return (
    <>
      <SharedTile title='Size' description={`${size} bytes`} />
      {!coinbase && !isStake && fee >= 0 && size ? (
        <SharedTile title='Fee Rate' description={`${(fee / size).toFixed(2)} sats/byte`} />
      ) : null}
      {coinbase ? (
        <SharedTile title='Fee' description='Coinbase (Newly Generated)' />
      ) : (
        <SharedTile
          title={isStake ? 'PoS Reward' : 'Fee'}
          description={`${isStake ? Math.abs(fee) : fee} sats`}
        />
      )}
    </>
  );
};

export default memo(TransactionSummary);
