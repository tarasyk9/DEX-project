// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/math/Math.sol";
import "./ISwap.sol";
import "./FeeManager.sol";
import "./EIP712Swap.sol";
import "./Roles.sol";

/// @title Liquidity Pool
/// @notice Two-token constant-product AMM pool. Anyone can provide liquidity and receives
/// LP tokens (this contract is itself the ERC-20 LP token) representing a share of the reserves.
/// @dev Swap fees stay in the pool and therefore accrue to liquidity providers.
contract LiquidityPool is ISwap, ERC20, AccessControl, ReentrancyGuard {
    using Roles for bytes32;
    using SafeERC20 for IERC20;

    /// @notice LP tokens permanently locked on first deposit to prevent share-price manipulation
    uint256 public constant MINIMUM_LIQUIDITY = 1000;

    /// @notice Address that receives the permanently locked minimum liquidity
    address public constant DEAD_ADDRESS = 0x000000000000000000000000000000000000dEaD;

    /// @notice Address of the first token in the pool
    address public token0;

    /// @notice Number of decimals used by token0
    uint256 public token0Decimals;

    /// @notice Address of the second token in the pool
    address public token1;

    /// @notice Number of decimals used by token1
    uint256 public token1Decimals;

    /// @notice Current tracked reserve of token0
    uint256 public reserveToken0;

    /// @notice Current tracked reserve of token1
    uint256 public reserveToken1;

    /// @notice Fee manager used to calculate swap fees
    FeeManager public feeManager;

    /// @notice EIP-712 swap executor associated with this pool
    EIP712Swap public eip712Swap;

    /// @notice Restricts delegated swap execution to administrators or authorized EIP-712 executors
    modifier onlyAdminOrEIP712Swap() {
        require(
            hasRole(Roles.ADMIN_ROLE, msg.sender) || hasRole(Roles.ALLOWED_EIP712_SWAP_ROLE, msg.sender),
            UnauthorizedSwapCaller(msg.sender)
        );
        _;
    }

    /// @notice Reverts if the deadline has passed
    modifier ensure(uint256 _deadline) {
        if (_deadline < block.timestamp) revert Expired();
        _;
    }

    /// @notice Emitted when liquidity is added to the pool
    /// @param provider Address that supplied the liquidity
    /// @param amount0 Amount of token0 deposited
    /// @param amount1 Amount of token1 deposited
    /// @param liquidity Amount of LP tokens minted
    event LiquidityAdded(address indexed provider, uint256 amount0, uint256 amount1, uint256 liquidity);

    /// @notice Emitted when liquidity is removed from the pool
    /// @param provider Address that burned LP tokens
    /// @param amount0 Amount of token0 withdrawn
    /// @param amount1 Amount of token1 withdrawn
    /// @param liquidity Amount of LP tokens burned
    event LiquidityRemoved(address indexed provider, uint256 amount0, uint256 amount1, uint256 liquidity);

    /// @notice Emitted after a successful token swap
    /// @param _sender Address that supplied input tokens and received output tokens
    /// @param _tokenIn Address of the input token
    /// @param _tokenOut Address of the output token
    /// @param _amountIn Amount of input tokens supplied
    /// @param _amountOut Amount of output tokens received
    event Swap(
        address indexed _sender,
        address indexed _tokenIn,
        address indexed _tokenOut,
        uint256 _amountIn,
        uint256 _amountOut
    );

    /// @notice Thrown when pool does not have enough tokens
    error InsufficientReserves();

    /// @notice Thrown when an unauthorized address attempts to execute a delegated swap
    /// @param caller Address that attempted to execute the swap
    error UnauthorizedSwapCaller(address caller);

    /// @notice Thrown when an invalid input/output token pair is supplied
    /// @param _tokenIn Requested input token
    /// @param _tokenOut Requested output token
    error InvalidTokenPair(address _tokenIn, address _tokenOut);

    /// @notice Thrown when the pool does not contain sufficient liquidity for a swap
    error InsufficientLiquidity();

    /// @notice Thrown when calculated output is below the user's minimum acceptable amount
    /// @param expected Minimum output amount requested by the user
    /// @param actual Actual output amount calculated by the pool
    error InsufficientOutputAmount(uint256 expected, uint256 actual);

    /// @notice Thrown when the pool does not have sufficient token allowance
    error InsufficientAllowance();

    /// @notice Thrown when a zero amount is supplied
    error ZeroAmount();

    /// @notice Thrown when the transaction deadline has passed
    error Expired();

    /// @notice Thrown when the deposit or withdrawal amount of token0 is below the user's minimum
    error InsufficientToken0Amount(uint256 minimum, uint256 actual);

    /// @notice Thrown when the deposit or withdrawal amount of token1 is below the user's minimum
    error InsufficientToken1Amount(uint256 minimum, uint256 actual);

    /// @notice Thrown when a deposit would mint zero LP tokens
    error InsufficientLiquidityMinted();

    /// @notice Thrown when a withdrawal would return zero tokens
    error InsufficientLiquidityBurned();

    /// @notice Initializes a two-token liquidity pool
    /// @param _token0 Address of the first ERC-20 token
    /// @param _token0Decimals Number of decimals used by token0
    /// @param _token1 Address of the second ERC-20 token
    /// @param _token1Decimals Number of decimals used by token1
    /// @param _feeManager Address of the FeeManager contract
    /// @param _eip712Swap Address of the authorized EIP712Swap contract
    constructor(
        address _token0,
        uint256 _token0Decimals,
        address _token1,
        uint256 _token1Decimals,
        address _feeManager,
        address _eip712Swap
    ) ERC20("DEX Liquidity Provider", "DEX-LP") {
        if (_token0 == _token1 || _token0 == address(0) || _token1 == address(0)) {
            revert InvalidTokenPair(_token0, _token1);
        }

        token0 = _token0;
        token0Decimals = _token0Decimals;

        token1 = _token1;
        token1Decimals = _token1Decimals;

        feeManager = FeeManager(_feeManager);
        eip712Swap = EIP712Swap(_eip712Swap);

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(Roles.ADMIN_ROLE, msg.sender);

        _grantRole(Roles.ALLOWED_EIP712_SWAP_ROLE, _eip712Swap);

        // Configure role hierarchy.
        _setRoleAdmin(Roles.ADMIN_ROLE, DEFAULT_ADMIN_ROLE);

        _setRoleAdmin(Roles.ALLOWED_EIP712_SWAP_ROLE, DEFAULT_ADMIN_ROLE);
    }

    // ---------------------------------------------------------------------
    // Liquidity
    // ---------------------------------------------------------------------

    /// @notice Deposits both pool tokens and mints LP tokens to the caller
    /// @dev On the first deposit the caller sets the price. Later deposits are adjusted to the
    /// current reserve ratio, so at most the desired amounts are taken.
    /// @param _amount0Desired Maximum amount of token0 to deposit
    /// @param _amount1Desired Maximum amount of token1 to deposit
    /// @param _amount0Min Minimum amount of token0 that must be deposited (slippage protection)
    /// @param _amount1Min Minimum amount of token1 that must be deposited (slippage protection)
    /// @param _deadline Unix timestamp after which the transaction reverts
    /// @return amount0 Amount of token0 actually deposited
    /// @return amount1 Amount of token1 actually deposited
    /// @return liquidity Amount of LP tokens minted
    function addLiquidity(
        uint256 _amount0Desired,
        uint256 _amount1Desired,
        uint256 _amount0Min,
        uint256 _amount1Min,
        uint256 _deadline
    ) external nonReentrant ensure(_deadline) returns (uint256 amount0, uint256 amount1, uint256 liquidity) {
        if (_amount0Desired == 0 || _amount1Desired == 0) revert ZeroAmount();

        (amount0, amount1) = _optimalAmounts(_amount0Desired, _amount1Desired);

        if (amount0 < _amount0Min) revert InsufficientToken0Amount(_amount0Min, amount0);
        if (amount1 < _amount1Min) revert InsufficientToken1Amount(_amount1Min, amount1);

        uint256 _totalSupply = totalSupply();
        if (_totalSupply == 0) {
            liquidity = Math.sqrt(amount0 * amount1);
            if (liquidity <= MINIMUM_LIQUIDITY) revert InsufficientLiquidityMinted();
            liquidity -= MINIMUM_LIQUIDITY;
            _mint(DEAD_ADDRESS, MINIMUM_LIQUIDITY);
        } else {
            liquidity = Math.min((amount0 * _totalSupply) / reserveToken0, (amount1 * _totalSupply) / reserveToken1);
        }
        if (liquidity == 0) revert InsufficientLiquidityMinted();

        IERC20(token0).safeTransferFrom(msg.sender, address(this), amount0);
        IERC20(token1).safeTransferFrom(msg.sender, address(this), amount1);

        reserveToken0 += amount0;
        reserveToken1 += amount1;

        _mint(msg.sender, liquidity);

        emit LiquidityAdded(msg.sender, amount0, amount1, liquidity);
    }

    /// @notice Burns LP tokens and returns the proportional share of both reserves
    /// @param _liquidity Amount of LP tokens to burn
    /// @param _amount0Min Minimum amount of token0 to receive
    /// @param _amount1Min Minimum amount of token1 to receive
    /// @param _deadline Unix timestamp after which the transaction reverts
    /// @return amount0 Amount of token0 returned
    /// @return amount1 Amount of token1 returned
    function removeLiquidity(uint256 _liquidity, uint256 _amount0Min, uint256 _amount1Min, uint256 _deadline)
        external
        nonReentrant
        ensure(_deadline)
        returns (uint256 amount0, uint256 amount1)
    {
        if (_liquidity == 0) revert ZeroAmount();

        uint256 _totalSupply = totalSupply();
        amount0 = (_liquidity * reserveToken0) / _totalSupply;
        amount1 = (_liquidity * reserveToken1) / _totalSupply;

        if (amount0 == 0 || amount1 == 0) revert InsufficientLiquidityBurned();
        if (amount0 < _amount0Min) revert InsufficientToken0Amount(_amount0Min, amount0);
        if (amount1 < _amount1Min) revert InsufficientToken1Amount(_amount1Min, amount1);

        _burn(msg.sender, _liquidity);

        reserveToken0 -= amount0;
        reserveToken1 -= amount1;

        IERC20(token0).safeTransfer(msg.sender, amount0);
        IERC20(token1).safeTransfer(msg.sender, amount1);

        emit LiquidityRemoved(msg.sender, amount0, amount1, _liquidity);
    }

    /// @notice Returns the token amounts that would be deposited for the desired amounts
    /// @param _amount0Desired Maximum amount of token0
    /// @param _amount1Desired Maximum amount of token1
    /// @return amount0 Amount of token0 that would be deposited
    /// @return amount1 Amount of token1 that would be deposited
    function quoteAddLiquidity(uint256 _amount0Desired, uint256 _amount1Desired)
        external
        view
        returns (uint256 amount0, uint256 amount1)
    {
        return _optimalAmounts(_amount0Desired, _amount1Desired);
    }

    // ---------------------------------------------------------------------
    // Swaps
    // ---------------------------------------------------------------------

    /// @notice Swaps an exact amount of input tokens owned by the caller
    /// @param _tokenIn Address of the input token
    /// @param _tokenOut Address of the output token
    /// @param _amountIn Amount of input tokens to swap
    /// @param _minAmountOut Minimum output amount accepted (slippage protection)
    /// @param _deadline Unix timestamp after which the transaction reverts
    /// @return amountOut Amount of output tokens sent to the caller
    function swapExactTokensForTokens(
        address _tokenIn,
        address _tokenOut,
        uint256 _amountIn,
        uint256 _minAmountOut,
        uint256 _deadline
    ) external nonReentrant ensure(_deadline) returns (uint256 amountOut) {
        return _swap(msg.sender, _tokenIn, _tokenOut, _amountIn, _minAmountOut);
    }

    /// @notice Executes a swap on behalf of `_sender` (used by the EIP-712 swap executor)
    /// @param _sender Address supplying the input tokens and receiving output tokens
    /// @param _tokenIn Address of the input token
    /// @param _tokenOut Address of the output token
    /// @param _amountIn Amount of input tokens to swap
    /// @param _minAmountOut Minimum output amount accepted by the sender
    function swap(address _sender, address _tokenIn, address _tokenOut, uint256 _amountIn, uint256 _minAmountOut)
        external
        nonReentrant
        onlyAdminOrEIP712Swap
    {
        _swap(_sender, _tokenIn, _tokenOut, _amountIn, _minAmountOut);
    }

    /// @notice Quotes the output of a swap after the protocol fee
    /// @param _tokenIn Address of the input token
    /// @param _tokenOut Address of the output token
    /// @param _amountIn Amount of input tokens
    /// @return amountOut Amount of output tokens the swap would return
    /// @return feeAmount Fee charged in output tokens
    function getAmountOut(address _tokenIn, address _tokenOut, uint256 _amountIn)
        public
        view
        returns (uint256 amountOut, uint256 feeAmount)
    {
        _validatePair(_tokenIn, _tokenOut);

        (uint256 _reserveTokenIn, uint256 _reserveTokenOut) = _reservesFor(_tokenIn);
        if (_reserveTokenIn == 0 || _reserveTokenOut == 0) revert InsufficientLiquidity();

        uint256 grossOut = (_amountIn * _reserveTokenOut) / (_reserveTokenIn + _amountIn);

        feeAmount = feeManager.getFee(
            ISwap.SwapParams({
                token0: _tokenIn,
                token1: _tokenOut,
                amount0: _amountIn,
                reserveToken0: _reserveTokenIn,
                reserveToken1: _reserveTokenOut
            })
        );

        amountOut = grossOut > feeAmount ? grossOut - feeAmount : 0;
    }

    // ---------------------------------------------------------------------
    // Admin
    // ---------------------------------------------------------------------

    /// @notice Grants permission to execute delegated swaps through the pool
    /// @param _swapper Address that will receive the EIP-712 swap role
    function grantSwapRole(address _swapper) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _grantRole(Roles.ALLOWED_EIP712_SWAP_ROLE, _swapper);
    }

    /// @notice Revokes permission to execute delegated swaps
    /// @param _swapper Address from which the EIP-712 swap role will be revoked
    function revokeSwapRole(address _swapper) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _revokeRole(Roles.ALLOWED_EIP712_SWAP_ROLE, _swapper);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Returns the currently tracked token reserves
    /// @return _reserveToken0 Current reserve of token0
    /// @return _reserveToken1 Current reserve of token1
    function getReserves() external view returns (uint256 _reserveToken0, uint256 _reserveToken1) {
        _reserveToken0 = reserveToken0;
        _reserveToken1 = reserveToken1;
    }

    /// @notice Returns the spot price between two pool reserves
    /// @param _tokenIn Token used as the price denominator
    /// @param _tokenOut Token used as the price numerator
    /// @return _price Current reserve-based price scaled by 1e18
    function getPrice(address _tokenIn, address _tokenOut) external view returns (uint256 _price) {
        uint256 _reserveTokenIn = _tokenIn == token0 ? reserveToken0 : reserveToken1;
        uint256 _reserveTokenOut = _tokenOut == token0 ? reserveToken0 : reserveToken1;

        if (_reserveTokenIn == 0 || _reserveTokenOut == 0) {
            return 0;
        }

        _price = (_reserveTokenOut * 1e18) / _reserveTokenIn;
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _swap(address _sender, address _tokenIn, address _tokenOut, uint256 _amountIn, uint256 _minAmountOut)
        internal
        returns (uint256 amountOut)
    {
        if (_amountIn == 0) revert ZeroAmount();
        _validatePair(_tokenIn, _tokenOut);

        if (IERC20(_tokenIn).allowance(_sender, address(this)) < _amountIn) revert InsufficientAllowance();

        (, uint256 _reserveTokenOut) = _reservesFor(_tokenIn);
        (amountOut,) = getAmountOut(_tokenIn, _tokenOut, _amountIn);

        if (amountOut < _minAmountOut) revert InsufficientOutputAmount(_minAmountOut, amountOut);
        if (amountOut == 0 || amountOut >= _reserveTokenOut) revert InsufficientLiquidity();

        if (_tokenIn == token0) {
            reserveToken0 += _amountIn;
            reserveToken1 -= amountOut;
        } else {
            reserveToken1 += _amountIn;
            reserveToken0 -= amountOut;
        }

        IERC20(_tokenIn).safeTransferFrom(_sender, address(this), _amountIn);
        IERC20(_tokenOut).safeTransfer(_sender, amountOut);

        emit Swap(_sender, _tokenIn, _tokenOut, _amountIn, amountOut);
    }

    function _optimalAmounts(uint256 _amount0Desired, uint256 _amount1Desired)
        internal
        view
        returns (uint256 amount0, uint256 amount1)
    {
        if (reserveToken0 == 0 && reserveToken1 == 0) {
            return (_amount0Desired, _amount1Desired);
        }

        uint256 amount1Optimal = (_amount0Desired * reserveToken1) / reserveToken0;
        if (amount1Optimal <= _amount1Desired) {
            return (_amount0Desired, amount1Optimal);
        }

        uint256 amount0Optimal = (_amount1Desired * reserveToken0) / reserveToken1;
        return (amount0Optimal, _amount1Desired);
    }

    function _validatePair(address _tokenIn, address _tokenOut) internal view {
        if (
            (_tokenIn != token0 && _tokenIn != token1) || (_tokenOut != token0 && _tokenOut != token1)
                || _tokenIn == _tokenOut
        ) {
            revert InvalidTokenPair(_tokenIn, _tokenOut);
        }
    }

    function _reservesFor(address _tokenIn) internal view returns (uint256 reserveIn, uint256 reserveOut) {
        return _tokenIn == token0 ? (reserveToken0, reserveToken1) : (reserveToken1, reserveToken0);
    }
}
