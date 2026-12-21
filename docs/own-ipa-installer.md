# Personal IPA installer

`/installer` lets an authenticated account upload its own already-signed IPA and prepare an iOS OTA link. It does not sign, modify or execute the uploaded package. Real primary `Payload/<app>.app/Info.plist` metadata is read by the bounded ZIP/plist reader before a link can be issued. This is metadata inspection, not proof of certificate validity, licence or installation success. The existing catalog/customer/owner delivery pipelines are unchanged.

## Deployment and limits

Enable `TAPLI_PERSONAL_INSTALL_ENABLED=true` only on the existing single-instance Node web service. It also requires the existing `TAPLI_AUTH_ENABLED`, `TAPLI_SUPABASE_URL`, `TAPLI_SUPABASE_PUBLISHABLE_KEY` and exact canonical HTTPS `TAPLI_PUBLIC_ORIGIN` configuration. When signup is closed, only the existing `TAPLI_AUTH_PILOT_USER_ID` account can use upload management. Authentication reuses the HttpOnly buyer cookie and verifies the user through Supabase Auth; the browser never supplies an owner identifier.

The default spool is the private `tapli-private-installer` directory under the OS temporary directory, outside the web root and repository. `TAPLI_INSTALLER_DIRECTORY` can select another private ephemeral directory. Public-directory, working-directory and filesystem-root destinations are rejected. Directories are created with mode0700 and generated files with mode0600. No uploaded IPA, access token or state JSON belongs in Git.

- Maximum IPA: 1,000,000,000 bytes.
- Upload: exact sequential chunks of 8MiB, except the final smaller chunk.
- Reservations: at most2,000,000,000 bytes and32 active uploads globally, one per account.
- Admission also checks actual free disk space, outstanding reservations and256MiB headroom. There is no assumption about a fixed Render ephemeral disk capacity.
- At most8 staged chunk streams may run concurrently, each bounded by90seconds and8MiB. Slow streams do not hold the global state/quota lock. Same-upload concurrent chunks are rejected. Metadata/control JSON is limited to2KiB with a10second read deadline.
- File access: at most60minutes from reservation. The deadline does not slide when a ticket is renewed.
- Manifest/package bearer tickets: at most15minutes and never beyond file expiry. Re-preparing replaces and revokes that file's prior ticket. Manifest and package scopes use distinct credentials.

This is temporary storage for a test service. A Render restart, deployment or free-service spin-down can remove files at any time. The UI instructs the user to upload again. Expired files deny all new access; physical cleanup runs lazily on the next installer operation. Explicit deletion revokes future requests and removes the server copy. As with ordinary streamed downloads, a response whose descriptor was already opened may finish after deletion or expiry. Do not promise recall of bytes already delivered.

The process-global locks and single local filesystem intentionally target **one Node process on one service instance**. Do not scale this implementation horizontally or use multiple Node workers sharing the spool. Move state, reservations and packages to shared durable storage before enabling that deployment model. Do not put this directory on a public static path.

## HTTP contract

All responses use `private, no-store`, no-referrer and noindex headers. Mutations require the exact configured Origin in addition to verified authentication. There is no anonymous upload, arbitrary remote-file fetch or service-role key in the browser.

`GET /api/installer` returns availability, authentication, public size/chunk/retention limits and only the current account's upload. Anonymous callers receive availability without any upload identity. A current upload includes `id` (32 lowercase hex characters), filename, size, received bytes, status, file `expiresAt`, and real metadata after preparation. A ready active link additionally includes `installUrl` and `ticketExpiresAt`.

`POST /api/installer` accepts `{fileName,size,accepted:true,termsVersion:"2026-12-11"}` and returns201 `{upload}`. Consent version/time is recorded in that upload's private ephemeral state. An existing upload returns409 `UPLOAD_EXISTS`; replacement requires explicit `replace:true`, or the user can first delete the old file. The state record is not a permanent legal consent ledger.

`PUT /api/installer/<id>` accepts `application/octet-stream`, exact `Upload-Offset` and the next complete chunk. Content-Length, if present, must match. A generated temporary chunk is streamed to disk without changing committed file state, then appended under a short serialized commit. Short, oversized, failed or timed-out streams discard staging and cannot advance the accepted offset.

`POST /api/installer/<id>` accepts an empty JSON object. It requires the complete file, reads actual metadata once, and issues or renews the installation link. `DELETE /api/installer/<id>` revokes/deletes the account's file. Cross-account/unknown/expired identifiers are indistinguishable404s.

`GET|HEAD /api/installer/manifest.plist?ticket=...` and `GET|HEAD /api/installer/package.ipa?ticket=...` intentionally use short-lived bearer credentials so iOS can fetch without a browser cookie. Tickets cannot cross scopes. The package supports full streaming and one HTTP byte range, including suffix ranges; malformed/multiple ranges return416. Filesystem paths and original storage names are never emitted in manifests. Stream cancellation closes the open descriptor.

A bearer URL can be shared until its expiry. Already downloaded IPA files can also be copied, and a non-device-bound signing profile may permit installation elsewhere. This implementation does not claim device binding or total copy prevention.

## Verification

Run `node scripts/test-personal-installer.mjs` for12 protocol/security cases covering multi-chunk upload, file permissions, account isolation, input/consent validation, quota reservations, partial/disconnected rollback, concurrent transfers, timeouts, delete during upload, renewal/revocation/expiry, invalid metadata rejection, strict manifest endpoints, HTTP Auth/Origin/pilot controls, no-store responses, real manifest and package HEAD/range handlers, and cancelled-stream descriptor closure on Linux. Metadata parsing has its own fixture tests. No production authentication bypass exists for tests.
