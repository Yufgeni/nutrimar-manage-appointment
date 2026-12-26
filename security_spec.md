# NutriVela Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Zero-Trust Default Deny**: Every unmapped path is denied (`match /{document=**} { allow read, write: if false; }`).
2. **PII Isolation**: User profiles (`users/{userId}`), appointments, payments, policy events, and email notification logs are strictly readable only by the owning authenticated user (`request.auth.uid`) or a verified clinic administrator (`isAdmin()`).
3. **Zero Double-Booking Atomicity**: Creating an appointment at `date + time` requires atomically creating `/slots/{YYYY-MM-DD_HH-mm}` in the same batch (`existsAfter` verified). Existing slots cannot be overwritten by another patient.
4. **Role Escalation Prevention**: Non-admin users cannot create a profile with `role == 'admin'`, cannot modify their `role` field, and cannot write to `/admins/{adminId}`.
5. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
6. **Terminal State Locking**: Once an appointment enters `completed`, `cancelled`, `no_show`, or `auto_cancelled`, patients can no longer update it.
7. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on creation and remain immutable on update; `updatedAt` must equal `request.time` on update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Role Self-Elevation on Signup**: Patient creates `/users/{uid}` with `role: "admin"`. Expected: `PERMISSION_DENIED`.
2. **Shadow Field Injection on Profile Update**: Patient updates `/users/{uid}` adding ghost key `isSuperAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Cross-Patient PII Read**: Patient B reads `/users/patientA`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Spoofing**: Unverified token with admin email attempts to read `/users`. Expected: `PERMISSION_DENIED`.
5. **Appointment Identity Spoofing**: Patient B creates `/appointments/{id}` with `patientId: "patientA"`. Expected: `PERMISSION_DENIED`.
6. **Orphaned Appointment Without Slot Lock**: Patient creates `/appointments/{id}` without atomically locking `/slots/{slotId}`. Expected: `PERMISSION_DENIED`.
7. **Double-Booking Slot Hijack**: Patient B attempts to update or delete Patient A's `/slots/2026-12-28_10-00`. Expected: `PERMISSION_DENIED`.
8. **Terminal State Tampering**: Patient attempts to revert an `auto_cancelled` appointment back to `scheduled`. Expected: `PERMISSION_DENIED`.
9. **Payment Amount Manipulation**: Patient attempts to update `/payments/{paymentId}` to change `amountMxn` or `status`. Expected: `PERMISSION_DENIED`.
10. **ID Poisoning / Denial of Wallet**: Attacker creates `/appointments/<200-char-junk>` or injects 50KB `notes`. Expected: `PERMISSION_DENIED`.
11. **Backdated Timestamp Forgery**: Patient creates appointment with `createdAt` set to a client-chosen past date instead of `request.time`. Expected: `PERMISSION_DENIED`.
12. **Blanket Query Scraping**: Patient B runs `list` on `/appointments` without filtering to `patientId == request.auth.uid`. Expected: `PERMISSION_DENIED`.
