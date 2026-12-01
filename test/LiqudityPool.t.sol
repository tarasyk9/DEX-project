// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "forge-std/Test.sol";
import "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import "../src/LiquidityPool.sol";
import "../src/FeeManager.sol";
import "../src/EIP712Swap.sol";
import "../src/Roles.sol";
import "./MockERC20.sol";

contract LiquidityPoolTest is Test {
    LiquidityPool public pool;
    FeeManager public feeManager;
    EIP712Swap public eip712Swap;
    MockERC20 public token0;
    MockERC20 public token1;

    address public admin;
    address public user;
    address public lp2;

    function setUp() public {
        admin = address(this);
        user = makeAddr("user");
        lp2 = makeAddr("lp2");

        FeeManager feeManagerImpl = new FeeManager();
        bytes memory initData = abi.encodeWithSignature("initialize(uint256)", 250);
        ERC1967Proxy feeManagerProxy = new ERC1967Proxy(address(feeManagerImpl), initData);
        feeManager = FeeManager(address(feeManagerProxy));

        eip712Swap = new EIP712Swap();

        token0 = new MockERC20("Token0", "TK0", 18, 1000000e18);
        token1 = new MockERC20("Token1", "TK1", 6, 1000000e6);

        pool = new LiquidityPool(address(token0), 18, address(token1), 6, address(feeManager), address(eip712Swap));

        address[2] memory accounts = [user, lp2];
        for (uint256 i = 0; i < accounts.length; i++) {
            token0.mint(accounts[i], 10000e18);
            token1.mint(accounts[i], 10000e6);
            vm.startPrank(accounts[i]);
            token0.approve(address(pool), type(uint256).max);
            token1.approve(address(pool), type(uint256).max);
            vm.stopPrank();
        }

        token0.approve(address(pool), type(uint256).max);
        token1.approve(address(pool), type(uint256).max);
    }

    function _seed() internal returns (uint256 liquidity) {
        (,, liquidity) = pool.addLiquidity(10000e18, 20000e6, 0, 0, block.timestamp);
    }

    // ------------------------------------------------------------------
    // Roles
    // ------------------------------------------------------------------

    function test_RoleBasedAccess() public view {
        assertTrue(pool.hasRole(Roles.ADMIN_ROLE, admin));
        assertTrue(pool.hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, address(eip712Swap)));
        assertFalse(pool.hasRole(Roles.ADMIN_ROLE, user));
        assertFalse(pool.hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, user));
    }

    function test_GrantAndRevokeSwapRole() public {
        address newSwapper = makeAddr("newSwapper");
        assertFalse(pool.hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, newSwapper));
        pool.grantSwapRole(newSwapper);
        assertTrue(pool.hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, newSwapper));
        pool.revokeSwapRole(newSwapper);
        assertFalse(pool.hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, newSwapper));
    }

    function test_Constructor_RevertWhen_SameTokens() public {
        vm.expectRevert(
            abi.encodeWithSelector(LiquidityPool.InvalidTokenPair.selector, address(token0), address(token0))
        );
        new LiquidityPool(address(token0), 18, address(token0), 18, address(feeManager), address(eip712Swap));
    }

    // ------------------------------------------------------------------
    // Liquidity
    // ------------------------------------------------------------------

    function test_AddLiquidity_First() public {
        uint256 liquidity = _seed();

        uint256 expected = Math.sqrt(10000e18 * 20000e6) - pool.MINIMUM_LIQUIDITY();
        assertEq(liquidity, expected);
        assertEq(pool.balanceOf(admin), expected);
        assertEq(pool.balanceOf(pool.DEAD_ADDRESS()), pool.MINIMUM_LIQUIDITY());
        assertEq(pool.reserveToken0(), 10000e18);
        assertEq(pool.reserveToken1(), 20000e6);
    }

    function test_AddLiquidity_AnyoneCanProvide() public {
        _seed();

        vm.prank(user);
        (uint256 a0, uint256 a1, uint256 liquidity) = pool.addLiquidity(1000e18, 5000e6, 0, 0, block.timestamp);

        // Ratio is 1:2, so only 2000e6 of token1 should be taken
        assertEq(a0, 1000e18);
        assertEq(a1, 2000e6);
        assertEq(pool.balanceOf(user), liquidity);
        assertEq(token1.balanceOf(user), 10000e6 - 2000e6);
    }

    function test_AddLiquidity_UsesToken0WhenToken1IsLimiting() public {
        _seed();

        vm.prank(user);
        (uint256 a0, uint256 a1,) = pool.addLiquidity(5000e18, 1000e6, 0, 0, block.timestamp);

        assertEq(a0, 500e18);
        assertEq(a1, 1000e6);
    }

    function test_AddLiquidity_RevertWhen_SlippageExceeded() public {
        _seed();

        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(LiquidityPool.InsufficientToken1Amount.selector, 4000e6, 2000e6));
        pool.addLiquidity(1000e18, 5000e6, 0, 4000e6, block.timestamp);
    }

    function test_AddLiquidity_RevertWhen_Expired() public {
        vm.warp(1000);
        vm.expectRevert(LiquidityPool.Expired.selector);
        pool.addLiquidity(1e18, 1e6, 0, 0, 999);
    }

    function test_AddLiquidity_RevertWhen_ZeroAmount() public {
        vm.expectRevert(LiquidityPool.ZeroAmount.selector);
        pool.addLiquidity(0, 1e6, 0, 0, block.timestamp);
    }

    function test_AddLiquidity_RevertWhen_TooSmallFirstDeposit() public {
        vm.expectRevert(LiquidityPool.InsufficientLiquidityMinted.selector);
        pool.addLiquidity(1000, 1000, 0, 0, block.timestamp);
    }

    function test_RemoveLiquidity_Full() public {
        _seed();

        vm.startPrank(user);
        (,, uint256 liquidity) = pool.addLiquidity(1000e18, 2000e6, 0, 0, block.timestamp);
        (uint256 a0, uint256 a1) = pool.removeLiquidity(liquidity, 0, 0, block.timestamp);
        vm.stopPrank();

        assertEq(pool.balanceOf(user), 0);
        // Rounding may leave at most 1 wei behind
        assertApproxEqAbs(a0, 1000e18, 1);
        assertApproxEqAbs(a1, 2000e6, 1);
    }

    function test_RemoveLiquidity_EarnsSwapFees() public {
        _seed();

        vm.prank(lp2);
        (,, uint256 liquidity) = pool.addLiquidity(5000e18, 10000e6, 0, 0, block.timestamp);

        // Trade back and forth so fees accrue in the pool
        vm.startPrank(user);
        for (uint256 i = 0; i < 5; i++) {
            uint256 out = pool.swapExactTokensForTokens(address(token0), address(token1), 500e18, 0, block.timestamp);
            pool.swapExactTokensForTokens(address(token1), address(token0), out, 0, block.timestamp);
        }
        vm.stopPrank();

        vm.prank(lp2);
        (uint256 a0, uint256 a1) = pool.removeLiquidity(liquidity, 0, 0, block.timestamp);

        // Value of the withdrawal (in token1 terms at the deposit price) must exceed the deposit
        uint256 valueOut = a1 + (a0 * 2e6) / 1e18;
        assertGt(valueOut, 10000e6 + 10000e6);
    }

    function test_RemoveLiquidity_RevertWhen_SlippageExceeded() public {
        uint256 liquidity = _seed();
        vm.expectRevert();
        pool.removeLiquidity(liquidity, 10000e18, 0, block.timestamp);
    }

    function test_RemoveLiquidity_RevertWhen_NotEnoughLP() public {
        uint256 liquidity = _seed();
        vm.prank(user);
        vm.expectRevert();
        pool.removeLiquidity(liquidity, 0, 0, block.timestamp);
    }

    function test_LPToken_IsTransferable() public {
        uint256 liquidity = _seed();
        pool.transfer(user, liquidity);

        vm.prank(user);
        (uint256 a0,) = pool.removeLiquidity(liquidity, 0, 0, block.timestamp);
        assertGt(a0, 0);
    }

    // ------------------------------------------------------------------
    // Swaps
    // ------------------------------------------------------------------

    function test_SwapExactTokensForTokens() public {
        _seed();

        (uint256 quoted,) = pool.getAmountOut(address(token0), address(token1), 100e18);

        vm.prank(user);
        uint256 out = pool.swapExactTokensForTokens(address(token0), address(token1), 100e18, quoted, block.timestamp);

        assertEq(out, quoted);
        assertEq(token0.balanceOf(user), 10000e18 - 100e18);
        assertEq(token1.balanceOf(user), 10000e6 + out);
        assertEq(pool.reserveToken0(), 10000e18 + 100e18);
        assertEq(pool.reserveToken1(), 20000e6 - out);
    }

    function test_GetAmountOut_AppliesFee() public {
        _seed();
        (uint256 amountOut, uint256 fee) = pool.getAmountOut(address(token0), address(token1), 100e18);
        uint256 amountIn = 100e18;
        uint256 gross = (amountIn * pool.reserveToken1()) / (pool.reserveToken0() + amountIn);
        assertEq(fee, (gross * 250) / 10000);
        assertEq(amountOut, gross - fee);
    }

    function test_Swap_RevertWhen_SlippageExceeded() public {
        _seed();
        (uint256 quoted,) = pool.getAmountOut(address(token0), address(token1), 100e18);

        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(LiquidityPool.InsufficientOutputAmount.selector, quoted + 1, quoted));
        pool.swapExactTokensForTokens(address(token0), address(token1), 100e18, quoted + 1, block.timestamp);
    }

    function test_Swap_RevertWhen_Expired() public {
        _seed();
        vm.warp(1000);
        vm.prank(user);
        vm.expectRevert(LiquidityPool.Expired.selector);
        pool.swapExactTokensForTokens(address(token0), address(token1), 1e18, 0, 999);
    }

    function test_Swap_RevertWhen_InsufficientLiquidity() public {
        vm.prank(user);
        vm.expectRevert(LiquidityPool.InsufficientLiquidity.selector);
        pool.swapExactTokensForTokens(address(token0), address(token1), 100e18, 0, block.timestamp);
    }

    function test_Swap_RevertWhen_InvalidTokenPair() public {
        _seed();
        MockERC20 invalidToken = new MockERC20("Invalid", "INV", 18, 1000e18);
        vm.expectRevert(
            abi.encodeWithSelector(LiquidityPool.InvalidTokenPair.selector, address(invalidToken), address(token1))
        );
        pool.swapExactTokensForTokens(address(invalidToken), address(token1), 100e18, 0, block.timestamp);
    }

    function test_Swap_RevertWhen_ZeroAmount() public {
        _seed();
        vm.expectRevert(LiquidityPool.ZeroAmount.selector);
        pool.swapExactTokensForTokens(address(token0), address(token1), 0, 0, block.timestamp);
    }

    function test_DelegatedSwap_ByAdmin() public {
        _seed();
        uint256 before = token0.balanceOf(user);
        pool.swap(user, address(token0), address(token1), 100e18, 0);
        assertEq(token0.balanceOf(user), before - 100e18);
        assertGt(token1.balanceOf(user), 10000e6);
    }

    function test_DelegatedSwap_ByEIP712Executor() public {
        _seed();
        uint256 before = token0.balanceOf(user);
        vm.prank(address(eip712Swap));
        pool.swap(user, address(token0), address(token1), 100e18, 0);
        assertEq(token0.balanceOf(user), before - 100e18);
    }

    function test_DelegatedSwap_RevertWhen_Unauthorized() public {
        _seed();
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(LiquidityPool.UnauthorizedSwapCaller.selector, user));
        pool.swap(lp2, address(token0), address(token1), 100e18, 0);
    }

    function test_GetPrice() public {
        _seed();
        assertEq(pool.getPrice(address(token0), address(token1)), 2e6);
    }

    function testFuzz_SwapKeepsInvariant(uint256 amountIn) public {
        _seed();
        amountIn = bound(amountIn, 1e12, 5000e18);

        uint256 kBefore = pool.reserveToken0() * pool.reserveToken1();
        vm.prank(user);
        pool.swapExactTokensForTokens(address(token0), address(token1), amountIn, 0, block.timestamp);
        uint256 kAfter = pool.reserveToken0() * pool.reserveToken1();

        assertGe(kAfter, kBefore);
        assertEq(token0.balanceOf(address(pool)), pool.reserveToken0());
        assertEq(token1.balanceOf(address(pool)), pool.reserveToken1());
    }
}
