pragma solidity ^0.8.24;

contract AgentCapacityRegistry {
    struct CapacityState {
        uint64 revision;
        uint64 validUntil;
        uint128 authorizedCapacityCents;
        uint128 perTransactionLimitCents;
        bytes32 evidenceHash;
        bool allowed;
    }

    error Unauthorized();
    error InvalidAddress();
    error InvalidEvidence();
    error InvalidRevision();
    error InvalidExpiration();
    error InvalidCapacity();
    error EvidenceAlreadyUsed();

    address public operator;
    mapping(uint256 => CapacityState) public capacities;
    mapping(bytes32 => bool) public usedEvidenceHashes;

    event OperatorUpdated(address indexed previousOperator, address indexed newOperator);
    event CapacityUpdated(
        uint256 indexed agentId,
        uint64 revision,
        bool allowed,
        uint128 authorizedCapacityCents,
        uint128 perTransactionLimitCents,
        uint64 validUntil,
        bytes32 indexed evidenceHash
    );

    modifier onlyOperator() {
        if (msg.sender != operator) revert Unauthorized();
        _;
    }

    constructor(address initialOperator) {
        if (initialOperator == address(0)) revert InvalidAddress();
        operator = initialOperator;
    }

    function setOperator(address newOperator) external onlyOperator {
        if (newOperator == address(0)) revert InvalidAddress();
        address previousOperator = operator;
        operator = newOperator;
        emit OperatorUpdated(previousOperator, newOperator);
    }

    function setCapacity(
        uint256 agentId,
        uint64 revision,
        bool allowed,
        uint128 authorizedCapacityCents,
        uint128 perTransactionLimitCents,
        uint64 validUntil,
        bytes32 evidenceHash
    ) external onlyOperator {
        if (evidenceHash == bytes32(0)) revert InvalidEvidence();
        if (usedEvidenceHashes[evidenceHash]) revert EvidenceAlreadyUsed();
        CapacityState storage current = capacities[agentId];
        if (revision != current.revision + 1) revert InvalidRevision();
        if (validUntil <= block.timestamp) revert InvalidExpiration();
        if (
            perTransactionLimitCents > authorizedCapacityCents ||
            (!allowed && (authorizedCapacityCents != 0 || perTransactionLimitCents != 0))
        ) revert InvalidCapacity();

        capacities[agentId] = CapacityState({
            revision: revision,
            validUntil: validUntil,
            authorizedCapacityCents: authorizedCapacityCents,
            perTransactionLimitCents: perTransactionLimitCents,
            evidenceHash: evidenceHash,
            allowed: allowed
        });
        usedEvidenceHashes[evidenceHash] = true;

        emit CapacityUpdated(
            agentId,
            revision,
            allowed,
            authorizedCapacityCents,
            perTransactionLimitCents,
            validUntil,
            evidenceHash
        );
    }

    function isActive(uint256 agentId) external view returns (bool) {
        CapacityState memory state = capacities[agentId];
        return state.allowed && state.validUntil > block.timestamp;
    }
}