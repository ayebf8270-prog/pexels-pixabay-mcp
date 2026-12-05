# Security Specification — Football Intelligence Firestore Rules

## 1. Data Invariants
1. All user preferences, saved predictions, and team watchlists are strictly scoped under `/users/{userId}/...` where `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. Every document ID (`userId`, `predictionId`, `teamId`) must satisfy `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
3. `SavedPrediction` probabilities (`homeWinProb`, `drawProb`, `awayWinProb`) must each lie in `[0, 1]` and sum to `[0.98, 1.02]` to guarantee probability conservation.
4. `SavedPrediction.status` transitions strictly from `'pending'` to `'evaluated'` (terminal state lock: once `'evaluated'`, outcome and historical probabilities cannot be altered by non-admin clients).
5. `createdAt` and `userId` and `matchId` are immutable after creation.

## 2. The Dirty Dozen Adversarial Payloads (Must All Be Rejected)
1. Unauthenticated read/write to `/users/u1` -> PERMISSION_DENIED.
2. Unverified email (`email_verified: false`) attempting write -> PERMISSION_DENIED.
3. Cross-user read (`uid: u2` reading `/users/u1/savedPredictions/p1`) -> PERMISSION_DENIED.
4. Cross-user write (`uid: u2` writing `/users/u1` with `uid: "u1"`) -> PERMISSION_DENIED.
5. Identity spoofing (`uid: u1` writing `userId: "u2"` inside `/users/u1/savedPredictions/p1`) -> PERMISSION_DENIED.
6. Shadow/ghost field injection (`{ ..., isAdmin: true }`) -> PERMISSION_DENIED (`keys().hasOnly(...)`).
7. Poisoned oversized document ID (`"a".repeat(200)`) -> PERMISSION_DENIED (`isValidId`).
8. Invalid probability sum (`homeWinProb: 0.9, drawProb: 0.9, awayWinProb: 0.9`) -> PERMISSION_DENIED.
9. Updating immutable `createdAt` or `matchId` on an existing prediction -> PERMISSION_DENIED.
10. Mutating a terminal `'evaluated'` prediction back to `'pending'` -> PERMISSION_DENIED.
11. Collection-level list query without owner path matching -> PERMISSION_DENIED.
12. Writing to `/test/connection` probe document -> PERMISSION_DENIED.
