# DEX Project

A decentralized exchange implemented in Solidity using
a constant-product AMM (x * y = k).

[Launch App](https://dex-project-three.vercel.app) · [Documentation](https://tarasyk9.github.io/DEX-project/)

## Features

- ERC20 token swaps (direct or via EIP-712 signed requests)
- Constant-product AMM
- Permissionless liquidity with LP tokens (fees accrue to LPs)
- Web dApp (React + wagmi + viem)
- Swap fees
- Slippage protection
- Deadline protection
- Upgradeable FeeManager (UUPS)
- Role-based access control
- Foundry tests
- GitHub Actions CI

## Architecture

User
  |
  v
Swap
  |
  +----> Pool
  |
  +----> FeeManager

## AMM

x * y = k

amountOut =
amountIn * reserveOut /
(reserveIn + amountIn)

## Contracts

| Contract | Purpose |
|---|---|
| LiquidityPool | AMM pool and ERC-20 LP token (`DEX-LP`) |
| EIP712Swap | Executes swaps authorized by EIP-712 signatures |
| FeeManager | Calculates swap fees (UUPS upgradeable) |
| AccessManager / VaultMultisig | Role management and multisig treasury |
| FaucetToken | Mintable test token for testnets |
| ISwap | Shared swap structures/interfaces |

## Security

- Slippage protection
- Deadline validation
- AccessControl
- Reentrancy protection
- Fee bounds

## Testing

forge test -vvv

## Build

forge build

## Deployments

### Base Sepolia (chain id 84532)

| Contract | Address |
|---|---|
| LiquidityPool (DEX-LP) | [`0x9D379Db9CD764FA55190d610Be950D1F37ec8a4a`](https://sepolia.basescan.org/address/0x9D379Db9CD764FA55190d610Be950D1F37ec8a4a) |
| EIP712Swap | [`0x3160E185BB2435A7a3766941d2DaA2F804d08928`](https://sepolia.basescan.org/address/0x3160E185BB2435A7a3766941d2DaA2F804d08928) |
| FeeManager (proxy) | [`0x1B08Ff5742e194944D72ce0f270B5CD01327e95B`](https://sepolia.basescan.org/address/0x1B08Ff5742e194944D72ce0f270B5CD01327e95B) |
| tWETH (faucet token) | [`0xe6675a2178401f6Be1fad19A4A7B56f5d02399d6`](https://sepolia.basescan.org/address/0xe6675a2178401f6Be1fad19A4A7B56f5d02399d6) |
| tUSDC (faucet token) | [`0xd9E6a6B17C5cb738D1de71FC9bf5Cb2Eb5Bb5E38`](https://sepolia.basescan.org/address/0xd9E6a6B17C5cb738D1de71FC9bf5Cb2Eb5Bb5E38) |

All contracts are verified on Basescan. Swap fee: 0.3%.

### Ethereum Sepolia (chain id 11155111)

| Contract | Address |
|---|---|
| LiquidityPool (DEX-LP) | [`0x3F9169b0007892bf2d1fF169416D9d28097707Ef`](https://sepolia.etherscan.io/address/0x3F9169b0007892bf2d1fF169416D9d28097707Ef) |
| EIP712Swap | [`0x0b2531e528D944Ca471Fe84C7c26b6eDAb87BE44`](https://sepolia.etherscan.io/address/0x0b2531e528D944Ca471Fe84C7c26b6eDAb87BE44) |
| FeeManager (proxy) | [`0xe2D21c228F06cAd74b58c4ab7a85d499a8851b0a`](https://sepolia.etherscan.io/address/0xe2D21c228F06cAd74b58c4ab7a85d499a8851b0a) |
| tWETH (faucet token) | [`0x74FC1d3F858bdeE50CCDe107db310905ab24c7Be`](https://sepolia.etherscan.io/address/0x74FC1d3F858bdeE50CCDe107db310905ab24c7Be) |
| tUSDC (faucet token) | [`0x3670E0e638A380A6Ad09E12C97EFcCA5B992AB7f`](https://sepolia.etherscan.io/address/0x3670E0e638A380A6Ad09E12C97EFcCA5B992AB7f) |

All contracts are verified on Etherscan.

## dApp

Live on Base Sepolia: **https://dex-project-three.vercel.app**

The `frontend/` folder contains a React app that lets users:

- connect a wallet (any injected wallet, plus WalletConnect if configured)
- swap with slippage, deadline, fee and price-impact preview
- swap by signing an EIP-712 `SwapRequest` instead of calling the pool
- add/remove liquidity and track their LP position
- claim test tokens from the faucet and see recent pool activity

### Run locally (anvil)

```sh
# terminal 1
anvil

# terminal 2 — deploy contracts + test tokens, seed 100 tWETH / 300,000 tUSDC
forge script script/Deploy.s.sol --rpc-url anvil --broadcast \
  --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

# terminal 3
cd frontend
npm install
npm run dev
```

In your wallet, add the network `http://127.0.0.1:8545` (chain id 31337) and import one of
anvil's test accounts.

### Deploy to Base Sepolia

```sh
cp .env.example .env   # set PRIVATE_KEY, BASE_SEPOLIA_RPC_URL and ETHERSCAN_API_KEY
source .env
forge script script/Deploy.s.sol --rpc-url base_sepolia --broadcast --verify
```

Use a testnet-only wallet for `PRIVATE_KEY` (`.env` is git-ignored). Instead of a key in
`.env` you can leave `PRIVATE_KEY` empty and pass `--account <name>` (see `cast wallet import`).
The deployer needs Base Sepolia ETH for gas. The script writes
`frontend/src/deployments/84532.json`; commit it so the app shows the network.

### Deploy to Ethereum Sepolia

```sh
cp .env.example .env   # fill in SEPOLIA_RPC_URL and ETHERSCAN_API_KEY
source .env
forge script script/Deploy.s.sol --rpc-url sepolia --broadcast --verify --skip-simulation --slow \
  --account <your-cast-wallet>   # or --private-key / --ledger
```

`--skip-simulation` lets the node estimate gas: Sepolia prices contract creation
higher than Foundry's local EVM, so locally estimated gas limits run out.

The script writes the addresses to `frontend/src/deployments/<chainId>.json`; commit that file
so the app picks the network up. Set `TOKEN0`/`TOKEN1` to use existing tokens instead of
the faucet tokens.

### Frontend scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Type-check and build to `frontend/dist` |
| `npm run abis` | Regenerate `src/abis.ts` after `forge build` |
