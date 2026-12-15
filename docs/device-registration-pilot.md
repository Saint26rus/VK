# Tapli device registration pilot

Closed test of the legacy Apple Profile Service transport, not device attestation, MDM, a provisioning service, or authorization to install an app.

## Enable on an isolated test deployment only

- Deploy the pilot branch separately, after build and security review. No change to payment or install routes.
- Configure a random private `TAPLI_DEVICE_PILOT_KEY` of at least 32 characters (never commit it). The route returns 404 if disabled. Do not share the code publicly.
- The current allowlist is https://tapliapp.ru and https://applo-store-demo.onrender.com. Before using a new isolated test deployment, explicitly allowlist its HTTPS origin; do not allow arbitrary forwarded hosts.
- Verify OpenSSL CMS is available on that deployment.
- Open `/device-registration` in Safari, enter the pilot code, read the disclosure and explicitly consent. Download the unsigned profile, then install from Settings. Check status in the original Safari session.
- The profile requests UDID only. No account credentials, MDM enrollment or trust-anchor installation. The callback validates signature integrity only, a one-time challenge and bounded data. It discards the identifier; status is browser-session scoped and expires in 10 minutes. A restart loses the test session.
- A 301 response is an interoperability hypothesis and must be verified on a real iPhone. The Apple documentation is archived: https://developer.apple.com/library/archive/documentation/NetworkingInternet/Conceptual/iPhoneOTAConfiguration/profile-service/profile-service.html
- No real-device result is trusted: the certificate chain is deliberately not validated against Apple device trust anchors. Never use pilot status to grant payment entitlements, install permission, or Apple Developer device registration.

## Synthetic checks

Node 24 and OpenSSL required:
```sh
node --experimental-strip-types scripts/test-device-registration-pilot.mjs
npm run typecheck
npm run build
```

Before enabling a production registration system, validate Apple's current device certificate chain and purpose, add authenticated account binding, replay-safe durable state, data retention and deletion controls, and user-facing privacy disclosure. Use Apple device registration only for authorized test distribution (not a public commercial third-party app store): https://developer.apple.com/help/account/devices/devices-overview.
