use anchor_lang::prelude::*;
use anchor_lang::solana_program::bpf_loader_upgradeable;

declare_id!("HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa");

// ═════════════════════════════════════════════════════════════════════════════
//  GLOBAL SIZE AND VALIDATION CONSTANTS
// ═════════════════════════════════════════════════════════════════════════════

pub const MAX_PROGRAM_NAME_LEN: usize = 50;
pub const MAX_DESCRIPTION_LEN: usize = 200;
pub const MAX_GENERATOR_VERSION_LEN: usize = 20;
pub const MIN_INSTRUCTION_COUNT: u8 = 1;
pub const MAX_INSTRUCTION_COUNT: u8 = 50;

#[program]
pub mod solanapilot_registry {
    use super::*;

    /// Register a program in the global registry
    ///
    /// # Security
    /// - Only the program's current upgrade authority can register it (see `require_upgrade_authority`)
    /// - Validates all metadata for length and format
    /// - Uses PDA seeds [b"program", program_id] to prevent duplicate registrations
    /// - Emits ProgramRegisteredEvent for off-chain indexing
    pub fn register_program(
        ctx: Context<RegisterProgram>,
        program_id: Pubkey,
        program_name: String,
        description: String,
        instruction_count: u8,
        generator_version: String,
    ) -> Result<()> {
        require_upgrade_authority(
            &program_id,
            &ctx.accounts.program,
            &ctx.accounts.program_data,
            &ctx.accounts.creator,
        )?;
        validate_metadata(
            &program_name,
            &description,
            instruction_count,
            &generator_version,
        )?;

        // ─────────────────────────────────────────────────────────────
        // WRITE TO ACCOUNT
        // ─────────────────────────────────────────────────────────────

        let entry = &mut ctx.accounts.program_entry;
        let clock = Clock::get()?;

        entry.program_id = program_id;
        entry.program_name = program_name;
        entry.description = description;
        entry.instruction_count = instruction_count;
        entry.creator = ctx.accounts.creator.key();
        entry.registered_at = clock.unix_timestamp;
        entry.last_updated = clock.unix_timestamp;
        entry.generator_version = generator_version;
        entry.deployment_count = 0;
        entry.bump = ctx.bumps.program_entry;

        // ─────────────────────────────────────────────────────────────
        // EMIT EVENT (for indexers)
        // ─────────────────────────────────────────────────────────────

        emit!(ProgramRegisteredEvent {
            program_id: entry.program_id,
            program_name: entry.program_name.clone(),
            creator: entry.creator,
            timestamp: entry.registered_at,
        });

        msg!(
            "✅ Registered program: {} ({}) by {}",
            entry.program_name,
            entry.program_id,
            entry.creator
        );

        Ok(())
    }

    /// Increment usage counter when someone deploys a registered program
    ///
    /// # Security
    /// - ONLY the creator can log deployments (enforced via account constraint + require!)
    /// - The creator must still be the program's upgrade authority
    /// - Uses checked arithmetic to prevent overflow
    /// - Emits DeploymentLoggedEvent
    pub fn log_deployment(ctx: Context<LogDeployment>) -> Result<()> {
        let entry = &mut ctx.accounts.program_entry;

        // ── SECURITY: Only creator can increment their own program's count
        require!(
            ctx.accounts.authority.key() == entry.creator,
            ErrorCode::Unauthorized
        );
        require_upgrade_authority(
            &entry.program_id,
            &ctx.accounts.program,
            &ctx.accounts.program_data,
            &ctx.accounts.authority,
        )?;

        entry.deployment_count = entry
            .deployment_count
            .checked_add(1)
            .ok_or(ErrorCode::Overflow)?;

        emit!(DeploymentLoggedEvent {
            program_id: entry.program_id,
            deployment_count: entry.deployment_count,
            authority: ctx.accounts.authority.key(),
        });

        msg!(
            "🚀 Program {} deployed {} times",
            entry.program_name,
            entry.deployment_count
        );

        Ok(())
    }

    /// Update program metadata (description, instruction count)
    ///
    /// # Security
    /// - ONLY the creator can update (enforced via has_one = creator constraint)
    /// - The creator must still be the program's upgrade authority
    /// - Rejects a call that changes nothing, so `last_updated` always marks a real change
    /// - Validates new input lengths and bounds
    /// - Emits ProgramInfoUpdatedEvent
    pub fn update_program_info(
        ctx: Context<UpdateProgramInfo>,
        new_description: Option<String>,
        new_instruction_count: Option<u8>,
    ) -> Result<()> {
        require!(
            new_description.is_some() || new_instruction_count.is_some(),
            ErrorCode::NothingToUpdate
        );

        let entry = &mut ctx.accounts.program_entry;
        require_upgrade_authority(
            &entry.program_id,
            &ctx.accounts.program,
            &ctx.accounts.program_data,
            &ctx.accounts.creator,
        )?;

        // Update description if provided
        if let Some(desc) = new_description {
            validate_description(&desc)?;
            entry.description = desc;
        }

        // Update instruction count if provided
        if let Some(count) = new_instruction_count {
            validate_instruction_count(count)?;
            entry.instruction_count = count;
        }

        // Update last_updated timestamp
        entry.last_updated = Clock::get()?.unix_timestamp;

        emit!(ProgramInfoUpdatedEvent {
            program_id: entry.program_id,
            last_updated: entry.last_updated,
            instruction_count: entry.instruction_count,
        });

        msg!("📝 Updated program info: {}", entry.program_name);
        Ok(())
    }

    /// Take over an entry whose stored creator no longer controls the program
    ///
    /// This covers a squatted entry and a program whose upgrade authority moved to a new key.
    ///
    /// # Security
    /// - Only the program's current upgrade authority can reclaim, and only from a different creator
    /// - Replaces every field except `program_id` and `bump`, so nothing the old creator wrote stays
    /// - The rent stays in the entry. The new creator gets it when they close the entry, and the
    ///   previous creator gets nothing back
    /// - Emits ProgramEntryReclaimed
    pub fn reclaim_program_entry(
        ctx: Context<ReclaimProgramEntry>,
        program_name: String,
        description: String,
        instruction_count: u8,
        generator_version: String,
    ) -> Result<()> {
        let entry = &mut ctx.accounts.program_entry;
        let authority = ctx.accounts.authority.key();

        require_upgrade_authority(
            &entry.program_id,
            &ctx.accounts.program,
            &ctx.accounts.program_data,
            &ctx.accounts.authority,
        )?;
        require_keys_neq!(authority, entry.creator, ErrorCode::AlreadyCreator);
        validate_metadata(
            &program_name,
            &description,
            instruction_count,
            &generator_version,
        )?;

        let now = Clock::get()?.unix_timestamp;
        let previous_creator = entry.creator;

        entry.program_name = program_name;
        entry.description = description;
        entry.instruction_count = instruction_count;
        entry.creator = authority;
        entry.registered_at = now;
        entry.last_updated = now;
        entry.generator_version = generator_version;
        entry.deployment_count = 0;

        emit!(ProgramEntryReclaimed {
            program_id: entry.program_id,
            program_name: entry.program_name.clone(),
            previous_creator,
            new_creator: entry.creator,
            timestamp: now,
        });

        msg!(
            "Reclaimed program entry: {} ({}) by {}",
            entry.program_name,
            entry.program_id,
            entry.creator
        );
        Ok(())
    }

    /// Close a program entry and reclaim rent (ONLY creator can close)
    ///
    /// Does not check the upgrade authority, so a creator can always get the rent back, even after
    /// the program is closed, made immutable or transferred.
    ///
    /// # Security
    /// - Prevents anyone from censoring others' entries (enforced via has_one = creator)
    /// - Returns rent safely to the creator (close = creator)
    /// - Emits ProgramEntryClosedEvent
    pub fn close_program_entry(ctx: Context<CloseProgramEntry>) -> Result<()> {
        emit!(ProgramEntryClosedEvent {
            program_id: ctx.accounts.program_entry.program_id,
            creator: ctx.accounts.creator.key(),
        });

        msg!(
            "🗑️ Closed program entry: {}",
            ctx.accounts.program_entry.program_name
        );
        Ok(())
    }
}

// ═════════════════════════════════════════════════════════════════════════════
//  ACCOUNT CONTEXTS
// ═════════════════════════════════════════════════════════════════════════════

/// Context for registering a program
/// PDA seed derivation: [b"program", program_id.as_ref()]
/// The handler checks that `creator` is the upgrade authority of `program`.
#[derive(Accounts)]
#[instruction(program_id: Pubkey)]
pub struct RegisterProgram<'info> {
    #[account(
        init,
        payer = payer,
        space = 8 + ProgramEntry::INIT_SPACE,
        seeds = [b"program", program_id.as_ref()],
        bump
    )]
    pub program_entry: Account<'info, ProgramEntry>,

    /// The program to register. Must be the `program_id` argument.
    pub program: Program<'info>,

    /// The ProgramData account of `program`, which stores the upgrade authority
    pub program_data: Account<'info, ProgramData>,

    /// The upgrade authority of `program`. Becomes the creator of the entry.
    pub creator: Signer<'info>,

    /// Pays the rent. Separate from `creator`, so that a PDA or multisig can be the creator.
    #[account(mut)]
    pub payer: Signer<'info>,

    pub system_program: Program<'info, System>,
}

/// Context for incrementing deployment count
/// Authority must be the creator and still be the program's upgrade authority
#[derive(Accounts)]
pub struct LogDeployment<'info> {
    #[account(
        mut,
        seeds = [b"program", program_entry.program_id.as_ref()],
        bump = program_entry.bump,
        constraint = program_entry.creator == authority.key() @ ErrorCode::Unauthorized
    )]
    pub program_entry: Account<'info, ProgramEntry>,

    /// The authority must be the creator to prevent spam
    pub authority: Signer<'info>,

    /// The registered program
    pub program: Program<'info>,

    /// The ProgramData account of `program`
    pub program_data: Account<'info, ProgramData>,
}

/// Context for updating program metadata
/// Restricted to creator via has_one. The creator must still be the program's upgrade authority.
#[derive(Accounts)]
pub struct UpdateProgramInfo<'info> {
    #[account(
        mut,
        seeds = [b"program", program_entry.program_id.as_ref()],
        bump = program_entry.bump,
        has_one = creator @ ErrorCode::Unauthorized
    )]
    pub program_entry: Account<'info, ProgramEntry>,

    pub creator: Signer<'info>,

    /// The registered program
    pub program: Program<'info>,

    /// The ProgramData account of `program`
    pub program_data: Account<'info, ProgramData>,
}

/// Context for taking over an entry
/// The handler checks that `authority` is the upgrade authority of `program`.
#[derive(Accounts)]
pub struct ReclaimProgramEntry<'info> {
    #[account(
        mut,
        seeds = [b"program", program_entry.program_id.as_ref()],
        bump = program_entry.bump
    )]
    pub program_entry: Account<'info, ProgramEntry>,

    /// The registered program
    pub program: Program<'info>,

    /// The ProgramData account of `program`
    pub program_data: Account<'info, ProgramData>,

    /// The current upgrade authority of `program`. Becomes the creator of the entry.
    pub authority: Signer<'info>,
}

/// Context for closing program entry and reclaiming rent
/// Restricted to creator via has_one, rent refunded via close
#[derive(Accounts)]
pub struct CloseProgramEntry<'info> {
    #[account(
        mut,
        seeds = [b"program", program_entry.program_id.as_ref()],
        bump = program_entry.bump,
        has_one = creator @ ErrorCode::Unauthorized,
        close = creator  // Return rent safely to creator
    )]
    pub program_entry: Account<'info, ProgramEntry>,

    #[account(mut)]
    pub creator: Signer<'info>,
}

// ═════════════════════════════════════════════════════════════════════════════
//  DATA STRUCTURES
// ═════════════════════════════════════════════════════════════════════════════

#[account]
#[derive(InitSpace)]
pub struct ProgramEntry {
    pub program_id: Pubkey, // 32
    #[max_len(MAX_PROGRAM_NAME_LEN)]
    pub program_name: String, // 4 + 50
    #[max_len(MAX_DESCRIPTION_LEN)]
    pub description: String, // 4 + 200
    pub instruction_count: u8, // 1
    pub creator: Pubkey,    // 32
    pub registered_at: i64, // 8
    pub last_updated: i64,  // 8
    #[max_len(MAX_GENERATOR_VERSION_LEN)]
    pub generator_version: String, // 4 + 20
    pub deployment_count: u64, // 8
    pub bump: u8,           // 1
}
// Total space: 8 + 32 + 54 + 204 + 1 + 32 + 8 + 8 + 24 + 8 + 1 = 380 bytes

impl ProgramEntry {
    pub const MAX_NAME_LEN: usize = MAX_PROGRAM_NAME_LEN;
    pub const MAX_DESCRIPTION_LEN: usize = MAX_DESCRIPTION_LEN;
    pub const MAX_GENERATOR_VERSION_LEN: usize = MAX_GENERATOR_VERSION_LEN;
    pub const MIN_INSTRUCTIONS: u8 = MIN_INSTRUCTION_COUNT;
    pub const MAX_INSTRUCTIONS: u8 = MAX_INSTRUCTION_COUNT;
}

// ═════════════════════════════════════════════════════════════════════════════
//  EVENTS
// ═════════════════════════════════════════════════════════════════════════════

#[event]
pub struct ProgramRegisteredEvent {
    pub program_id: Pubkey,
    pub program_name: String,
    pub creator: Pubkey,
    pub timestamp: i64,
}

#[event]
pub struct DeploymentLoggedEvent {
    pub program_id: Pubkey,
    pub deployment_count: u64,
    pub authority: Pubkey,
}

#[event]
pub struct ProgramInfoUpdatedEvent {
    pub program_id: Pubkey,
    pub last_updated: i64,
    pub instruction_count: u8,
}

#[event]
pub struct ProgramEntryClosedEvent {
    pub program_id: Pubkey,
    pub creator: Pubkey,
}

/// The upgrade authority took over an entry from `previous_creator`
#[event]
pub struct ProgramEntryReclaimed {
    pub program_id: Pubkey,
    pub program_name: String,
    pub previous_creator: Pubkey,
    pub new_creator: Pubkey,
    pub timestamp: i64,
}

// ═════════════════════════════════════════════════════════════════════════════
//  VALIDATION HELPERS
// ═════════════════════════════════════════════════════════════════════════════

/// Checks that `authority` currently controls the program `program_id`.
///
/// `authority` is a `Signer`, so the caller proved that it holds the key. `program` is executable
/// and `program_data` is owned by the upgradeable loader, because of their account types.
/// An immutable program has no upgrade authority, so nobody passes this check for it.
fn require_upgrade_authority<'info>(
    program_id: &Pubkey,
    program: &Program<'info>,
    program_data: &Account<'info, ProgramData>,
    authority: &Signer<'info>,
) -> Result<()> {
    require_keys_eq!(program.key(), *program_id, ErrorCode::InvalidProgramId);
    require_keys_eq!(
        *program.owner,
        bpf_loader_upgradeable::ID,
        ErrorCode::InvalidProgramId
    );
    require!(
        program.programdata_address()? == Some(program_data.key()),
        ErrorCode::ProgramDataMismatch
    );
    require!(
        program_data.upgrade_authority_address == Some(authority.key()),
        ErrorCode::NotUpgradeAuthority
    );
    Ok(())
}

/// Validates every caller-supplied field of an entry
fn validate_metadata(
    program_name: &str,
    description: &str,
    instruction_count: u8,
    generator_version: &str,
) -> Result<()> {
    require!(
        is_valid_program_name(program_name),
        ErrorCode::InvalidProgramName
    );
    validate_description(description)?;
    validate_instruction_count(instruction_count)?;
    require!(
        !generator_version.trim().is_empty(),
        ErrorCode::InvalidGeneratorVersion
    );
    require!(
        generator_version.len() <= ProgramEntry::MAX_GENERATOR_VERSION_LEN,
        ErrorCode::GeneratorVersionTooLong
    );
    require!(
        !has_unsafe_characters(generator_version),
        ErrorCode::UnsafeCharacters
    );
    Ok(())
}

fn validate_description(description: &str) -> Result<()> {
    require!(
        !description.trim().is_empty(),
        ErrorCode::InvalidDescription
    );
    require!(
        description.len() <= ProgramEntry::MAX_DESCRIPTION_LEN,
        ErrorCode::DescriptionTooLong
    );
    require!(
        !has_unsafe_characters(description),
        ErrorCode::UnsafeCharacters
    );
    Ok(())
}

fn validate_instruction_count(count: u8) -> Result<()> {
    require!(
        (MIN_INSTRUCTION_COUNT..=MAX_INSTRUCTION_COUNT).contains(&count),
        ErrorCode::InvalidInstructionCount
    );
    Ok(())
}

/// True if the text has a control character (including newline and tab) or a character with the
/// Unicode Bidi_Control property. Both can make a registry entry display as something else.
fn has_unsafe_characters(value: &str) -> bool {
    value.chars().any(|c| {
        c.is_control()
            || matches!(
                c,
                '\u{061C}'
                    | '\u{200E}'
                    | '\u{200F}'
                    | '\u{202A}'..='\u{202E}'
                    | '\u{2066}'..='\u{2069}'
            )
    })
}

/// Validates program name is snake_case ASCII
fn is_valid_program_name(value: &str) -> bool {
    if value.is_empty() || value.len() > ProgramEntry::MAX_NAME_LEN || !value.is_ascii() {
        return false;
    }

    let mut chars = value.chars();

    // First character must be lowercase letter
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_lowercase() {
        return false;
    }

    // Remaining characters: lowercase, digits, or underscore
    chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
}

// ═════════════════════════════════════════════════════════════════════════════
//  ERRORS
// ═════════════════════════════════════════════════════════════════════════════

#[error_code]
pub enum ErrorCode {
    #[msg(
        "Program ID is invalid: it must match the program account and be an upgradeable program"
    )]
    InvalidProgramId,
    #[msg("Program name must be snake_case ASCII and 1-50 characters long")]
    InvalidProgramName,
    #[msg("Description cannot be empty")]
    InvalidDescription,
    #[msg("Description exceeds 200 byte limit")]
    DescriptionTooLong,
    #[msg("Instruction count must be between 1 and 50")]
    InvalidInstructionCount,
    #[msg("Generator version cannot be empty")]
    InvalidGeneratorVersion,
    #[msg("Generator version exceeds 20 byte limit")]
    GeneratorVersionTooLong,
    #[msg("Overflow in deployment counter")]
    Overflow,
    #[msg("Unauthorized: only the creator can perform this action")]
    Unauthorized,
    // Append new codes at the end. Clients depend on the numbers of the existing ones.
    #[msg("The program data account does not belong to the program")]
    ProgramDataMismatch,
    #[msg("Signer is not the current upgrade authority of the program")]
    NotUpgradeAuthority,
    #[msg("Signer is already the creator of this entry")]
    AlreadyCreator,
    #[msg("Nothing to update: pass a description or an instruction count")]
    NothingToUpdate,
    #[msg("Text contains a control character or a bidirectional formatting character")]
    UnsafeCharacters,
}

// ═════════════════════════════════════════════════════════════════════════════
//  TESTS
// ═════════════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_program_names() {
        assert!(is_valid_program_name("my_program"));
        assert!(is_valid_program_name("program_v2"));
        assert!(is_valid_program_name("counter"));
        assert!(is_valid_program_name("voting_app_2024"));
    }

    #[test]
    fn test_invalid_program_names() {
        assert!(!is_valid_program_name("")); // empty
        assert!(!is_valid_program_name("My_Program")); // uppercase
        assert!(!is_valid_program_name("2_program")); // starts with digit
        assert!(!is_valid_program_name("my-program")); // hyphen not allowed
        assert!(!is_valid_program_name("my program")); // space not allowed
        assert!(!is_valid_program_name("_program")); // starts with underscore
    }

    #[test]
    fn test_unsafe_characters() {
        for c in [
            '\0', '\n', '\t', '\u{1b}', '\u{7f}', '\u{85}', '\u{061c}', '\u{200e}', '\u{200f}',
            '\u{202a}', '\u{202b}', '\u{202c}', '\u{202d}', '\u{202e}', '\u{2066}', '\u{2067}',
            '\u{2068}', '\u{2069}',
        ] {
            assert!(has_unsafe_characters(&format!("ab{c}cd")), "{c:?}");
        }
        // Right-to-left scripts and joined emoji are normal text.
        for ok in ["A counter", "עברית", "العربية", "日本語", "👩‍💻", "é"] {
            assert!(!has_unsafe_characters(ok), "{ok}");
        }
    }

    #[test]
    fn test_error_codes_keep_their_numbers() {
        assert_eq!(u32::from(ErrorCode::InvalidProgramId), 6000);
        assert_eq!(u32::from(ErrorCode::Unauthorized), 6008);
        assert_eq!(u32::from(ErrorCode::ProgramDataMismatch), 6009);
        assert_eq!(u32::from(ErrorCode::NotUpgradeAuthority), 6010);
    }

    #[test]
    fn test_program_entry_space() {
        let expected: usize = 32 + (4 + 50) + (4 + 200) + 1 + 32 + 8 + 8 + (4 + 20) + 8 + 1;

        assert_eq!(ProgramEntry::INIT_SPACE, expected);
        assert_eq!(8 + ProgramEntry::INIT_SPACE, 8 + expected);
    }

    #[test]
    fn test_instruction_count_bounds() {
        assert_eq!(MIN_INSTRUCTION_COUNT, 1);
        assert_eq!(MAX_INSTRUCTION_COUNT, 50);
        assert!(MIN_INSTRUCTION_COUNT <= MAX_INSTRUCTION_COUNT);
    }
}
