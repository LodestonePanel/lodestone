# Signing in to Lodestone

Lodestone has a single account model and three ways to prove who you are:

1. **Username + password** — the classic first factor.
2. **Passkeys (WebAuthn)** — a phishing-resistant, passwordless first factor.
3. **Authenticator app (TOTP)** — an optional second factor required *after* either
   first factor when enabled.

A successful sign-in always ends with the same thing: a random session token in
the `lodestone_session` cookie. The rest of the panel uses that cookie, so the
choice of sign-in method has no effect on what you can do afterwards.

This document describes the full login experience. Passkey specifics are also
covered in [passkeys.md](./passkeys.md).

---

## The login flow

```text
                ┌─────────────────────────────┐
                │        /login page          │
                └──────────────┬──────────────┘
                               │
       ┌───────────────────────┼────────────────────────┐
       │                       │                        │
   username +            "Sign in with a           "Use a passkey for
   password              passkey" (discoverable)   this account"
       │                       │                        │
   verify Argon2          verify WebAuthn          verify WebAuthn
   hash                   assertion                 assertion
       │                       │                        │
       └───────────────────────┼────────────────────────┘
                               │
                    is 2FA enabled for this user?
                        │              │
                       yes             no
                        │              │
                ask for 6-digit   create session
                TOTP code          cookie
                        │
                verify code (±1 step)
                        │
                create session cookie
                        │
                        ▼
                    /dashboard
```

The two-factor check happens on the backend for **all three** first-factor
paths. It cannot be skipped by calling a different login endpoint. The response
to a successful first factor is a small JSON object:

```json
{ "totpRequired": true, "username": "mateo" }
```

When 2FA is off, the response is instead the full `PublicUser` plus the session
cookie. The frontend switches to a code-entry step whenever `totpRequired` is
`true`, then calls `POST /api/auth/totp/verify` with the same username and the
six-digit code.

---

## 1. Username and password

### Registration

`POST /api/auth/register` creates the account and signs you in immediately.

- **Username**: 3–32 characters, ASCII letters, numbers, `_`, `-` or `.`.
  Leading/trailing whitespace is trimmed. Usernames are compared
  case-insensitively, so `Mateo` and `mateo` are the same account, but the
  original spelling is preserved for display.
- **Password**: 8–128 bytes.
- Passwords are hashed with **Argon2id** (`argon2` crate defaults) and only the
  PHC-formatted hash is stored in the `users` table. Plaintext passwords are
  never persisted or logged.
- The first registered account is an administrator; later accounts are regular
  users.

### Signing in

`POST /api/auth/login` looks the user up by case-insensitive username, verifies
the Argon2 hash, and then either asks for a TOTP code or creates the session.
Invalid usernames and invalid passwords return the same generic error
(`Invalid username or password.`), so the endpoint does not reveal which
accounts exist.

### Changing the password

`POST /api/auth/password` requires the current password and a new one of at
least 8 characters. **Settings → Security → Change password** is the UI for
this. Changing your password does not sign out your other sessions.

---

## 2. Passkeys

Passkeys replace the password with a public-key credential held by your
authenticator (Windows Hello, Touch ID / Face ID, a FIDO2 security key, or a
password manager). The server only ever sees the public key, so there is no
password to phish or leak.

There are two sign-in flows:

| Flow | Entry point | How the credential is chosen |
| --- | --- | --- |
| **Discoverable / conditional UI** | “Sign in with a passkey” button, plus autofill on the username field | The authenticator stores the user handle, so no username is needed. With `mediation: "conditional"` the browser offers passkeys in the username field's autocomplete dropdown. |
| **Username-scoped** | “Use a passkey for this account” link | You type the username first; the backend sends only that account's credential IDs in `allowCredentials`. |

Both flows end with the same WebAuthn verification and the same 2FA decision.
See [passkeys.md](./passkeys.md) for ceremony details, platform advice, RP ID /
origin configuration, and the full endpoint list.

### Registering and managing passkeys

1. Sign in (with your password or an existing passkey).
2. Open **Settings → Security → Passkeys**.
3. Name the passkey (for example, “Laptop fingerprint” or “YubiKey 5C”) and
   choose **Add passkey**.
4. Complete the browser's biometric / PIN / touch prompt.
5. Each passkey can be removed individually; deletion takes effect immediately.

Register more than one passkey so losing a device does not lock you out.

---

## 3. Authenticator app (TOTP)

TOTP adds a second, time-based factor on top of the password or passkey.

### Enabling it

1. Sign in and open **Settings → Security → Authenticator app**.
2. Choose **Set up**. The backend generates a fresh secret and returns an
   `otpauth://` URI plus a base64 PNG QR code.
3. Scan the QR code with Google Authenticator, 1Password, Aegis, Bitwarden, or
   any other TOTP app, or enter the displayed Base32 secret manually.
4. Enter the current 6-digit code to confirm. Only after this confirmation is
   the secret saved and 2FA turned on.

The parameters are: **SHA-1, 6 digits, 30-second period**, with a tolerance of
one step (±30 seconds) for clock drift. The URI uses issuer `Lodestone` and your
username as the account name.

### Signing in with 2FA

After your password or passkey is accepted, the login form asks for the current
6-digit code. `POST /api/auth/totp/verify` validates it against the stored
secret and creates the session only if it matches. A wrong or expired code
returns `Invalid TOTP code.` and no session is issued.

### Disabling it

**Settings → Security → Authenticator app → Disable** removes the secret and
turns 2FA off. Disabling takes effect immediately for future logins.

### Storage

The Base32 secret lives in `users.totp_secret` and the on/off flag in
`users.totp_enabled` in the same SQLite database as accounts and servers.
There are no recovery codes yet: keep your authenticator app accessible, or be
prepared to sign in with another first factor and re-enroll.

---

## Sessions and cookies

| Property | Value |
| --- | --- |
| Cookie name | `lodestone_session` |
| Token | 32 random bytes, hex encoded, stored in the `sessions` table |
| Lifetime | 7 days (`Max-Age=604800`), with an `expires_at` row checked on every request |
| Flags | `HttpOnly`, `SameSite=Lax`, `Path=/`, plus `Secure` when the request looks like HTTPS or `LODESTONE_DEV` is unset |
| Logout | `POST /api/auth/logout` deletes the session row and clears the cookie |

Renaming your username keeps existing sessions valid: the update transaction
rewrites the `sessions` and `passkey_credentials` rows alongside the user row.
Deleting a passkey or disabling TOTP does not invalidate an existing session.

---

## Settings map

| Section (`/settings?tab=…`) | Contains |
| --- | --- |
| `profile` | Profile picture (crop / zoom / rotate, saved as a 256×256 AVIF), display name, username, email |
| `security` | Change password, passkeys, authenticator app (TOTP) |

The sidebar swaps sections without reloading the page: the selected section is
stored in the `tab` query parameter, so `/settings?tab=security` is directly
linkable and survives a refresh.

---

## API reference

Public endpoints (no session required):

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create an account and sign in |
| `POST` | `/api/auth/login` | Verify password; returns `totpRequired` or a session |
| `POST` | `/api/auth/totp/verify` | Complete login with a TOTP code |
| `POST` | `/api/auth/passkeys/login/start` | Begin username-scoped passkey login |
| `POST` | `/api/auth/passkeys/login/finish` | Complete username-scoped passkey login |
| `POST` | `/api/auth/passkeys/login/discoverable/start` | Begin username-less login / conditional UI |
| `POST` | `/api/auth/passkeys/login/discoverable/finish` | Complete username-less login |

Authenticated endpoints:

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/auth/me` | Current user |
| `PATCH` | `/api/auth/me` | Update display name, username and email |
| `POST` | `/api/auth/password` | Change password |
| `POST` | `/api/auth/logout` | End the session |
| `GET` / `POST` | `/api/auth/passkeys` | List / register passkeys |
| `POST` | `/api/auth/passkeys/finish` | Finish passkey registration |
| `DELETE` | `/api/auth/passkeys/{id}` | Delete a passkey |
| `GET` | `/api/auth/totp/setup` | New secret, otpauth URI and QR code |
| `POST` | `/api/auth/totp/enable` | Confirm and enable TOTP |
| `POST` | `/api/auth/totp/disable` | Disable TOTP |
| `GET` | `/api/auth/totp/status` | Whether TOTP is enabled |
| `POST` / `DELETE` | `/api/auth/avatar` | Upload / remove the profile picture |
| `GET` | `/api/avatars/{id}` | Public avatar image |

---

## Current limitations

- No rate limiting, account lockout, or login-attempt throttling.
- No TOTP recovery codes and no email-based account recovery.
- No email verification; the email field is optional profile data only.
- Challenges for WebAuthn ceremonies are held in memory and are single-use; a
  backend restart invalidates any ceremony in progress (simply retry).
- Production should terminate TLS in front of the panel so the `Secure` cookie
  flag and WebAuthn are usable from a public hostname.
