# Passkeys in Lodestone

Lodestone supports [WebAuthn](https://www.w3.org/TR/webauthn-3/) passkeys as an
alternative to password sign-in. Passkeys are phishing-resistant credentials
backed by public-key cryptography: the private key never leaves your authenticator
(your computer, phone, or security key), and the server only stores a public key.

This document explains how passkeys work in Lodestone, the two sign-in flows, how
to configure them, and what to expect on each platform.

---

## How passkeys work

A passkey is a **discoverable credential** (a resident key) created by an
authenticator in response to a *registration ceremony*:

1. The panel asks the backend for a random challenge and registration options.
2. Your browser calls `navigator.credentials.create()`, which asks your
   authenticator to generate a new key pair bound to:
   - the **relying party ID** (`localhost` in development, `lodestone.local` in
     production), and
   - your Lodestone account's user handle.
3. The authenticator stores the private key and returns a public key plus an
   attestation object. The backend verifies this and saves the public key in the
   `passkey_credentials` SQLite table.

Signing in reverses the process through an *authentication ceremony*:

1. The backend issues a fresh challenge.
2. Your browser calls `navigator.credentials.get()`; the authenticator finds the
   private key for this relying party, checks your biometric/PIN, and signs the
   challenge.
3. The backend verifies the signature with the stored public key, checks the
   signature counter, and — on success — creates the normal 7-day
   `lodestone_session` cookie.

Passwords remain fully supported; passkeys are additive. A user can have many
passkeys and delete them individually from **Settings → Security**.

---

## Sign-in flows

Lodestone implements two WebAuthn authentication flows.

### 1. Discoverable / username-less (conditional UI)

This is the primary "**Sign in with a passkey**" button on `/login`.

- The backend calls `start_discoverable_authentication()` with no credential
  list. The browser lets you pick any passkey registered for this site.
- Because credentials are *discoverable*, the authenticator remembers the user
  handle, so the backend identifies the account from the credential itself — no
  username is needed.
- This is also the flow used for **autofill / conditional UI**: on `/login` the
  browser is given a discoverable challenge with `mediation: "conditional"` and
  the username field uses `autocomplete="username webauthn"`. Supported browsers
  offer registered passkeys in that field's autofill dropdown alongside saved
  passwords; selecting one signs you in without pressing a button.

Use this flow for passwordless login and the smoothest user experience.

### 2. Username-scoped

This is the "**Use a passkey for this account**" link next to the password
field. Type your username first, then activate it.

- The backend looks up your registered passkeys and puts their credential IDs in
  `allowCredentials`. The browser only offers one of those credentials.
- This is useful when you have several accounts on the same browser and want to
  sign in to a specific one without going through the picker.
- The backend still verifies the user handle embedded in the signed assertion
  against the account record.

---

## Registration and management

1. Sign in with your password (or an existing passkey).
2. Go to **Settings → Security** (`/settings`).
3. Give the passkey a descriptive name (for example, "Laptop fingerprint" or
   "YubiKey 5C") and select **Add passkey**.
4. Your browser prompts for your biometric, PIN, or security-key touch. Complete
   it and the passkey appears in the list.
5. Each row has a delete action. Removing a passkey immediately invalidates it
   for all future sign-ins.

You can register multiple passkeys — for example, one on your laptop and one on
a roaming security key — so losing a device does not lock you out.

---

## Platform-specific recommendations

Passkey storage and unlock gestures vary by platform. The browser chooses the
available authenticators; Lodestone accepts any WebAuthn-compatible one.

### Windows

- **Windows Hello** (face, fingerprint, or PIN) is the default platform
  authenticator in Edge and Chrome. A passkey created with Windows Hello is
  tied to that Windows account and can sync via a Microsoft account.
- For phishing-resistant, hardware-bound credentials, use a **FIDO2 security
  key** (for example, YubiKey) over USB or NFC. Choose "Security key" when the
  browser asks where to save the passkey.
- Windows Hello requires a PIN to be configured before it can create passkeys.

### macOS and iOS

- **Touch ID / Face ID** via iCloud Keychain creates passkeys that sync across
  your Apple devices signed in to the same Apple ID. In Safari, passkeys also
  autofill into the username field (conditional UI).
- To force a hardware-bound credential, choose "Security Key" in the passkey
  dialog and use a FIDO2 key over USB, NFC, or Lightning.
- iCloud Keychain sync means a passkey registered on your Mac also works on your
  iPhone andiPad for the same Lodestone relying party.

### Android and ChromeOS

- Android 9+ supports passkeys through Google Password Manager. They sync with
  your Google account across Chrome and Android devices.
- You can also use a physical security key over USB-C or NFC.
- Chrome's conditional UI shows passkeys in the autofill dropdown for the
  username field.

### Linux

- Linux does not have a single built-in platform authenticator. The common
  options are:
  - **FIDO2 security keys** (YubiKey, Nitrokey, SoloKey) — the most portable and
    phishing-resistant choice. Requires `libfido2` and browser support (Chrome
    and Firefox both work).
  - ** TPM-backed passkeys** via `systemd-cryptenroll`/`libfido2` are possible but
    browser support is limited; a security key is recommended.
  - Password managers with WebAuthn support (for example, Bitwarden or KeePassXC
    with passkey support) can store synced passkeys.
- Firefox on Linux may require `security.webauthn.webauthn_enable_usbtoken` to
  be enabled in `about:config` for security keys in some versions.

### Browsers

- Recent Chrome, Edge, Safari, and Firefox versions support passkeys.
- **Secure contexts are required.** WebAuthn works on `https://` and on
  `http://localhost` (or `127.0.0.1`), which is why local development works
  without TLS.
- In production, serve the panel over HTTPS with a valid certificate; browsers
  will refuse to create or use passkeys over plain HTTP on a public hostname.

---

## Configuration

WebAuthn relies on two values that must stay stable or existing passkeys break:

| Setting | Development | Production | Where |
| --- | --- | --- | --- |
| `LODESTONE_RP_ID` | `localhost` | `lodestone.local` (or your hostname) | environment |
| `LODESTONE_RP_ORIGIN` | `http://localhost:8080` | your HTTPS origin | environment |
| `LODESTONE_DEV` | `1` | unset | environment |

- The RP ID must match the hostname users see in their browser. Changing it
  invalidates all existing passkeys (they are bound to the old RP ID).
- The origin must match exactly, including scheme and port. Behind a reverse
  proxy, set the origin to the public URL, not the backend's internal address.
- Allowed CORS origins come from `LODESTONE_CORS_ORIGINS` (defaults to
  `http://localhost:3000,http://127.0.0.1:3000`).

Passkey metadata is stored in the same SQLite database as accounts and servers
(`<state-dir>/lodestone.db`). The `passkey_credentials` table holds the
credential ID, user handle, a JSON-serialised public key, name, and creation
timestamp. Private keys are never stored on the server.

Ceremony challenges are held in memory, are single-use, and are keyed by a
random authentication ID returned to the client. A server restart invalidates
any in-flight ceremony, which is safe — users can simply retry.

---

## API endpoints

All endpoints use the standard session cookie for registration/management;
login endpoints are public.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/passkeys` | Start registration with `{ name }` |
| `POST` | `/api/auth/passkeys/finish` | Finish registration with `{ credential }` |
| `GET` | `/api/auth/passkeys` | List the signed-in user's passkeys |
| `DELETE` | `/api/auth/passkeys/{id}` | Delete a passkey |
| `POST` | `/api/auth/passkeys/login/start` | Start username-scoped login with `{ username }` |
| `POST` | `/api/auth/passkeys/login/finish` | Finish with `{ credential, authId }` |
| `POST` | `/api/auth/passkeys/login/discoverable/start` | Start username-less login |
| `POST` | `/api/auth/passkeys/login/discoverable/finish` | Finish with `{ credential, authId }` |

Binary fields in the JSON are unpadded base64url strings (`webauthn-rs`
convention). The frontend converts them to `ArrayBuffer`s for the browser API;
see `frontend/src/lib/webauthn.ts`.

---

## Security notes

- The backend verifies the challenge, origin, RP ID hash, user presence, user
  verification (when requested), and signature on every authentication.
- Signature counters are checked and updated to detect cloned authenticators.
- Challenges are single-use and time-limited by the WebAuthn library.
- Deleting a passkey removes the stored public key; the authenticator's private
  key remains on the device but can no longer authenticate to this account.
- If you lose all passkeys, you can still sign in with your password and
  register new ones. There is no separate recovery code today.
