import {FC} from 'react';
import {useBlocks} from 'src/contexts';

export const FeeMetadataSpan: FC<{ range: string }> = ({ range }) => {
  const { blocks } = useBlocks();
  if (!blocks)
    return null;

  const numBlocks = Number(range.slice(0, range.indexOf(' ')));
  const fees = blocks
    .slice(0, numBlocks)
    .map(block => block.feeData.median);

  let total = 0;
  for (const fee of fees) {
    total += fee;
  }
  const average = total / numBlocks;

  return (
    <span>
      <span style={{marginRight: '8px'}}>
        {average.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} sats/byte
      </span>
      <span style={{color: '#555'}}>Last {numBlocks} Blocks</span>
    </span>
  );
}

export const PriceMetadataSpan: FC<{ prices: number[], lastPrice: number, range: string }> = ({ prices, lastPrice, range }) => {
  if (!lastPrice || !Array.isArray(prices) || prices.length < 2) {
    return null;
  }
  const hours = Number(range.slice(0, range.indexOf(' ')));
  const startPrice = prices[Math.max(0, prices.length - hours)];
  if (!startPrice) {
    return null;
  }
  const change = lastPrice - startPrice;
  const percentChange = (change / startPrice) * 100;
  const decimals = lastPrice > 0 && lastPrice < 1 ? 5 : 2;
  const sign = change < 0 ? '-' : '';

  let color = 'gray';
  if (change > 0) {
    color = 'green';
  } else if (change < 0) {
    color = 'red';
  }

  return (
    <span>
      <span style={{color, marginRight: '8px'}}>
      {sign}${Math.abs(change).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: decimals })}{' '}
      ({percentChange.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%)
      </span>
      <span style={{color: '#555'}}>Last {hours} Hours</span>
    </span>
  );
}
