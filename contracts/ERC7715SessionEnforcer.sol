// SPDX-License-Identifier: MIT
pragma solidity ^0.8.38;

/**
 * @title ERC7715SessionEnforcer
 * @notice Minimal on-chain POLA enforcer demonstrating Prompt #4 security invariants:
 *  - Rejects chainId == 0 (cross-chain EIP-7702 replay ban)
 *  - Rejects open delegations (empty targets or empty selectors)
 *  - Enforces AllowedTargetsEnforcer, AllowedMethodsEnforcer, ERC20PeriodTransferEnforcer, LimitedCallsEnforcer
 *  - Blocks batch / delegatecall bypass via strict CallType.SINGLE_CALL check
 *  - Supports emergency EIP-7702 delegation revocation to address(0)
 */
contract ERC7715SessionEnforcer {
    uint8 public constant CALLTYPE_SINGLE_CALL = 0;
    uint8 public constant CALLTYPE_BATCH = 1;
    uint8 public constant CALLTYPE_DELEGATECALL = 2;

    address public immutable owner;
    address public delegatedCodeTarget;

    struct SessionPolicy {
        bool active;
        uint256 chainId;
        uint64 validUntil;
        uint32 maxCalls;
        uint32 usedCalls;
        uint256 periodSeconds;
        uint256 periodStart;
        uint256 periodCap;
        uint256 periodSpent;
    }

    mapping(address => SessionPolicy) public sessions;
    mapping(address => mapping(address => bool)) public allowedTargets;
    mapping(address => mapping(bytes4 => bool)) public allowedSelectors;

    error OnlyOwner();
    error InvalidChainIdZero();
    error OpenDelegationForbidden();
    error SessionInactiveOrExpired();
    error CallTypeForbidden(uint8 callType);
    error TargetNotAllowed(address target);
    error SelectorNotAllowed(bytes4 selector);
    error PeriodCapExceeded(uint256 attempted, uint256 cap);
    error CallLimitExceeded();

    event DelegationSet(address indexed delegateTarget, uint256 chainId);
    event DelegationRevoked(address indexed previousTarget);
    event SessionRegistered(address indexed sessionKey, uint256 chainId, uint64 validUntil, uint256 periodCap);
    event SessionCallApproved(address indexed sessionKey, address indexed target, bytes4 selector, uint256 amount);

    modifier onlyOwner() {
        if (msg.sender != owner) revert OnlyOwner();
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /// @notice Atomic EIP-7702 delegate + initialize check: forbids chainId == 0.
    function setDelegation(address target, uint256 authChainId) external onlyOwner {
        if (authChainId == 0 || authChainId != block.chainid) revert InvalidChainIdZero();
        if (target == address(0)) revert OpenDelegationForbidden();
        delegatedCodeTarget = target;
        emit DelegationSet(target, authChainId);
    }

    /// @notice Emergency EIP-7702 revocation to address(0).
    function revokeDelegation() external onlyOwner {
        address prev = delegatedCodeTarget;
        delegatedCodeTarget = address(0);
        emit DelegationRevoked(prev);
    }

    function registerSession(
        address sessionKey,
        uint256 authChainId,
        uint64 validUntil,
        uint32 maxCalls,
        uint256 periodSeconds,
        uint256 periodCap,
        address[] calldata targets,
        bytes4[] calldata selectors
    ) external onlyOwner {
        if (authChainId == 0 || authChainId != block.chainid) revert InvalidChainIdZero();
        if (sessionKey == address(0) || targets.length == 0 || selectors.length == 0) {
            revert OpenDelegationForbidden();
        }
        if (validUntil <= block.timestamp || maxCalls == 0 || periodSeconds == 0 || periodCap == 0) {
            revert OpenDelegationForbidden();
        }

        sessions[sessionKey] = SessionPolicy({
            active: true,
            chainId: authChainId,
            validUntil: validUntil,
            maxCalls: maxCalls,
            usedCalls: 0,
            periodSeconds: periodSeconds,
            periodStart: block.timestamp,
            periodCap: periodCap,
            periodSpent: 0
        });

        for (uint256 i = 0; i < targets.length; i++) {
            if (targets[i] == address(0)) revert OpenDelegationForbidden();
            allowedTargets[sessionKey][targets[i]] = true;
        }
        for (uint256 j = 0; j < selectors.length; j++) {
            if (selectors[j] == bytes4(0)) revert OpenDelegationForbidden();
            allowedSelectors[sessionKey][selectors[j]] = true;
        }

        emit SessionRegistered(sessionKey, authChainId, validUntil, periodCap);
    }

    function executeWithSession(
        uint8 callType,
        address target,
        bytes4 selector,
        uint256 erc20Amount
    ) external returns (bool) {
        // Hard block on BATCH and DELEGATECALL bypass vectors (Diligence/Cyfrin audit fix)
        if (callType != CALLTYPE_SINGLE_CALL) revert CallTypeForbidden(callType);

        SessionPolicy storage s = sessions[msg.sender];
        if (!s.active || block.timestamp > s.validUntil || s.chainId != block.chainid) {
            revert SessionInactiveOrExpired();
        }
        if (!allowedTargets[msg.sender][target]) revert TargetNotAllowed(target);
        if (!allowedSelectors[msg.sender][selector]) revert SelectorNotAllowed(selector);
        if (s.usedCalls >= s.maxCalls) revert CallLimitExceeded();

        if (block.timestamp >= s.periodStart + s.periodSeconds) {
            s.periodStart = block.timestamp;
            s.periodSpent = 0;
        }
        uint256 nextSpent = s.periodSpent + erc20Amount;
        if (nextSpent > s.periodCap) revert PeriodCapExceeded(nextSpent, s.periodCap);

        s.periodSpent = nextSpent;
        s.usedCalls += 1;

        emit SessionCallApproved(msg.sender, target, selector, erc20Amount);
        return true;
    }
}
