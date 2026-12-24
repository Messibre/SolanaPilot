//! Test fixture that stands in for a multisig: anyone can make it forward an instruction, and it
//! signs with its own PDA `[b"authority"]`. Never deploy it to a public cluster.

use solana_account_info::AccountInfo;
use solana_cpi::invoke_signed;
use solana_instruction::{AccountMeta, Instruction};
use solana_program_entrypoint::{entrypoint, ProgramResult};
use solana_program_error::ProgramError;
use solana_pubkey::Pubkey;

entrypoint!(process_instruction);

/// `accounts[0]` is the program to call. The other accounts and `data` are forwarded unchanged.
fn process_instruction(
    program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    let (target, forwarded) = accounts
        .split_first()
        .ok_or(ProgramError::NotEnoughAccountKeys)?;
    let (authority, bump) = Pubkey::find_program_address(&[b"authority"], program_id);

    let metas = forwarded
        .iter()
        .map(|a| AccountMeta {
            pubkey: *a.key,
            is_signer: a.is_signer || *a.key == authority,
            is_writable: a.is_writable,
        })
        .collect();

    invoke_signed(
        &Instruction {
            program_id: *target.key,
            accounts: metas,
            data: data.to_vec(),
        },
        accounts,
        &[&[b"authority", &[bump]]],
    )
}
