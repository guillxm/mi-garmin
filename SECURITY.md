# Security

## Web app and Garmin key (this copy)

* The Garmin key is pasted on the `/authorize` or `/app` page, checked against Garmin, and stored in D1 encrypted with AES-GCM. The
  encryption key is derived (HKDF) from the `ACCESS_KEY` secret, so the database alone is not enough to read it.
* The web session is an HMAC-signed, HttpOnly, Secure, `__Host-` cookie that lasts 30 days. Rotating `ACCESS_KEY` ends it.
* Every POST under `/app` must come from the same origin. Pages run no scripts and load nothing from third parties.

## Design

The default deployment is a single-user server that each person deploys to their own Cloudflare account.

* **Secrets.** The access key lives in a Worker secret; the Garmin key is stored as described above. The Garmin key is exchanged for a
  24-hour bearer token, which is cached in the owner's KV namespace. Neither key is logged or returned by any tool.
* **Access.** `/mcp` accepts an OAuth access token issued by this server (audience-bound to its `/mcp` URL) or
  `Authorization: Bearer <ACCESS_KEY>`. The access key is compared in constant time. OAuth uses PKCE (S256),
  dynamic client registration and Client ID Metadata Documents through
  [`@cloudflare/workers-oauth-provider`](https://github.com/cloudflare/workers-oauth-provider); tokens and grants
  are stored hashed and encrypted in KV.
* **Consent.** Approving an app requires the access key. The consent page shows the redirect host, warns about
  loopback redirects, cannot be framed, and binds the form to the browser that opened it.
* **Read-only.** The Garmin Personal API is read-only. The SQL tool accepts a single `SELECT`/`WITH` statement,
  rejects write and schema keywords outside string literals, blocks internal tables and server state, and caps rows.
* **Data minimisation.** Tool output drops GPS coordinates, place names and personal identifiers unless the caller
  asks for location data explicitly.

## Shared Personal API deployment

* A private invitation enrolls new profiles. It sets a signed, short-lived, browser cookie. Only a client grant linked to the profile authenticated by a fresh Garmin key exchange can access data. Email addresses and request parameters cannot select another user’s archive.
* The server hashes the stable profile identifier returned by Garmin to select a separate SQLite Durable Object. Key renewal for that profile reuses its archive. Erasing the archive also invalidates its grants. Private standalone view links are disabled in this deployment.
* Keys are encrypted with an individual key derived from `GARMIN_VAULT_SECRET` and the archive identity. Short-lived Garmin bearer tokens stay in memory. Keep request URL logging disabled to protect the invitation link. The Worker administrator controls the code that uses the decrypted keys.
* Rotating `GARMIN_INVITE_SECRET` retires the previous invitation link and its cookies. Rotating `ACCESS_KEY` retires existing client grants. If `GARMIN_VAULT_SECRET` changes, each user supplies their Garmin key again to restore access to their own archive.

## Choosing an access key

Use at least 20 random characters; let a password manager generate them, or copy the suggestion your server's page shows while the key is missing. Anyone with the access key can read your
Garmin data through your server. To rotate it, run `npx wrangler secret put ACCESS_KEY`. Every OAuth token issued
before the rotation stops working at once, and connected apps must sign in again.
