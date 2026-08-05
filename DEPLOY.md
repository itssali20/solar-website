# Deploying

This app is a normal Node server with a SQLite database on disk. It needs a host
that **runs a persistent process** and gives it a **writable volume**.

Vercel cannot do either — that is why `/api/captcha` returned 404 there and the
admin panel did not work. Use Railway (below), Render, or any VPS.

---

## Railway (recommended)

### 1. Create the project

1. Go to [railway.app](https://railway.app) and sign in with GitHub.
2. **New Project → Deploy from GitHub repo → `itssali20/solar-website`**.
3. Railway detects Node and runs `npm start` automatically.

The first build will succeed but the site is not usable yet — do steps 2 and 3.

### 2. Add a persistent volume  ← do not skip

Without this, the database is wiped on **every deploy**: all serial numbers,
all admin accounts, gone.

1. Open the service → **Variables** tab is where step 3 goes; first go to
   **Settings → Volumes → New Volume**.
2. Mount path: `/data`
3. Save. The service restarts automatically.

### 3. Set environment variables

Service → **Variables** → add:

| Variable         | Value                                              |
| ---------------- | -------------------------------------------------- |
| `DATA_DIR`       | `/data`                                            |
| `NODE_ENV`       | `production`                                       |
| `SESSION_SECRET` | a long random string (see below)                   |
| `ADMIN_USERNAME` | `admin`                                            |
| `ADMIN_PASSWORD` | a strong password you choose                       |

Do **not** set `PORT` — Railway provides it.

Generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 4. Get the URL

Settings → **Networking → Generate Domain**. You get something like
`solar-website-production.up.railway.app`.

Check it works:

- `https://<your-domain>/api/health` → `{"ok":true,...}`
- `https://<your-domain>/` → the lookup page, captcha visible
- `https://<your-domain>/admin` → login page

Log in with the `ADMIN_USERNAME` / `ADMIN_PASSWORD` you set, then change the
password from **Settings → Change password**.

---

## Deploying updates

Railway redeploys on every push to `main`:

```bash
git add -A
git commit -m "your message"
git push
```

The database is on the volume, so it survives deploys untouched.

---

## Environment variables reference

| Variable         | Required | Purpose                                                     |
| ---------------- | -------- | ----------------------------------------------------------- |
| `DATA_DIR`       | prod     | Where `solar.db` lives. Must be the volume mount (`/data`).  |
| `SESSION_SECRET` | prod     | Signs session cookies. Changing it logs everyone out.        |
| `NODE_ENV`       | prod     | `production` makes session cookies HTTPS-only.               |
| `ADMIN_USERNAME` | first run| Username for the auto-created admin account.                 |
| `ADMIN_PASSWORD` | first run| Password for it. If unset, a random one is printed to logs.  |
| `PORT`           | no       | Supplied by the host. Defaults to 3000 locally.              |

`ADMIN_USERNAME` / `ADMIN_PASSWORD` are read **only when no admin exists yet**.
Changing them later does nothing — change the password in the admin panel.

---

## Backups

The whole database is one file on the volume: `/data/solar.db`.

Export a CSV of all serial numbers any time from **Serial Numbers → Export CSV**
in the admin panel. Do this before large imports.

---

## Notes

- **`NODE_ENV=production` requires HTTPS.** Session cookies become `secure`, so
  logins will silently fail over plain HTTP. Railway gives you HTTPS by default.
- **Sessions are stored in SQLite** (`sessions` table), so logins survive
  restarts and deploys. Expired rows are pruned hourly.
- **SQLite suits this workload** — a few thousand serials and light lookup
  traffic. It runs on one machine, so do not scale the service past 1 replica.
  If you ever need more, move to Postgres.
