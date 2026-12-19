pragma solidity ^0.8.24;

contract CommerceReceiptRegistry {
    struct ReceiptState {
        bytes32 latestReceiptHash;
        uint64 revision;
        uint256 agentId;
    }

    error Unauthorized();
    error InvalidAddress();
    error InvalidHash();
    error InvalidRevision();
    error PreviousReceiptMismatch();
    error ReceiptAlreadyRecorded();
    error AgentMismatch();

    address public operator;
    mapping(bytes32 => ReceiptState) public commerceReceipts;
    mapping(bytes32 => bool) public recordedReceiptHashes;

    event OperatorUpdated(address indexed previousOperator, address indexed newOperator);
    event ReceiptRecorded(
        bytes32 indexed commerceEventId,
        bytes32 indexed receiptHash,
        uint256 indexed agentId,
        uint64 revision,
        bytes32 previousReceiptHash,
        uint8 outcome,
        bytes32 evidenceHash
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

    function recordReceipt(
        bytes32 commerceEventId,
        bytes32 receiptHash,
        uint256 agentId,
        uint64 revision,
        bytes32 previousReceiptHash,
        uint8 outcome,
        bytes32 evidenceHash
    ) external onlyOperator {
        if (commerceEventId == bytes32(0) || receiptHash == bytes32(0)) {
            revert InvalidHash();
        }
        if (recordedReceiptHashes[receiptHash]) revert ReceiptAlreadyRecorded();

        ReceiptState storage current = commerceReceipts[commerceEventId];
        uint64 expectedRevision = current.revision + 1;
        if (revision != expectedRevision) revert InvalidRevision();
        if (current.revision == 0) {
            if (previousReceiptHash != bytes32(0)) revert PreviousReceiptMismatch();
            current.agentId = agentId;
        } else {
            if (previousReceiptHash != current.latestReceiptHash) {
                revert PreviousReceiptMismatch();
            }
            if (current.agentId != agentId) revert AgentMismatch();
        }

        current.latestReceiptHash = receiptHash;
        current.revision = revision;
        recordedReceiptHashes[receiptHash] = true;

        emit ReceiptRecorded(
            commerceEventId,
            receiptHash,
            agentId,
            revision,
            previousReceiptHash,
            outcome,
            evidenceHash
        );
    }
}