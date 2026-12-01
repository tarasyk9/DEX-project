// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title Faucet Token
/// @notice Test ERC-20 token that anyone can mint in limited amounts. For testnets only.
contract FaucetToken is ERC20 {
    /// @notice Cooldown between faucet claims per address
    uint256 public constant FAUCET_COOLDOWN = 1 hours;

    uint8 private immutable _decimals;

    /// @notice Amount minted per faucet claim (in smallest units)
    uint256 public immutable faucetAmount;

    /// @notice Timestamp of the last faucet claim per address
    mapping(address => uint256) public lastClaim;

    /// @notice Thrown when an address claims again before the cooldown has passed
    error FaucetCooldown(uint256 availableAt);

    constructor(string memory _name, string memory _symbol, uint8 decimals_, uint256 _faucetAmount)
        ERC20(_name, _symbol)
    {
        _decimals = decimals_;
        faucetAmount = _faucetAmount;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    /// @notice Mints `faucetAmount` tokens to the caller, at most once per cooldown period
    function faucet() external {
        uint256 availableAt = lastClaim[msg.sender] + FAUCET_COOLDOWN;
        if (lastClaim[msg.sender] != 0 && block.timestamp < availableAt) revert FaucetCooldown(availableAt);
        lastClaim[msg.sender] = block.timestamp;
        _mint(msg.sender, faucetAmount);
    }

    /// @notice Mints tokens to the deployer for seeding liquidity
    /// @dev Unrestricted on purpose: this token has no value and exists only for testing
    function mint(address _to, uint256 _amount) external {
        _mint(_to, _amount);
    }
}
