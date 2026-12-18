# Email OTP setup (UniPass)
Before merging/releasing this feature, configure only the independent Supabase project:
1. Authentication > Sign In / Providers: keep Email enabled and Confirm email ON.
2. Authentication > Email Templates > Confirm signup: use a template that displays `{{ .Token }}` (six-digit code), not a confirmation link. Example subject: Verify your UniPass email. Example body: <h2>Verify your UniPass email</h2><p>Your verification code is <strong>{{ .Token }}</strong>.</p><p>If you did not request this, ignore this email.</p>
3. Configure custom SMTP to send to university/student emails outside the Supabase organization's team. Default SMTP is restricted and rate-limited. Keep SMTP credentials in Supabase, never VITE_ variables or Git.
4. Apply the new migration `20261219090000_require_verified_signup.sql` to the independent database (do not push the excluded original demo migrations). This enforces verified email, university domain and initial account role on the signup RPCs. Existing data is not copied.
5. Test using test-only documents, no real student data. Confirm signup with a valid OTP; wrong/expired OTP and resend; reload and sign in to resume; verify no documents are accepted before a session; submit; check pending status; admin approval; duplicate student ID; mismatched university email; external organizer; active accounts cannot resubmit new roles.
6. Verify emails are actually delivered and build/preview passes before merging.
