# Kinetic Coach — Firestore Security Specification

## 1. Data Invariants
1. **Strict Owner Isolation**: Every user's profile, assessments, plans, workout logs, and notifications live under `/users/{userId}/...` and are readable/writable strictly by `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **PII Separation**: Email and display profile live exclusively under `/users/{userId}/private/profile`; no public or cross-user read rules exist.
3. **Immutable Ownership & Creation Time**: `userId` and `createdAt` can never be mutated on update.
4. **Temporal Integrity**: `createdAt` and `updatedAt` must equal server `request.time`.
5. **Bounded Sizes & Strict Keys**: Every string and array enforces explicit max size caps, and `create` enforces exact required/allowed keys (`hasAll` + `hasOnly`). `update` enforces `affectedKeys().hasOnly(...)`.
6. **Valid Path IDs**: Single-document operations validate IDs against `^[a-zA-Z0-9_\-]+$` (length <= 128).
7. **No Blanket List Reads**: Every `allow list` validates both `isOwner(userId)` and `resource.data.userId == request.auth.uid`.

## 2. Adversarial Test Matrix (All must return PERMISSION_DENIED)
1. Unauthenticated read of `/users/alice/private/profile`.
2. Cross-user read: `bob` reading `/users/alice/plans/plan-1`.
3. Unverified email write: `alice` (`email_verified: false`) writing `/users/alice/private/profile`.
4. Identity spoofing: `alice` creating `/users/alice/workouts/w1` with `userId: "bob"`.
5. Shadow field injection: `alice` adding `isAdmin: true` on `/users/alice/private/profile` create or update.
6. Path ID poisoning: `alice` creating `/users/alice/plans/<200-char string>`.
7. Oversized string DoS: `alice` setting `displayName` to 500 characters.
8. Unbounded array DoS: `alice` setting `activeGoals` with 20 elements (max 8).
9. Timestamp spoofing: `alice` setting `updatedAt` to a client-chosen past timestamp instead of `serverTimestamp()`.
10. Immutable owner hijack: `alice` updating `userId` on an existing `TrainingPlan`.
11. Status enum bypass: `alice` writing `status: "hacked"` on a `TrainingPlan`.
12. Cross-user list query: `bob` listing `/users/alice/workouts`.
