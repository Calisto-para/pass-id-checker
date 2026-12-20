# Pass ID Checker

A record verification app built on Node.js and PostgreSQL. The records office creates approved identity records, and clients verify a record by document number, barcode, or QR code and can download or print a verification record (compact card or full-page A4). Each record can include an uploaded signature image that appears on its result, card and printout. This app is not a government or passport authority and does not issue identity documents.

## What was improved

- Reworked the public page into a clean, responsive production-style interface.
- Added a dedicated staff portal with a clearer record-management workflow.
- Public visitors can only retrieve a specific record when they know its reference; the full records list is now staff-only.
- Public verification links such as `/?id=ID-1002` automatically open and verify the referenced record.
- Added a real QR-code endpoint for shareable verification links; barcode and QR labels are no longer mixed up.
- Improved mobile layouts, form states, empty states, camera controls, status messaging and accessibility.
- Added safer production session-cookie settings and basic security response headers.
- Removed automatic database seeding so a fresh production database does not expose a fake demo identity.
- Uploaded photos are limited to 2 MB in the staff UI.

## Deploy to Render

1. Push the repository to GitHub.
2. Create a Render Blueprint from the repository (or create a Node Web Service manually).
3. In Render → Environment, set:
   - `ADMIN_PASSWORD` — a strong password for the staff portal.
   - `DATABASE_URL` — your PostgreSQL/Neon connection string.
4. Deploy with the build command `npm ci` and start command `npm start`.
5. Render will use `/api/healthz` (with `/healthz` kept as a backwards-compatible alias) as the health check.
6. For UptimeRobot, create an **HTTP(s)** monitor and use the full public URL to this endpoint, for example `https://YOUR-DOMAIN/healthz`. Use **GET**, and expect HTTP **200**. Do not add `/healthz` to the domain twice. The endpoint is public, requires no login, does not query the database, returns plain-text `OK`, and also supports `HEAD` requests.

The app intentionally does not create a Render Postgres database automatically. This avoids replacing an existing Neon/Postgres database and avoids the 30-day expiry of Render's free Postgres tier.

## Local run

Set `DATABASE_URL` to your PostgreSQL connection string and optionally `ADMIN_PASSWORD`, then run:

```bash
npm install
npm start
```

The local default admin password remains `admin123` only when `NODE_ENV` is not `production`. Always set `ADMIN_PASSWORD` in production.
