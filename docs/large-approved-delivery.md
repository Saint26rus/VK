# Large approved package delivery

The approved-delivery Edge Function now validates complete and partial HTTP responses from the existing pinned-revision Drive reader, then streams bounded chunks without buffering the complete package. Tests exercise a synthetic 1 GiB response, correct and incorrect byte ranges, truncated and oversized bodies, and cancellation.

This does not change authorizations, signature requirements, distribution approvals, the RUTUBE-only owner pilot, or payment settings. The existing production path remains disabled unless explicitly configured and each artifact is approved. The server verifies immutable revision and SHA-256 metadata before streaming, not a new whole-body hash during streaming. Real provider timeout, memory usage and device compatibility need integration testing using an authorized test build before deployment. No real IPA was used by the new tests.
