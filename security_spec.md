# Security Specification — JARVIS Cloud Vault (`firestore.rules`)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every `/users/{userId}` document and every subcollection document (`/vaultShards/{shardId}`, `/trades/{tradeId}`, `/paperPositions/{positionId}`, `/dossiers/{symbolKey}`) is strictly owned by `request.auth.uid == userId`, with `ownerId == request.auth.uid` verified on creation and immutable across updates.
2. **Verified Email Requirement**: Unverified tokens (`email_verified != true`) and unauthenticated callers receive `PERMISSION_DENIED` on all reads and writes.
3. **Zero PII Exposure & Bounded List Safety**: `/users/{userId}` avoids storing email/phone PII and sets `allow list: if false` on `/users` and `/vaultShards`. Subcollections (`/trades`, `/paperPositions`, `/dossiers`) allow owner-filtered list queries only (`resource.data.ownerId == request.auth.uid`) and client queries must enforce `where('ownerId', '==', uid)` and `limit(<= 250)`.
4. **Master Gate Sync**: Single-document `get` and all subcollection writes (`create`/`update`) validate the parent `/users/{userId}` document exists and is owned by `request.auth.uid` (or created atomically via `existsAfter` / `getAfter` during batch initialization), while owner-scoped `list` queries enforce the bound `{userId}` path wildcard and `resource.data.ownerId == request.auth.uid` without redundant parent lookups.
5. **Immutable Audit Timestamps**: `createdAt` must equal `request.time` at creation and remain immutable forever; `updatedAt` must equal `request.time` on every write.
6. **Strict Key & Size Bounds**: Unknown ("shadow") keys are rejected via `hasOnly()`; strings, maps, and IDs have explicit size/regex constraints preventing Denial-of-Wallet payloads.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated `get` on `/users/uid1/vaultShards/workspaces` or `/users/uid1/trades/t1` -> DENIED.
2. Authenticated user `uid2` reading `/users/uid1/vaultShards/workspaces` or listing `/users/uid1/trades` -> DENIED.
3. Authenticated user with `email_verified: false` creating `/users/uid1` -> DENIED.
4. Creating `/users/uid1/trades/t1` with mismatched `ownerId: "uid2"` -> DENIED.
5. Creating `/users/uid1/paperPositions/p1` with injected shadow field `{ role: "admin" }` -> DENIED.
6. Creating any document with 2KB invalid document ID or invalid characters -> DENIED.
7. Creating `/users/uid1/dossiers/US100` with forged `createdAt` instead of `request.time` -> DENIED.
8. Updating `/users/uid1/trades/t1` to mutate immutable `ownerId`, `workspaceId`, or `createdAt` -> DENIED.
9. Updating `/users/uid1/paperPositions/p1` with `status: "FORGED"` or shadow field `{ hack: true }` -> DENIED.
10. Creating `/users/uid1/vaultShards/workspaces` or `/users/uid1/trades/t1` when parent `/users/uid1` does not exist -> DENIED.
11. Creating a `vaultShards` document with `shardType` outside `['WORKSPACES', 'DOSSIERS', 'HUB_AND_MEMORY']` -> DENIED.
12. Unscoped `list` across `/users` or `/users/uid1/vaultShards` -> DENIED (`allow list: if false`).
