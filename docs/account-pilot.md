# Tapli: restricted account pilot

The deployed demo is intentionally closed. Keep payment and IPA delivery disabled.

## Server settings

- TAPLI_AUTH_ENABLED=false: account API unavailable; default.
- TAPLI_AUTH_ENABLED=true and TAPLI_SIGNUP_ENABLED=false: only the verified
  Supabase user UUID in TAPLI_AUTH_PILOT_USER_ID may access the website account.
  A missing/invalid UUID disables the account API. Signup is rejected.
- TAPLI_AUTH_ENABLED=true and TAPLI_SIGNUP_ENABLED=true: ordinary signup
  and confirmed-email login. Do not select this mode before SMTP, confirmation
  redirects, rate limits, privacy/legal pages and real registration tests are ready.

These are server environment variables, not NEXT_PUBLIC variables. The pilot
UUID is not an authentication credential; the server still verifies a signed-in
user through Supabase Auth on login and on each account request. Do not use
service-role keys in browser code.

## Pilot procedure

Create or invite a real consenting test user via Supabase Auth's supported admin
interface; do not insert fabricated users into auth.users or disable email
confirmation. Confirm email and obtain the UUID from the Auth dashboard.
Configure that UUID in Render, keep signup disabled, deploy, and test:
login, own profile creation, empty order list, logout, denied wrong account,
rejected registration, no session on incorrect password, and disabled checkout.
No successful live login is claimed until these steps have been observed.

Supabase's hosted default SMTP restricts delivery to team email addresses.
Public signup needs a configured SMTP provider, allowed redirect URL and
confirmed delivery. The website pilot gate does not change Supabase Auth's
global signup setting; its RLS policies remain independently necessary.

Rollback: TAPLI_AUTH_ENABLED=false, redeploy; no database deletion needed.
