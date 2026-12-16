import type { GuideSection } from "@/app/[locale]/developers/migrate-to-solana/components/migration-guide-blocks";

const MIGRATE = "/developers/migrate-to-solana";

export const NEXT_GUIDE_URL = `${MIGRATE}/starknet`;

export const RESOURCE_CARD_URLS = [
  "/developers/docs/core/programs/precompiles",
  "/developers/docs/core/programs/syscall-reference",
  "/developers/docs/frontend/messages-and-auth",
] as const;

const ANCHOR_ED25519_CHECK = `use solana_instructions_sysvar::get_instruction_relative;
use solana_sdk_ids::ed25519_program;

// Replaces an is_valid_signature check.
// The runtime already verified the Ed25519 instruction placed right before
// this one. Here the program checks what it verified.
pub fn require_ed25519_signature(
    instructions_sysvar: &AccountInfo,
    expected_signer: &Pubkey,
    expected_message: &[u8],
) -> Result<()> {
    let ix = get_instruction_relative(-1, instructions_sysvar)
        .map_err(|_| SignatureError::MissingSignatureInstruction)?;
    require_keys_eq!(ix.program_id, ed25519_program::ID, SignatureError::MissingSignatureInstruction);

    let data = &ix.data;
    // [num_signatures: u8, padding: u8, offsets: 7 x u16]
    require!(data.len() >= 16, SignatureError::MalformedSignatureInstruction);
    require!(data[0] == 1, SignatureError::MalformedSignatureInstruction);
    let read_u16 = |at: usize| u16::from_le_bytes([data[at], data[at + 1]]);
    let signature_offset = read_u16(2) as usize;
    let signature_ix = read_u16(4);
    let pubkey_offset = read_u16(6) as usize;
    let pubkey_ix = read_u16(8);
    let message_offset = read_u16(10) as usize;
    let message_size = read_u16(12) as usize;
    let message_ix = read_u16(14);

    // Every offset must point into the Ed25519 instruction itself. Otherwise a
    // caller could make it verify bytes taken from another instruction.
    require!(
        signature_ix == u16::MAX && pubkey_ix == u16::MAX && message_ix == u16::MAX,
        SignatureError::MalformedSignatureInstruction
    );
    data.get(signature_offset..signature_offset + 64)
        .ok_or(SignatureError::MalformedSignatureInstruction)?;
    let pubkey = data
        .get(pubkey_offset..pubkey_offset + 32)
        .ok_or(SignatureError::MalformedSignatureInstruction)?;
    let message = data
        .get(message_offset..message_offset + message_size)
        .ok_or(SignatureError::MalformedSignatureInstruction)?;

    require!(pubkey == expected_signer.as_ref(), SignatureError::WrongSigner);
    require!(message == expected_message, SignatureError::WrongMessage);
    Ok(())
}`;

const ANCHOR_PERMIT = `pub const MESSAGE_DOMAIN: &[u8] = b"my_program:permit:v1";

// The bytes the owner signs. They bind the program, the account the permit
// acts on, the recipient, the amount, a nonce, and an expiry.
pub fn permit_message(
    account: &Pubkey,
    recipient: &Pubkey,
    amount: u64,
    nonce: u64,
    expiry: i64,
) -> Vec<u8> {
    [
        MESSAGE_DOMAIN,
        crate::ID.as_ref(),
        account.as_ref(),
        recipient.as_ref(),
        &amount.to_le_bytes(),
        &nonce.to_le_bytes(),
        &expiry.to_le_bytes(),
    ]
    .concat()
}

#[derive(Accounts)]
#[instruction(owner: Pubkey, nonce: u64)]
pub struct ExecutePermit<'info> {
    // Submits the transaction and pays the fee and rent
    #[account(mut)]
    pub relayer: Signer<'info>,

    // Blocks replay: init fails if this owner already used this nonce
    #[account(
        init,
        payer = relayer,
        space = 8,
        seeds = [b"nonce", owner.as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub used_nonce: Account<'info, UsedNonce>,

    // The account the permit acts on. Its stored owner must be the signer.
    #[account(mut, constraint = vault.owner == owner @ SignatureError::WrongSigner)]
    pub vault: Account<'info, Vault>,

    /// CHECK: checked by address and read with instruction introspection
    #[account(address = solana_sdk_ids::sysvar::instructions::ID)]
    pub instructions: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
    // The other accounts the permit uses follow
}

// An empty account. Its existence marks the nonce as used.
#[account]
pub struct UsedNonce {}

// In the handler
require!(Clock::get()?.unix_timestamp <= expiry, SignatureError::Expired);
let message = permit_message(&ctx.accounts.vault.key(), &recipient, amount, nonce, expiry);
require_ed25519_signature(&ctx.accounts.instructions.to_account_info(), &owner, &message)?;`;

const KIT_ED25519_INSTRUCTION = `const ED25519_PROGRAM = address("Ed25519SigVerify111111111111111111111111111");

// [count = 1, padding] [7 x u16 offsets] [public key] [signature] [message]
function ed25519Instruction(
  publicKey: Uint8Array,
  signature: Uint8Array,
  message: Uint8Array,
): Instruction {
  const HEADER = 16;
  const THIS_INSTRUCTION = 0xffff;
  const data = new Uint8Array(HEADER + 32 + 64 + message.length);
  const view = new DataView(data.buffer);
  data[0] = 1;
  [
    HEADER + 32, // signature offset
    THIS_INSTRUCTION,
    HEADER, // public key offset
    THIS_INSTRUCTION,
    HEADER + 96, // message offset
    message.length,
    THIS_INSTRUCTION,
  ].forEach((value, i) => view.setUint16(2 + i * 2, value, true));
  data.set(publicKey, HEADER);
  data.set(signature, HEADER + 32);
  data.set(message, HEADER + 96);
  return { programAddress: ED25519_PROGRAM, accounts: [], data };
}

// The owner signs the same bytes as permit_message, once and offline
const signature = new Uint8Array(await signBytes(owner.keyPair.privateKey, message));

// Later, a relayer submits both instructions and pays the fee
const ownerKey = new Uint8Array(getAddressEncoder().encode(owner.address));
await client.sendTransaction([
  ed25519Instruction(ownerKey, signature, message),
  executePermitInstruction,
]);`;

// Copy lives in the i18n catalog under
// `developers-chain-migration-starknet-cryptography.sections.<id>.<key>`.
export const CRYPTOGRAPHY_SECTIONS: readonly GuideSection[] = [
  {
    id: "at-a-glance",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "table", key: "map" },
    ],
  },
  {
    id: "signing-model",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "compare", key: "compare" },
      { type: "callout", key: "wallets" },
    ],
  },
  {
    id: "verify-in-program",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "flow", key: "flow" },
      { type: "table", key: "precompiles" },
      { type: "callout", key: "checks", tone: "warning" },
      { type: "prose", key: "program" },
      { type: "code", language: "rust", code: ANCHOR_ED25519_CHECK },
      { type: "prose", key: "replay" },
      { type: "code", language: "rust", code: ANCHOR_PERMIT },
      { type: "prose", key: "client" },
      { type: "code", language: "typescript", code: KIT_ED25519_INSTRUCTION },
      { type: "callout", key: "testing" },
    ],
  },
  {
    id: "messages",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "compare", key: "compare" },
    ],
  },
  {
    id: "starknet-signatures",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "callout", key: "attest" },
    ],
  },
  {
    id: "hashes",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "table", key: "map" },
      { type: "callout", key: "recompute", tone: "warning" },
    ],
  },
  {
    id: "curves",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "table", key: "map" },
    ],
  },
  {
    id: "checklist",
    blocks: [
      { type: "prose", key: "intro" },
      { type: "checklist", key: "checks" },
    ],
  },
  {
    id: "next-steps",
    blocks: [
      {
        type: "cards",
        key: "cards",
        urls: [
          `${MIGRATE}/starknet`,
          `${MIGRATE}/starknet/privacy`,
          `${MIGRATE}/eip712`,
        ],
      },
    ],
  },
];
