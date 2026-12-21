# PlayNova Security Specification (Payload-First TDD)

## 1. Data Invariants
1. A `PublishedApp` document cannot be created without a verified (non-anonymous) Google account (`request.auth.token.email_verified == true`), and `developerId` must equal `request.auth.uid`.
2. `UserProfile` documents contain PII (`email`, `supportEmail`) and are strictly readable and writable only by the owning `request.auth.uid`. No `list` query is permitted on `/users`.
3. Every `AppScreenshot` and `AppVersion` document must belong to an existing parent `/apps/{appId}` owned by `request.auth.uid` (Master Gate).
4. Public visitors and guests can read/list only `/apps` where `status == 'published'`. Draft apps are strictly private to their `developerId`.
5. Visitors can increment `installCount` by exactly `+1` and adjust `ratingSum`/`ratingCount` only within strict bounds (`0 <= deltaCount <= 1`, `0 <= deltaSum <= 5`) without touching any other field.
6. `AppReview` documents are keyed by `reviewId == request.auth.uid` (one review per user per app). Only the review author may create/update/delete their review content; only the parent app's `developerId` may update `developerReply`.
7. `InstalledApp` and `WishlistItem` subcollections under `/users/{userId}` are strictly private to `userId == request.auth.uid`.
8. All `createdAt` and `updatedAt` fields must match server `request.time`; `createdAt`, `developerId`, `appId`, and `userId` are immutable after creation.

## 2. Dirty Dozen Adversarial Payloads (Must All Return `PERMISSION_DENIED`)
1. **Identity Spoofing on App Publish**: Create `/apps/app1` with `developerId: "other-uid"`.
2. **Anonymous Guest Publishing**: Guest (anonymous) user attempts to create `/apps/app1`.
3. **Shadow Field Injection**: Create `/apps/app1` with extra ghost field `isVerified: true`.
4. **PII Leak Attempt**: User B executes `get` on `/users/userA`.
5. **Blanket User Scraping**: Any user executes `list` on `/users`.
6. **Draft Snooping**: Visitor attempts to `list` `/apps` where `status == 'draft'`.
7. **Unauthorized App Hijack**: Non-owner updates `versionCode` or `apkDownloadUrl` on `/apps/app1`.
8. **Install Count Poisoning**: Visitor updates `installCount` by `+9999` instead of `+1`.
9. **Rating Value Poisoning**: Visitor submits `rating: 99` in `/apps/app1/reviews/{uid}`.
10. **ID Poisoning**: Create document with 1KB junk ID failing `^[a-zA-Z0-9_\-]+$`.
11. **Timestamp Forgery**: Create `/apps/app1` with client-forged `createdAt` != `request.time`.
12. **Screenshot Orphan / Oversize**: Create `/apps/nonexistent/screenshots/s1` or inject a `>240KB` string in `imageDataUrl`.
