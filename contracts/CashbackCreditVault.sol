// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20Cashback {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/**
 * @title CashbackCreditVault
 * @notice Pure x402 + Monad USDC incentive settlement and non-custodial cashback vault.
 *
 * Replaces the legacy Rain-card collateral flow with two direct on-chain paths:
 *  1. Non-custodial user claim (`claimCashback`) — transfers confirmed USDC cashback
 *     straight to the buyer's chosen wallet on Monad.
 *  2. x402 checkout credit (`applyCreditToX402`) — operator consumes confirmed credit
 *     once against a future x402 order intent hash.
 */
contract CashbackCreditVault {
    struct CommerceAuthorization {
        address merchant;
        address user;
        address agent;
        uint256 grossIncentive;
        uint16 cashbackBasisPoints;
        bytes32 evidenceHash;
        bool settled;
    }

    error Unauthorized();
    error InvalidAddress();
    error InvalidAmount();
    error InvalidSplit();
    error CommerceAlreadyAuthorized();
    error CommerceNotAuthorized();
    error CommerceAlreadySettled();
    error WrongMerchant();
    error PayoutIntentAlreadyConsumed();
    error X402IntentAlreadyConsumed();
    error InsufficientCashbackCredit();
    error TokenTransferFailed();
    error ReentrantCall();

    IERC20Cashback public immutable usdc;
    address public operator;
    bool private entered;

    mapping(bytes32 => CommerceAuthorization) public commerce;
    mapping(address => uint256) public availableCashback;
    mapping(bytes32 => bool) public consumedPayoutIntents;
    mapping(bytes32 => bool) public consumedX402Intents;

    event OperatorUpdated(address indexed previousOperator, address indexed newOperator);
    event CommerceAuthorized(
        bytes32 indexed commerceEventId,
        address indexed merchant,
        address indexed user,
        address agent,
        uint256 grossIncentive,
        uint16 cashbackBasisPoints,
        bytes32 evidenceHash
    );
    event IncentiveSettled(
        bytes32 indexed commerceEventId,
        address indexed merchant,
        address indexed user,
        address agent,
        uint256 grossIncentive,
        uint256 cashbackCredit,
        uint256 agentShare
    );
    event CashbackClaimed(
        bytes32 indexed payoutIntentHash,
        address indexed user,
        address indexed recipient,
        uint256 amount,
        uint256 remainingCredit
    );
    event X402CreditApplied(
        bytes32 indexed x402IntentHash,
        address indexed user,
        uint256 amount,
        uint256 remainingCredit
    );

    modifier onlyOperator() {
        if (msg.sender != operator) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }

    constructor(address usdcAddress, address initialOperator) {
        if (usdcAddress == address(0) || initialOperator == address(0)) {
            revert InvalidAddress();
        }
        usdc = IERC20Cashback(usdcAddress);
        operator = initialOperator;
    }

    function setOperator(address newOperator) external onlyOperator {
        if (newOperator == address(0)) revert InvalidAddress();
        address previousOperator = operator;
        operator = newOperator;
        emit OperatorUpdated(previousOperator, newOperator);
    }

    function authorizeCommerce(
        bytes32 commerceEventId,
        address merchant,
        address user,
        address agent,
        uint256 grossIncentive,
        uint16 cashbackBasisPoints,
        bytes32 evidenceHash
    ) external onlyOperator {
        if (commerce[commerceEventId].merchant != address(0)) {
            revert CommerceAlreadyAuthorized();
        }
        if (merchant == address(0) || user == address(0) || agent == address(0)) {
            revert InvalidAddress();
        }
        if (grossIncentive == 0) revert InvalidAmount();
        if (cashbackBasisPoints > 10_000) revert InvalidSplit();

        commerce[commerceEventId] = CommerceAuthorization({
            merchant: merchant,
            user: user,
            agent: agent,
            grossIncentive: grossIncentive,
            cashbackBasisPoints: cashbackBasisPoints,
            evidenceHash: evidenceHash,
            settled: false
        });

        emit CommerceAuthorized(
            commerceEventId,
            merchant,
            user,
            agent,
            grossIncentive,
            cashbackBasisPoints,
            evidenceHash
        );
    }

    function settleIncentive(bytes32 commerceEventId) external nonReentrant {
        CommerceAuthorization storage authorization = commerce[commerceEventId];
        if (authorization.merchant == address(0)) revert CommerceNotAuthorized();
        if (authorization.settled) revert CommerceAlreadySettled();
        if (msg.sender != authorization.merchant) revert WrongMerchant();

        authorization.settled = true;
        uint256 cashbackCredit =
            (authorization.grossIncentive * authorization.cashbackBasisPoints) / 10_000;
        uint256 agentShare = authorization.grossIncentive - cashbackCredit;

        _safeTransferFrom(
            authorization.merchant,
            address(this),
            authorization.grossIncentive
        );
        if (agentShare > 0) _safeTransfer(authorization.agent, agentShare);
        availableCashback[authorization.user] += cashbackCredit;

        emit IncentiveSettled(
            commerceEventId,
            authorization.merchant,
            authorization.user,
            authorization.agent,
            authorization.grossIncentive,
            cashbackCredit,
            agentShare
        );
    }

    /**
     * @notice Non-custodial user withdrawal of confirmed cashback in USDC.
     */
    function claimCashback(
        address recipient,
        uint256 amount,
        bytes32 payoutIntentHash
    ) external nonReentrant {
        if (recipient == address(0)) revert InvalidAddress();
        if (amount == 0) revert InvalidAmount();
        if (consumedPayoutIntents[payoutIntentHash]) revert PayoutIntentAlreadyConsumed();

        uint256 credit = availableCashback[msg.sender];
        if (credit < amount) revert InsufficientCashbackCredit();

        consumedPayoutIntents[payoutIntentHash] = true;
        availableCashback[msg.sender] = credit - amount;
        _safeTransfer(recipient, amount);

        emit CashbackClaimed(payoutIntentHash, msg.sender, recipient, amount, credit - amount);
    }

    /**
     * @notice Operator consumes confirmed cashback credit once for a subsequent x402 checkout.
     */
    function applyCreditToX402(
        address user,
        uint256 amount,
        bytes32 x402IntentHash
    ) external onlyOperator nonReentrant {
        if (user == address(0)) revert InvalidAddress();
        if (amount == 0) revert InvalidAmount();
        if (consumedX402Intents[x402IntentHash]) revert X402IntentAlreadyConsumed();

        uint256 credit = availableCashback[user];
        if (credit < amount) revert InsufficientCashbackCredit();

        consumedX402Intents[x402IntentHash] = true;
        availableCashback[user] = credit - amount;

        emit X402CreditApplied(x402IntentHash, user, amount, credit - amount);
    }

    function _safeTransfer(address to, uint256 amount) private {
        (bool success, bytes memory data) = address(usdc).call(
            abi.encodeCall(IERC20Cashback.transfer, (to, amount))
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert TokenTransferFailed();
        }
    }

    function _safeTransferFrom(address from, address to, uint256 amount) private {
        (bool success, bytes memory data) = address(usdc).call(
            abi.encodeCall(IERC20Cashback.transferFrom, (from, to, amount))
        );
        if (!success || (data.length != 0 && !abi.decode(data, (bool)))) {
            revert TokenTransferFailed();
        }
    }
}
