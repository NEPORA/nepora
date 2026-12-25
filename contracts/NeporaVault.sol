// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @title NEPORA vault
/// @notice Holds ETH and tokens. Every move needs two keys: the owner's wallet and a one-time hash key.
/// There is no admin, no pause, no fee and no upgrade.
///
/// The one-time key is a Winternitz signature (w = 16) over keccak256. It must sign only once, so every
/// signed message names the next key, and the vault switches to it even when the transfer itself fails.
contract NeporaVault {
    uint256 public constant RECOVERY_DELAY = 30 days;
    uint256 internal constant CHAINS = 67; // 64 digits of the message and 3 of its checksum

    bytes32 internal constant MOVE = keccak256("NEPORA vault: move");
    bytes32 internal constant CHANGE = keccak256("NEPORA vault: change keys");
    bytes32 internal constant CANCEL = keccak256("NEPORA vault: cancel recovery");
    bytes32 internal constant RECOVER = keccak256("NEPORA vault: recover");

    struct Signature {
        bytes32 seed;
        bytes32[67] chains;
    }

    struct Recovery {
        address owner;
        uint64 readyAt;
        bytes32 oneTimeKey;
        bytes32 paperKey;
    }

    address public owner;
    bytes32 public oneTimeKey;
    bytes32 public paperKey; // zero while a recovery is waiting
    uint256 public nonce;
    uint256 public paperNonce;
    Recovery public recovery;

    event Moved(uint256 indexed nonce, address indexed token, address indexed to, uint256 amount, bool success);
    event KeysChanged(address indexed owner, bytes32 oneTimeKey, bytes32 paperKey);
    event RecoveryStarted(address indexed owner, uint256 readyAt);
    event RecoveryCancelled();

    error NotOwner();
    error BadSignature();
    error BadKey();
    error RecoveryWaiting();
    error NoRecovery();
    error TooEarly();

    constructor(address owner_, bytes32 oneTimeKey_, bytes32 paperKey_) {
        _setKeys(owner_, oneTimeKey_, paperKey_);
    }

    receive() external payable {}

    /// @notice Send ETH (token = 0) or an ERC-20 token.
    /// @dev A failed transfer does not revert: its signature is public by then, so the key must still be retired.
    function move(address token, address to, uint256 amount, bytes32 nextKey, Signature calldata sig)
        external
        returns (bool success)
    {
        uint256 used = _useOneTimeKey(
            keccak256(abi.encode(MOVE, block.chainid, address(this), nonce, token, to, amount, nextKey)), nextKey, sig
        );
        if (token == address(0)) {
            (success,) = to.call{value: amount}("");
        } else if (token.code.length != 0) {
            bytes memory out;
            (success, out) = token.call(abi.encodeWithSignature("transfer(address,uint256)", to, amount));
            success = success && (out.length == 0 || (out.length >= 32 && uint256(bytes32(out)) == 1));
        }
        emit Moved(used, token, to, amount, success);
    }

    /// @notice Replace the owner wallet and the paper key.
    function changeKeys(address newOwner, bytes32 newPaperKey, bytes32 nextKey, Signature calldata sig) external {
        if (recovery.readyAt != 0) revert RecoveryWaiting();
        _useOneTimeKey(
            keccak256(abi.encode(CHANGE, block.chainid, address(this), nonce, newOwner, newPaperKey, nextKey)),
            nextKey,
            sig
        );
        _setKeys(newOwner, nextKey, newPaperKey);
    }

    /// @notice Start a recovery with the paper key. Anyone may send it, because the owner's wallet may be lost.
    function startRecovery(address newOwner, bytes32 newKey, bytes32 newPaperKey, Signature calldata sig) external {
        if (recovery.readyAt != 0) revert RecoveryWaiting();
        if (newOwner == address(0) || newKey == 0 || newPaperKey == 0) revert BadKey();
        bytes32 message = keccak256(
            abi.encode(RECOVER, block.chainid, address(this), paperNonce, newOwner, newKey, newPaperKey)
        );
        if (_signer(message, sig) != paperKey) revert BadSignature();
        paperKey = 0;
        ++paperNonce;
        uint64 readyAt = uint64(block.timestamp + RECOVERY_DELAY);
        recovery = Recovery(newOwner, readyAt, newKey, newPaperKey);
        emit RecoveryStarted(newOwner, readyAt);
    }

    /// @notice Stop a recovery. Needs both keys, and sets a new paper key because the old one is spent.
    function cancelRecovery(bytes32 newPaperKey, bytes32 nextKey, Signature calldata sig) external {
        if (recovery.readyAt == 0) revert NoRecovery();
        if (newPaperKey == 0) revert BadKey();
        _useOneTimeKey(
            keccak256(abi.encode(CANCEL, block.chainid, address(this), nonce, newPaperKey, nextKey)), nextKey, sig
        );
        delete recovery;
        paperKey = newPaperKey;
        emit RecoveryCancelled();
    }

    /// @notice Finish a recovery after the delay. Anyone may send it.
    function finishRecovery() external {
        Recovery memory r = recovery;
        if (r.readyAt == 0) revert NoRecovery();
        if (block.timestamp < r.readyAt) revert TooEarly();
        delete recovery;
        ++nonce;
        _setKeys(r.owner, r.oneTimeKey, r.paperKey);
    }

    function _setKeys(address owner_, bytes32 oneTimeKey_, bytes32 paperKey_) internal {
        if (owner_ == address(0) || oneTimeKey_ == 0 || paperKey_ == 0) revert BadKey();
        owner = owner_;
        oneTimeKey = oneTimeKey_;
        paperKey = paperKey_;
        emit KeysChanged(owner_, oneTimeKey_, paperKey_);
    }

    /// Checks both keys, then retires the one-time key before anything else happens.
    function _useOneTimeKey(bytes32 message, bytes32 nextKey, Signature calldata sig) internal returns (uint256 used) {
        if (msg.sender != owner) revert NotOwner();
        if (nextKey == 0 || nextKey == oneTimeKey) revert BadKey();
        if (_signer(message, sig) != oneTimeKey) revert BadSignature();
        oneTimeKey = nextKey;
        used = nonce++;
    }

    /// Finishes each hash chain from the signed digit to 15 and returns the key that the signature belongs to.
    function _signer(bytes32 message, Signature calldata sig) internal pure returns (bytes32) {
        bytes32 seed = sig.seed;
        bytes32[68] memory ends;
        ends[0] = seed;
        uint256 checksum;
        for (uint256 i; i < CHAINS; ++i) {
            uint256 digit;
            if (i < 64) {
                digit = (uint256(message) >> (252 - 4 * i)) & 15;
                checksum += 15 - digit;
            } else {
                digit = (checksum >> (4 * (66 - i))) & 15;
            }
            bytes32 value = sig.chains[i];
            for (uint256 step = digit; step < 15; ++step) {
                value = _hash(seed, (i << 8) | step, value);
            }
            ends[i + 1] = value;
        }
        return keccak256(abi.encodePacked(ends));
    }

    function _hash(bytes32 seed, uint256 position, bytes32 value) internal pure returns (bytes32 out) {
        assembly ("memory-safe") {
            let p := mload(0x40)
            mstore(p, seed)
            mstore(add(p, 32), position)
            mstore(add(p, 64), value)
            out := keccak256(p, 96)
        }
    }
}
