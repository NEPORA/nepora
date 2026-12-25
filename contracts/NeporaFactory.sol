// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {NeporaVault} from "./NeporaVault.sol";

/// @title NEPORA vault factory
/// @notice The one official address that makes NEPORA vaults. It has no owner, takes no fee, holds no money
/// and has no power over the vaults it makes.
contract NeporaFactory {
    /// @notice True for every vault made here, so anyone can tell a real one from a copy.
    mapping(address vault => bool) public isVault;

    event VaultCreated(address indexed owner, address indexed vault);

    /// @notice Make a vault that belongs to the caller.
    /// @dev The address depends on the caller and both keys, so it is known in advance and nobody else can take it.
    function create(bytes32 oneTimeKey, bytes32 paperKey) external returns (address vault) {
        vault = address(new NeporaVault{salt: 0}(msg.sender, oneTimeKey, paperKey));
        isVault[vault] = true;
        emit VaultCreated(msg.sender, vault);
    }
}
