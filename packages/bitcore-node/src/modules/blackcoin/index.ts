import { ChainStateProvider } from '../../providers/chain-state';
import { BLKStateProvider } from '../../providers/chain-state/blk/blk';
import { Libs } from '../../providers/libs';
import { P2P } from '../../services/p2p';
import { Verification } from '../../services/verification';
import { RegisterModule } from '../../types/Module';
import { BlackcoinVerificationPeer } from './VerificationPeer';
import { BlackcoinP2PWorker } from './p2p';

const registerModule: RegisterModule = ({ chain, network }) => {
  Libs.register(chain, '@bitpay-labs/bitcore-lib-blk', '@bitpay-labs/bitcore-p2p');
  P2P.register(chain, network, BlackcoinP2PWorker);
  ChainStateProvider.registerService(chain, network, new BLKStateProvider());
  Verification.register(chain, network, BlackcoinVerificationPeer);
};

export default registerModule;
