# SolanaPilot Registry Deployments

## Devnet Deployments

| Date (UTC) | Cluster | Program ID | Slot | ProgramData Address | Authority | Binary Size | Balance |
|---|---|---|---|---|---|---|---|
| 2026-11-06 12:25 | devnet | `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa` | 519298165 | `DiKXHizs3T4DDfM4zYYDeW4coq27RP3cntv5VeZRJBe7` | `9K7gwEsQvuRAu7J5Rd6jo2VmhTPhtc8MZAv3D9fZWjG9` | 254,888 bytes | 1.29570988 SOL |
| 2026-12-09 21:12 | devnet | `HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa` | 531314355 | `DiKXHizs3T4DDfM4zYYDeW4coq27RP3cntv5VeZRJBe7` | `9K7gwEsQvuRAu7J5Rd6jo2VmhTPhtc8MZAv3D9fZWjG9` | 174,824 bytes in 254,888 bytes of space | not recorded |

The row of 2026-12-09 comes from the log of GitHub run 48404756363. It upgraded the program to SBPF v3, sha256 `d356dbe54d0295cc2c3de133276792497f0908e0f405c7b3740c0d6b097a83c7`,
signature `3xVZ36EGqU2UaW3j4PiZoCXDhaHGeBvAaqamJtsVwPtvqTbbgxqFSg88QchQyZSCECaStGsiA2rkgQFTbSePT5Me`.

### Program Verification Output of 2026-11-06 (`solana program show`)

```
Program Id: HsgU4dZEKDmWbSufhdA6zJrdz6RJDaSzrN5VQToCDpXa
Owner: BPFLoaderUpgradeab1e11111111111111111111111
ProgramData Address: DiKXHizs3T4DDfM4zYYDeW4coq27RP3cntv5VeZRJBe7
Authority: 9K7gwEsQvuRAu7J5Rd6jo2VmhTPhtc8MZAv3D9fZWjG9
Last Deployed In Slot: 519298165
Data Length: 254888 (0x3e3a8) bytes
Balance: 1.29570988 SOL
```
