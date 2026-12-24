# Upgrade the devnet registry to the ownership check

This guide upgrades the registry program `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa` on devnet, so that only a program's upgrade authority can register it. [CONTRACT.md](CONTRACT.md) describes the new rules.

**Status: not deployed.** The new program ran only on a local validator. Nobody has sent it to devnet or mainnet.

## Before you start

**Merge this branch only when you are ready to upgrade.** People install the extension from `main` (README), so from the merge until the upgrade
nobody with a new copy can register a program. Their deploy still works, and the panel says why. Do the steps 1 to 6 on the branch, merge, and upgrade at once.

**Merge `fix/safety` to `main` first.** Until that branch is on `main`, the old workflow there upgrades devnet by itself after a push that touches
`programs/`, `idl/` or `tests/`. The workflow on this branch upgrades only when you start it by hand (Actions, "Registry program (build, deploy to devnet)", "Run workflow", branch `main`).

You need:

- Anchor 1.2.2 and Agave 4.1.2.
- The upgrade authority keypair. `docs/deployments.md` records it as `9K7gwEsQvuRAu7J5Rd6jo2VmhTPhtc8MZAv3D9fZWjG9`. This is the only key that must sign. It can also pay.
- Enough devnet SOL for the temporary buffer. Step 4 shows the amount.

The commands use these variables. Set `AUTHORITY` to the path of the upgrade authority keypair. Do not print the file.

```bash
export REGISTRY=HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa
export RPC=https://api.devnet.solana.com
export AUTHORITY=/path/to/upgrade-authority.json
```

## 1. Build and check the binary

Build from a clean checkout of the commit that you will release.

```bash
anchor build --program-name solanapilot_registry
```

Print the hash and the size.

```bash
sha256sum target/deploy/solanapilot_registry.so
```

```bash
stat -c %s target/deploy/solanapilot_registry.so
```

The build for this change is 243,448 bytes with this hash. Two builds in different directories gave the same hash.

```
5409e0029b7fd323e861835acdedcfbdab437ae17953d39517d7d6bdaa77d6d7
```

Compare your hash with the hash in the summary of the CI run for the same commit. If they differ, stop. Find out why, or deploy the `registry-program` artifact from that CI run.

Check that the binary is SBPF v3. Devnet refuses older versions. The command must print `3`.

```bash
od -An -t u4 -j 48 -N 4 target/deploy/solanapilot_registry.so
```

## 2. Check the IDL

The first command compares the build with the committed IDL. The second command compares the two committed copies.

```bash
node scripts/compare-built-idl.mjs target/idl/solanapilot_registry.json idl/solanapilot_registry.json "$REGISTRY"
```

```bash
npm run check:idl-sync
```

## 3. Save the current program

Keep this file. You need it for the rehearsal, and it is your record of what was live.

```bash
solana program dump "$REGISTRY" registry-before.so --url "$RPC" --keypair "$AUTHORITY"
```

Check its SBPF version.

```bash
od -An -t u4 -j 48 -N 4 registry-before.so
```

If the command prints `3`, you can use this file to roll back.

If it prints a lower number, devnet refuses to deploy this file again. Expect this result: the last recorded deployment is older than the devnet rule that allows only SBPF v3 (see [go-live.md](release/go-live.md)). Build a rollback binary from commit `9e8fe93`, which is the last commit before the ownership check. Use that binary as `registry-before.so` in the next steps.

## 4. Compare the size and the balance

Show the authority and the data length on devnet.

```bash
solana program show "$REGISTRY" --url "$RPC" --keypair "$AUTHORITY"
```

`Authority` must be the public key of your keypair.

```bash
solana-keygen pubkey "$AUTHORITY"
```

Compare `Data Length` with the size from step 1. `docs/deployments.md` records 254,888 bytes on devnet. If that is still true, the new binary fits and you do not extend the program.

If the new binary is larger, extend the program by the difference. This costs rent that you do not get back until the program is closed.

```bash
solana program extend "$REGISTRY" <new size minus Data Length> --url "$RPC" --keypair "$AUTHORITY"
```

`solana program deploy` in Agave 4.1.2 also extends the program on its own. The separate command shows you the cost first.

The upgrade writes the binary to a buffer account and returns that rent at the end. Your balance must cover the rent for the size from step 1 plus 45 bytes, and the fees.

```bash
solana rent 243493 --url "$RPC" --keypair "$AUTHORITY"
```

```bash
solana balance --url "$RPC" --keypair "$AUTHORITY"
```

## 5. Rehearse on a local validator

This script does not contact devnet. It starts its own validator, attacks the old program, upgrades it in place, repeats the attacks and rolls back.

```bash
node tests/upgrade-rehearsal.mjs registry-before.so target/deploy/solanapilot_registry.so
```

The last line must be `all checks ok`. The lines under `Old program` report that each attack was `accepted`. The lines under `Upgraded in place` report the error that refuses each attack.

Then run the registry tests.

```bash
anchor test --skip-build --validator legacy
```

If `anchor test` cannot start its validator, start `solana-test-validator` yourself with `--upgradeable-program`. Set `ANCHOR_PROVIDER_URL` and `ANCHOR_WALLET`, and then run Vitest directly.

```bash
npx vitest run --config tests/vitest.config.ts
```

## 6. Prepare the client release

Old and new clients do not work with both programs.

| | Old program | New program |
|---|---|---|
| Old client reads entries | Works | Works |
| Old client closes an entry | Works | Works |
| Old client registers | Works | Fails with `InvalidProgramExecutable` |
| Old client updates or logs a deployment | Works | Fails with `AccountNotEnoughKeys` |
| New client registers | Fails | Works |
| New client reclaims | Fails | Works |
| New client logs a deployment | Not tested | Works |

A failed call changes nothing in the registry.

Release in this order:

1. Raise `version` in `package.json`, so that people can tell the new extension from the old one. Get the extension and the explorer ready, but do not publish them. A merge to `main` publishes the source, and also the explorer if your host deploys `main` by itself.
2. Upgrade the program (step 7) and check it (step 8).
3. Publish the extension at once. Registration fails for users of the old extension until they update. The new extension says so when the registry is still the old one.
4. Publish the explorer. It only reads the registry, and the account layout is the same, so the old explorer keeps working.

## 7. Upgrade the program

Choose one way.

**With GitHub Actions.** Merge to `main`, then start the workflow by hand. It builds, tests, extends the program if needed, upgrades it and compares the bytes on devnet with the build. The key must be a secret of the environment `devnet` (see [go-live.md](release/go-live.md)).

**By hand.** First check that the address is really devnet. The command must print `EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG`. If it prints anything else, stop.

```bash
solana genesis-hash --url "$RPC" --keypair "$AUTHORITY"
```

Then upgrade.

```bash
solana program deploy target/deploy/solanapilot_registry.so --program-id "$REGISTRY" --upgrade-authority "$AUTHORITY" --keypair "$AUTHORITY" --url "$RPC"
```

If the command fails halfway, the buffer still holds your SOL. This command closes **all** buffers of this authority and returns the SOL.

```bash
solana program close --buffers --url "$RPC" --keypair "$AUTHORITY"
```

## 8. Check the result

Download the program from devnet.

```bash
solana program dump "$REGISTRY" registry-after.so --url "$RPC" --keypair "$AUTHORITY"
```

Compare it with your build. The file from devnet can have extra zero bytes at the end, so compare only the length of the build. No output means that the bytes are equal.

```bash
cmp -n "$(stat -c %s target/deploy/solanapilot_registry.so)" target/deploy/solanapilot_registry.so registry-after.so
```

Then do these checks:

1. Open the explorer. The old entries must still be there.
2. Register a test program with the new extension.
3. Add a row to `docs/deployments.md` with the date, slot, size and transaction signature.
4. Remove the "not on devnet yet" note from `docs/CONTRACT.md` and update the status in this guide.

## What happens to old entries

The upgrade does not change any entry. Entries that someone registered without owning the program stay in the registry.

- If the program has an upgrade authority, that authority can take over the entry with `reclaim_program_entry`.
- If the program is immutable or closed, or if the address is not a program, nobody can take over the entry. Only its creator can close it. The explorer says on the program's page when the person who registered it does not control it.

## Roll back

A rollback deploys the old binary to the same address. The same key signs.

```bash
solana program deploy registry-before.so --program-id "$REGISTRY" --upgrade-authority "$AUTHORITY" --keypair "$AUTHORITY" --url "$RPC"
```

Know this before you roll back:

- All entries stay readable, including new and reclaimed entries. The rehearsal checks this.
- **Anyone can register any program again.** Entries made during the rollback are not proof of ownership.
- The new extension cannot register while the old program is live. Publish the previous extension version again.
- Starting the workflow on `main` upgrades devnet again. Revert the program change on `main` too.
