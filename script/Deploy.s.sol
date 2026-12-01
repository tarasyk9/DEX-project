// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "forge-std/Script.sol";
import "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import "../src/FeeManager.sol";
import "../src/EIP712Swap.sol";
import "../src/LiquidityPool.sol";
import "../src/mocks/FaucetToken.sol";

/// @notice Deploys the DEX and writes addresses to frontend/src/deployments/<chainId>.json
/// @dev Env vars (all optional):
///   FEE_BPS        swap fee in basis points (default 30 = 0.3%)
///   TOKEN0/TOKEN1  existing ERC-20 addresses; if unset, faucet test tokens are deployed
///   PRIVATE_KEY    deployer key; if unset, the --account/--unlocked/--ledger sender is used
///   SEED_LIQUIDITY "true" to seed the pool with faucet tokens (default true when test tokens are deployed)
contract Deploy is Script {
    function run() external {
        uint256 feeBps = vm.envOr("FEE_BPS", uint256(30));
        address token0 = vm.envOr("TOKEN0", address(0));
        address token1 = vm.envOr("TOKEN1", address(0));
        bool deployTestTokens = token0 == address(0) || token1 == address(0);
        bool seed = vm.envOr("SEED_LIQUIDITY", deployTestTokens);

        uint256 startBlock = block.number;

        uint256 privateKey = vm.envOr("PRIVATE_KEY", uint256(0));
        address deployer;
        if (privateKey != 0) {
            deployer = vm.addr(privateKey);
            vm.startBroadcast(privateKey);
        } else {
            deployer = msg.sender;
            vm.startBroadcast();
        }
        console.log("Deployer:   ", deployer);

        if (deployTestTokens) {
            token0 = address(new FaucetToken("Test Wrapped Ether", "tWETH", 18, 10e18));
            token1 = address(new FaucetToken("Test USD Coin", "tUSDC", 6, 30_000e6));
        }

        FeeManager feeManagerImpl = new FeeManager();
        ERC1967Proxy feeManagerProxy =
            new ERC1967Proxy(address(feeManagerImpl), abi.encodeCall(FeeManager.initialize, (feeBps)));

        EIP712Swap eip712Swap = new EIP712Swap();

        LiquidityPool pool = new LiquidityPool(
            token0,
            IERC20Metadata(token0).decimals(),
            token1,
            IERC20Metadata(token1).decimals(),
            address(feeManagerProxy),
            address(eip712Swap)
        );

        if (seed) {
            // Initial price: 1 tWETH = 3000 tUSDC
            uint256 amount0 = 100e18;
            uint256 amount1 = 300_000e6;
            FaucetToken(token0).mint(deployer, amount0);
            FaucetToken(token1).mint(deployer, amount1);
            IERC20(token0).approve(address(pool), amount0);
            IERC20(token1).approve(address(pool), amount1);
            pool.addLiquidity(amount0, amount1, 0, 0, block.timestamp + 600);
        }

        vm.stopBroadcast();

        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeUint(key, "startBlock", startBlock);
        vm.serializeAddress(key, "token0", token0);
        vm.serializeAddress(key, "token1", token1);
        vm.serializeAddress(key, "feeManager", address(feeManagerProxy));
        vm.serializeAddress(key, "feeManagerImplementation", address(feeManagerImpl));
        vm.serializeAddress(key, "eip712Swap", address(eip712Swap));
        vm.serializeBool(key, "faucet", deployTestTokens);
        string memory json = vm.serializeAddress(key, "pool", address(pool));

        string memory path = string.concat("frontend/src/deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);

        console.log("Pool:       ", address(pool));
        console.log("EIP712Swap: ", address(eip712Swap));
        console.log("FeeManager: ", address(feeManagerProxy));
        console.log("Token0:     ", token0);
        console.log("Token1:     ", token1);
        console.log("Written to: ", path);
    }
}
