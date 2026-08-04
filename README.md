# Solar Module Authenticity

Serial-number lookup page with an admin panel for managing records.

- **Customer page** — enter a serial number + verification code, see the module details.
- **Admin panel** — add serials one at a time or in bulk, edit records, set the defaults.

Stack: Node + Express + SQLite. No build step, no external database to install.

---

## Setup

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
npm start
```

Then open:

| Page          | URL                            |
| ------------- | ------------------------------ |
| Customer page | http://localhost:3000/         |
| Admin panel   | http://localhost:3000/admin    |

On the **first run** an admin account is created and the credentials are printed
to the console. If you leave `ADMIN_PASSWORD` blank in `.env`, a random password
is generated — copy it from the console output. Change it from
**Settings → Change password** after logging in.

Optional demo data:

```bash
npm run seed
```

---

## How the dates work

Production and shipment dates are calculated **once, when the serial is
uploaded**, and then stored. They never move afterwards.

> A serial uploaded on **5 Aug 2026** shows
> production **5 Jun 2026** (2 months before) and
> shipment **5 Jul 2026** (1 month before) —
> and it still shows those same dates a year later.

The offsets (2 months / 1 month) are editable in **Settings**. Changing them
only affects serials added *after* the change; existing records keep their
stored dates. You can also override either date per-serial when adding or
editing a record.

Month-ends are clamped to a valid day: 31 Mar minus 1 month gives 28 Feb, not 3 Mar.

---

## The constant fields

**Module Type**, **Module Grade**, **Ship to Country** and **Importer's Name**
have default values set in **Settings**. Every new serial picks them up
automatically, so bulk-importing a list of serials needs nothing else.

Any record can still be given its own values — either by filling the field on
the Add form, including the column in a CSV/JSON import, or editing the record
afterwards.

---

## Adding serial numbers

**Add tab** — one serial at a time, with optional per-record overrides.

**Bulk Import tab** — three formats, paste directly or upload a file:

*Serial list* — one per line, everything else uses the defaults:

```
CS6R410MS0001
CS6R410MS0002
```

*CSV* — first row is the header. `Serial Number` is required; any other column
is optional:

```csv
Serial Number,Module Type,Module Grade,Ship To Country,Importer's Name
CS6R410MS0001,CS6R-410MS,A,Pakistan,Solar Import Co.
CS6R410MS0002,,,,
```

*JSON* — an array of objects (or `{ "modules": [ ... ] }`):

```json
[
  { "serial_number": "CS6R410MS0001" },
  { "serial_number": "CS6R410MS0002", "importer_name": "Other Importer" }
]
```

For serials that already exist you choose **Skip** or **Update**. The import
report lists exactly what was added, updated and skipped.

Max 20,000 rows and 5 MB per import.

---

## Query Date and Query Times

- **Query Date** — the exact date and time of the current lookup.
- **Query Times** — how many times that serial has been looked up, including
  the current one. A first-ever lookup shows `1`.

Reset the counter for a record from the admin list if you need to.

---

## Project layout

```
server/
  index.js          Express app, session setup, first-run admin
  lib/db.js         SQLite schema + settings
  lib/dates.js      Month arithmetic (the frozen-date logic)
  lib/auth.js       Password hashing, login guard
  routes/public.js  Customer: /api/captcha, /api/verify
  routes/admin.js   Admin API (auth required)
  seed.js           Optional sample data
public/
  index.html        Customer page
  admin.html        Admin panel
data/
  solar.db          SQLite database (created on first run)
```

---

## API

Customer:

| Method | Endpoint       | Purpose                             |
| ------ | -------------- | ----------------------------------- |
| GET    | `/api/captcha` | Issue a verification code           |
| POST   | `/api/verify`  | Look up a serial number             |

Admin (all require login):

| Method | Endpoint                          | Purpose                  |
| ------ | --------------------------------- | ------------------------ |
| POST   | `/api/admin/login`                | Sign in                  |
| POST   | `/api/admin/logout`               | Sign out                 |
| GET    | `/api/admin/stats`                | Dashboard numbers        |
| GET    | `/api/admin/modules`              | List (page, search)      |
| POST   | `/api/admin/modules`              | Add one                  |
| PUT    | `/api/admin/modules/:id`          | Edit                     |
| DELETE | `/api/admin/modules/:id`          | Delete                   |
| POST   | `/api/admin/modules/:id/reset-count` | Reset query counter   |
| POST   | `/api/admin/import`               | Bulk import              |
| GET    | `/api/admin/export`               | Download CSV             |
| GET/PUT| `/api/admin/settings`             | Read / update defaults   |
| POST   | `/api/admin/change-password`      | Change password          |

---

## Notes for production

- Set a real `SESSION_SECRET` in `.env`. Sessions drop whenever it changes.
- Set `NODE_ENV=production` so session cookies are HTTPS-only — do this only
  when the site is actually served over HTTPS, or logins will not stick.
- The `data/` folder holds the database. Back it up; it is gitignored.
- The verification code is generated and checked **on the server** — the browser
  never receives the answer. Codes are single-use and expire after 10 minutes.
- Rate limits: 20 lookups/minute per IP, 10 login attempts per 15 minutes.

### Replacing the hint image

`public/images/serial-location.png` is a placeholder drawing of the panel label.
Save the real photo over that file, keeping the same name.
