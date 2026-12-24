# SolanaPilot Registry Contract Specification

The SolanaPilot Registry (`solanapilot_registry`) is an on-chain catalog for AI-generated Solana programs. Each entry stores a program's metadata, its creator and a deployment counter.

Only the current upgrade authority of a program can register it. The creator of an entry is not permanent. If the upgrade authority moves to a new key, the new authority can take over the entry with `reclaim_program_entry`.

> The ownership checks on this page are not on devnet yet. See [REGISTRY-UPGRADE.md](REGISTRY-UPGRADE.md).

- **Program ID**: `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa`
- **Framework**: Anchor 1.2.2
- **PDA Scheme**: `["program", program_id]`

---

## Account Architecture

### `ProgramEntry`

The primary registry state account storing metadata for each registered Solana program.

| Field | Type | Offset / Size | Description |
|---|---|---|---|
| `discriminator` | `[u8; 8]` | 8 bytes | Anchor 8-byte account discriminator |
| `program_id` | `Pubkey` | 32 bytes | The public key of the registered Solana program |
| `program_name` | `String` | 4 + 50 bytes | Lowercase snake_case ASCII name (max 50 chars) |
| `description` | `String` | 4 + 200 bytes | Human-readable description (max 200 bytes of UTF-8) |
| `instruction_count` | `u8` | 1 byte | Count of instructions defined in the program (1..=50) |
| `creator` | `Pubkey` | 32 bytes | The upgrade authority that registered or last reclaimed the entry |
| `registered_at` | `i64` | 8 bytes | Unix timestamp of the registration or the last reclaim |
| `last_updated` | `i64` | 8 bytes | Unix timestamp of most recent metadata update |
| `generator_version` | `String` | 4 + 20 bytes | SolanaPilot generator version string (max 20 bytes of UTF-8) |
| `deployment_count` | `u64` | 8 bytes | Counter that the creator increments with `log_deployment` |
| `bump` | `u8` | 1 byte | PDA canonical bump seed |

**Space Calculation**:
- `InitSpace` = 32 + (4 + 50) + (4 + 200) + 1 + 32 + 8 + 8 + (4 + 20) + 8 + 1 = 372 bytes.
- Total allocated account space: `8 + ProgramEntry::INIT_SPACE` = **380 bytes**.

The layout has not changed since the first deployment. `tests/old-entries.test.ts` decodes and reclaims an entry that the old program wrote.

---

## Ownership check

`register_program`, `log_deployment`, `update_program_info` and `reclaim_program_entry` take the accounts `program` and `program_data`. They run the same check, `require_upgrade_authority`:

| Requirement | Error |
|---|---|
| `program` is executable | `InvalidProgramExecutable` (Anchor, 3009) |
| `program_data` exists and is owned by the upgradeable loader | `AccountNotInitialized` (3012) or `AccountOwnedByWrongProgram` (3007) |
| `program_data` is a ProgramData account, not a buffer | `AccountNotProgramData` (Anchor, 3013) |
| The authority signed the transaction | `AccountNotSigner` (Anchor, 3010) |
| `program` is the entry's program ID | `InvalidProgramId` |
| `program` is owned by `BPFLoaderUpgradeab1e11111111111111111111111` | `InvalidProgramId` |
| `program_data` is the ProgramData address stored in `program` | `ProgramDataMismatch` |
| The signer is the current upgrade authority | `NotUpgradeAuthority` |

The check refuses buffers, closed programs, native programs, programs of the older loaders and immutable programs. An immutable program has no upgrade authority, so nobody can register it.

A client derives `program_data` as the PDA of `[program_id]` under the upgradeable loader.

### Limits of the check

- An entry shows who controlled the program when the entry was written. It does not follow later changes. To show a program as owned, a reader must compare `creator` with the current upgrade authority.
- Entries from the old program stay readable even if they were squatted. Nobody can reclaim an entry for an immutable program, a closed program or an address that is not a program. Only its creator can close it. Readers should mark these entries as unverified.

---

## Instructions Specification

### 1. `register_program`

Registers a newly generated program into the global registry. Derives the PDA from `[b"program", program_id.as_ref()]`.

- **Caller / Authority**: The current upgrade authority of the program (`creator: Signer<'info>`).
- **Accounts**:
  1. `program_entry`: `[init, payer = payer, space = 380, seeds = [b"program", program_id], bump]` (Writable)
  2. `program`: The program to register
  3. `program_data`: The ProgramData account of `program`
  4. `creator`: `[signer]` (The upgrade authority. Becomes the creator of the entry)
  5. `payer`: `[mut, signer]` (Pays the rent. Can be the same key as `creator`)
  6. `system_program`: `Program<'info, System>`
- **Arguments**:
  - `program_id`: `Pubkey`
  - `program_name`: `String`
  - `description`: `String`
  - `instruction_count`: `u8`
  - `generator_version`: `String`
- **What it Validates**:
  - `creator` passes the ownership check for `program_id`.
  - `program_name` must be 1..=50 chars, non-empty, ASCII, start with a lowercase letter, followed by lowercase letters, digits, or underscores (`InvalidProgramName`).
  - `description` must not be whitespace-only (`InvalidDescription`) and must be $\le 200$ bytes (`DescriptionTooLong`).
  - `description` and `generator_version` must not contain a control character, such as a newline or a tab, or a Unicode bidirectional formatting character (`UnsafeCharacters`).
  - `instruction_count` must be within `MIN_INSTRUCTION_COUNT` (1) and `MAX_INSTRUCTION_COUNT` (50) (`InvalidInstructionCount`).
  - `generator_version` must not be whitespace-only (`InvalidGeneratorVersion`) and must be $\le 20$ bytes (`GeneratorVersionTooLong`).
  - Account does not already exist (guaranteed by Anchor `init` with PDA).
- **State Changes**:
  - Initializes `ProgramEntry` with fields populated from arguments and clock.
  - Sets `deployment_count = 0`.
- **Events Emitted**:
  - `ProgramRegisteredEvent { program_id, program_name, creator, timestamp }`

`creator` and `payer` are separate, so a PDA or a multisig can register a program through CPI. When the entry is closed, the rent goes to `creator`, not to `payer`.

---

### 2. `log_deployment`

Increments the on-chain deployment counter. The program does not check that a deployment happened.

- **Caller / Authority**: The creator, while it is still the upgrade authority (`authority: Signer<'info>`).
- **Accounts**:
  1. `program_entry`: `[mut, seeds = [b"program", program_entry.program_id], bump = program_entry.bump, constraint = program_entry.creator == authority.key()]` (Writable)
  2. `authority`: `[signer]` (Must equal `program_entry.creator`)
  3. `program`: The registered program
  4. `program_data`: The ProgramData account of `program`
- **Arguments**: None.
- **What it Validates**:
  - `authority.key() == program_entry.creator` enforced by both account constraint and runtime check (`Unauthorized`).
  - `authority` passes the ownership check.
  - Checked math: `deployment_count.checked_add(1)` does not overflow `u64` (`Overflow`).
- **State Changes**:
  - `deployment_count += 1`.
- **Events Emitted**:
  - `DeploymentLoggedEvent { program_id, deployment_count, authority }`

---

### 3. `update_program_info`

Updates the metadata (description and/or instruction count) of an existing registered program.

- **Caller / Authority**: The creator, while it is still the upgrade authority (`creator: Signer<'info>`).
- **Accounts**:
  1. `program_entry`: `[mut, seeds = [b"program", program_entry.program_id], bump = program_entry.bump, has_one = creator @ ErrorCode::Unauthorized]` (Writable)
  2. `creator`: `[signer]` (Must match `program_entry.creator`)
  3. `program`: The registered program
  4. `program_data`: The ProgramData account of `program`
- **Arguments**:
  - `new_description`: `Option<String>`
  - `new_instruction_count`: `Option<u8>`
- **What it Validates**:
  - `ctx.accounts.creator.key() == program_entry.creator` enforced via `has_one = creator` (`Unauthorized`).
  - `creator` passes the ownership check.
  - At least one argument is provided (`NothingToUpdate`).
  - If `new_description` is provided: the same rules as in `register_program`.
  - If `new_instruction_count` is provided: must be between 1 and 50 (`InvalidInstructionCount`).
- **State Changes**:
  - Updates `description` (if provided).
  - Updates `instruction_count` (if provided).
  - Updates `last_updated = Clock::get()?.unix_timestamp`.
- **Events Emitted**:
  - `ProgramInfoUpdatedEvent { program_id, last_updated, instruction_count }`

---

### 4. `close_program_entry`

Closes an existing registry entry and reclaims all deposited rent.

- **Caller / Authority**: The stored creator only (`creator: Signer<'info>`).
- **Accounts**:
  1. `program_entry`: `[mut, seeds = [b"program", program_entry.program_id], bump = program_entry.bump, has_one = creator @ ErrorCode::Unauthorized, close = creator]` (Writable)
  2. `creator`: `[mut, signer]` (Receives refunded rent lamports)
- **Arguments**: None.
- **What it Validates**:
  - `creator.key() == program_entry.creator` enforced via `has_one = creator` (`Unauthorized`).
  - It does not run the ownership check. The creator can get the rent back after the program is closed, made immutable or transferred.
- **State Changes**:
  - `program_entry` account is closed and its data zeroed; rent lamports transferred to `creator`.
- **Events Emitted**:
  - `ProgramEntryClosedEvent { program_id, creator }`

---

### 5. `reclaim_program_entry`

Gives an existing entry to the current upgrade authority. Use it when someone else registered the program first, or when the upgrade authority moved to a new key.

- **Caller / Authority**: The current upgrade authority (`authority: Signer<'info>`).
- **Accounts**:
  1. `program_entry`: `[mut, seeds = [b"program", program_entry.program_id], bump = program_entry.bump]` (Writable)
  2. `program`: The registered program
  3. `program_data`: The ProgramData account of `program`
  4. `authority`: `[signer]` (The upgrade authority. Becomes the creator of the entry)
- **Arguments**:
  - `program_name`: `String`
  - `description`: `String`
  - `instruction_count`: `u8`
  - `generator_version`: `String`
- **What it Validates**:
  - `authority` passes the ownership check.
  - `authority` is not already the creator (`AlreadyCreator`). The creator uses `update_program_info`.
  - The arguments follow the same rules as in `register_program`.
- **State Changes**:
  - Replaces `creator`, `program_name`, `description`, `instruction_count` and `generator_version`.
  - Sets `registered_at` and `last_updated` to the current time and `deployment_count` to 0.
- **Events Emitted**:
  - `ProgramEntryReclaimed { program_id, program_name, previous_creator, new_creator, timestamp }`

The rent stays in the entry. The previous creator gets nothing back, and the new creator gets the rent when they close the entry. A refund would make the real owner pay a squatter. A creator who transfers a program and wants the rent must close the entry before the new authority reclaims it.

---

## Error Codes Reference

| Code | Name | Message |
|---|---|---|
| `6000` | `InvalidProgramId` | Program ID is invalid: it must match the program account and be an upgradeable program |
| `6001` | `InvalidProgramName` | Program name must be snake_case ASCII and 1-50 characters long |
| `6002` | `InvalidDescription` | Description cannot be empty |
| `6003` | `DescriptionTooLong` | Description exceeds 200 byte limit |
| `6004` | `InvalidInstructionCount` | Instruction count must be between 1 and 50 |
| `6005` | `InvalidGeneratorVersion` | Generator version cannot be empty |
| `6006` | `GeneratorVersionTooLong` | Generator version exceeds 20 byte limit |
| `6007` | `Overflow` | Overflow in deployment counter |
| `6008` | `Unauthorized` | Unauthorized: only the creator can perform this action |
| `6009` | `ProgramDataMismatch` | The program data account does not belong to the program |
| `6010` | `NotUpgradeAuthority` | Signer is not the current upgrade authority of the program |
| `6011` | `AlreadyCreator` | Signer is already the creator of this entry |
| `6012` | `NothingToUpdate` | Nothing to update: pass a description or an instruction count |
| `6013` | `UnsafeCharacters` | Text contains a control character or a bidirectional formatting character |

New codes go at the end of the `ErrorCode` enum, so that the existing numbers never change.

## After any program change (checklist)

The program, its IDL and the clients must move together. `npm run verify` (root) runs
`npm run check:idl-sync`, which fails if they drift.

1. `anchor build` and copy `target/idl/solanapilot_registry.json` to **both**
   `idl/solanapilot_registry.json` (canonical) and `web-explorer/lib/idl.json` (explorer copy).
2. If the program ID changed: update `declare_id!` in `programs/registry/src/lib.rs`, `Anchor.toml`,
   and add a row to `docs/deployments.md` after deploying.
3. Run `npm run check:idl-sync` — it checks the two IDL copies are identical, the IDL `address`
   equals `declare_id!` and the latest `docs/deployments.md` row, and every account / instruction /
   event discriminator equals `sha256("<account|global|event>:<name>")[0..8]`.
4. `anchor test`, then `cd web-explorer && npm run e2e` (the mock RPC encodes accounts with the
   explorer's IDL, so a layout change shows up there).
