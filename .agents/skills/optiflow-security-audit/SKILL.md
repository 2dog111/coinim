---
name: optiflow-security-audit
description: Zero-Trust AI/MCP security (SHA-256 schema pinning, Unicode TAG stripping, Read/Execute Lethal Trifecta split), EIP-7702 revocation & ERC-7715 caveat enforcers, and CEX API hygiene for OptiFlow (Dec 2026).
---

# OptiFlow Zero-Trust AI, MCP & Account Abstraction Security (Dec 2026)

Load this skill whenever touching MCP tools, ReadAgent parsing, TradeIntent schemas, wallet delegations, or API auth gates.

## 1. Breaking the Lethal Trifecta (Read/Execute Isolation)

- **ReadAgent (Quarantined):** Reads untrusted market prose (Polymarket descriptions, HIP-4 permissionless templates, news). Has ZERO signing keys and ZERO write/execution tools.
- **Sanitizer:** Strip invisible Unicode TAG characters (`U+E0000–U+E007F`), zero-width obfuscators (`U+200B–U+200F`, `U+202A–U+202E`, `U+FEFF`), and flag indirect prompt injection directives before passing text to any LLM or UI.
- **Deterministic TradeIntent Contract:** The ONLY bridge from ReadAgent to ExecutionService is a strict JSON `TradeIntent` (`intent_id`, `created_at_ms`, `venue`, `instrument`, `settlement_type`, `side`, `order_type`, `limit_price` string Decimal, `quantity` string Decimal, `max_slippage_bps`, `oracle_tier`, `rationale_hash: "sha256:..."`).
- **ExecutionService (Zero-LLM):** Re-validates every field deterministically (`RiskEngine`, `OracleBasisGate`, `MarginAdlEngine`, `Ledger`) before any order leaves the box.

## 2. MCP Supply-Chain & Poisoning Gate (`2026-07-28`)

- Compute deterministic SHA-256 content hashes over canonicalized tool name + description + inputSchema (`additionalProperties: false` enforced on every tool object).
- **Fail-closed:** A 1-byte drift in any tool description or schema (MCP Rug Pull / Tool Shadowing) immediately rejects the tool manifest and halts execution.
- Scan the concatenated multi-tool description surface (defending against split-payload attacks like ShareLock) and strip/block Unicode TAGs (`U+E0000–U+E007F`).
- Never request API keys, private keys, mnemonics, or passwords in MCP Elicitation Form Mode (`MCP_SECURITY_VIOLATION`).

## 3. EIP-7702 & ERC-7715 Account Abstraction Enforcers

- Never grant root keys to AI agents; never allow perpetual EIP-7702 delegations.
- Every ERC-7715 session permission MUST enforce:
  1. `AllowedTargetsEnforcer` (non-empty allowlist, reject zero-length).
  2. `AllowedMethodsEnforcer` (non-empty 4-byte selector allowlist, reject zero-length).
  3. `ERC20PeriodTransferEnforcer` (bounded per-period cap, non-bypassable via batch or `delegatecall` — strictly enforce `CALL` execution mode only).
  4. `LimitedCallsEnforcer` + finite `validUntil`.
- **Hard Bans:** Reject `chainId == 0` (cross-chain replay), reject `createOpenDelegation`, require atomic `delegate + initialize`, monitor `eth_getCode` on trading EOAs, and maintain a pre-signed emergency EIP-7702 revocation transaction to `address(0)`.

## 4. CEX & Operator API Hygiene

- Separate `Read-Only` and `Trade-Only` (withdrawal hardware-disabled) API keys; prefer Ed25519 (`Kalshi`, `Binance`); enforce IP allowlist and dedicated funded agent subaccount.
- Operator endpoints (`/api/agent/*`, `/api/mcp`, `/api/ledger/*`) verify `OPTIFLOW_OPERATOR_KEY` via constant-time `timingSafeEqual`.
