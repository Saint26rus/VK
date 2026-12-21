# Tapli update 6: account test download

The independent pilot does not create an order or app entitlement. The database
allowlist is private, expires automatically and is queried only by the
service role after remote authentication. A fixed harmless 85-byte text file
is read from the configured Drive folder, checked for MIME type, size and
SHA-256, then returned through the account API without a Drive URL.

Rollout: apply account-download-pilot.sql; privately authorize only the test
account and fixture; deploy tapli-trial; enable TAPLI_TEST_DOWNLOAD_ENABLED
on Render only after CI passes. Keep TAPLI_TRIAL_ENABLED and database
trial_settings.enabled false. Do not mark the fixture as an approved app.

Check on iPhone: sign in, download tapli-test.txt, verify the file appears
in Files; reload account and confirm no orders or free claim are created.
Unauthenticated and unauthorized accounts must not see the link or receive
the file. The pilot deliberately does not support Range (85 bytes only).
To stop, disable the Render switch and expire the allowlist entry.

This test cannot validate an IPA signature, distribution permission,
installation, or large-file reliability.
