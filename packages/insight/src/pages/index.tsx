import {SHOW_TESTNET_TILES, SUPPORTED_CURRENCIES} from '../utilities/constants';
import CurrencyTile from '../components/currency-tile';
import Masonry from 'react-masonry-css';
import {motion} from 'framer-motion';
import {routerFadeIn} from '../utilities/animations';
import React, {useEffect} from 'react';
import {useAppDispatch} from '../utilities/hooks';

import {changeCurrency, changeNetwork} from '../store/app.actions';

const Home: React.FC = () => {
  const breakpointColumnsObj = {
    default: 3,
    1200: 2,
    768: 1,
  };
  const dispatch = useAppDispatch();

  useEffect(() => {
    dispatch(changeCurrency(''));
    dispatch(changeNetwork(''));
  }, []);

  const tiles: Array<{currency: string; network: 'mainnet' | 'testnet'}> = [];
  SUPPORTED_CURRENCIES.forEach(currency => {
    tiles.push({currency, network: 'mainnet'});
    if (currency === 'BLK' && SHOW_TESTNET_TILES) {
      tiles.push({currency, network: 'testnet'});
    }
  });

  return (
    <motion.div variants={routerFadeIn} animate='animate' initial='initial'>
      <Masonry
        breakpointCols={breakpointColumnsObj}
        className='currency-masonry-grid'
        columnClassName='currency-masonry-grid_column'>
        {tiles.map(({currency, network}) => {
          return <CurrencyTile currency={currency} network={network} key={`${currency}-${network}`} />;
        })}
      </Masonry>
    </motion.div>
  );
};

export default Home;
