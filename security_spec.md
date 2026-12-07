# Firestore Security Specification (Phase 0: Payload-First Security TDD)

## 1. Data Invariants
1. A `players/{playerId}` document can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == playerId`.
2. PII (`email`, `telegramId`) is strictly isolated in `/players/{playerId}/private/{docId}` and never readable or listable by non-owners.
3. A `/players/{playerId}/journal/{entryId}` entry must belong to an existing parent `players/{playerId}` document, must match `ownerId == request.auth.uid == playerId`, and once `status == 'completed'`, it reaches terminal locking and cannot be modified.
4. All document IDs (`playerId`, `entryId`, `docId`) must match `^[a-zA-Z0-9_\-]+$` with length <= 128.
5. All timestamps (`createdAt`, `updatedAt`) must strictly equal `request.time`; `createdAt`, `uid`, and `ownerId` are immutable after creation.
6. Every `create` uses `hasAll(...) && hasOnly(...)` and every `update` uses `affectedKeys().hasOnly(...)` inside an action branch preceded by `isValid[Entity](incoming())`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read/write to `/players/user1` -> `PERMISSION_DENIED`.
2. Spoofed `uid` on create: `/players/user1` with `{ uid: "attacker" }` -> `PERMISSION_DENIED`.
3. Shadow field injection: `/players/user1` create with extra `{ isAdmin: true }` -> `PERMISSION_DENIED`.
4. Unverified email write: `request.auth.token.email_verified == false` -> `PERMISSION_DENIED`.
5. ID poisoning: `/players/..%2Fadmin` or 200-char ID -> `PERMISSION_DENIED`.
6. Client-forged timestamp: `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> `PERMISSION_DENIED`.
7. Cross-user PII read: User B tries `get /players/userA/private/info` -> `PERMISSION_DENIED`.
8. Blanket collection list scraping: `list /players` or `list /players/userA/journal` by User B -> `PERMISSION_DENIED`.
9. Orphaned journal write: `create /players/user1/journal/j1` before parent `/players/user1` exists -> `PERMISSION_DENIED`.
10. Terminal state bypass: `update /players/user1/journal/j1` after `status == 'completed'` -> `PERMISSION_DENIED`.
11. Immutable field mutation: `update /players/user1` changing `createdAt` or `uid` -> `PERMISSION_DENIED`.
12. Value poisoning: `update /players/user1` setting `heroName` to a 500-char string or `level` to `-5` -> `PERMISSION_DENIED`.
