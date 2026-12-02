<p align="center">
  <img src="assets/brand/og-image.png" alt="3D Art Gallery" width="760" />
</p>

<h1 align="center">3D Art Gallery</h1>

<p align="center">
  <strong>A free, open-source, self-hostable 3D virtual exhibition platform powered by Babylon.js, Fastify, and PostgreSQL.</strong>
</p>

<p align="center">
  <a href="https://github.com/peer2p/art-gallery/actions/workflows/ci.yml">
    <img src="https://github.com/peer2p/art-gallery/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/peer2p/art-gallery/pkgs/container/art-gallery">
    <img src="https://img.shields.io/badge/GHCR-ghcr.io%2Fpeer2p%2Fart--gallery-blue?logo=docker" alt="GHCR Image" />
  </a>
  <a href="https://peer2p.github.io/art-gallery/">
    <img src="https://img.shields.io/badge/docs-GitHub%20Pages-informational" alt="Documentation" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0" />
  </a>
</p>

---

**3D Art Gallery** brings together a real-time 3D exhibition viewer, a curatorial backoffice, and an artist submission portal in a single self-hostable deployment. Designed for museums, independent galleries, cultural institutions, and artists who want full control over their digital exhibitions without vendor lock-in.

- **Website & Documentation:** [peer2p.github.io/art-gallery](https://peer2p.github.io/art-gallery/)
- **Container Registry:** `ghcr.io/peer2p/art-gallery`

## Key Features

- **Real-Time 3D Viewer (`/`):** Interactive Babylon.js gallery spaces with customizable room layouts, lighting, guided camera tours, ambient audio, artwork detail modals, and WebXR/VR support.
- **Curatorial Backoffice (`/backoffice`):** Manage exhibitions, artworks, 3D placements, decorations, themes, open calls, user roles, and mail/authentication settings.
- **Artist Portal (`/artist`):** Dedicated workspace for artists to manage their portfolio, upload artworks, and submit works to open calls.
- **Flexible Authentication:** Email/password login with automatic first-run owner setup, Google OAuth, and generic OpenID Connect (OIDC).
- **Storage & Transactional Mail:** Local filesystem or S3-compatible object storage, automatic image processing with Sharp, and SMTP email delivery (configurable via `.env` or Backoffice).
- **Built-In i18n:** Full English (`en`) and German (`de`) support across UI and email templates, with automatic browser locale detection and fallback to English.

## Quickstart with Docker (Recommended)

Multi-architecture images (`linux/amd64`, `linux/arm64`) are published to GitHub Container Registry on every tagged release.

1. Download `docker-compose.yml` and `.env.example` from the [latest GitHub Release](https://github.com/peer2p/art-gallery/releases) (or clone this repository):

   ```bash
   git clone https://github.com/peer2p/art-gallery.git
   cd art-gallery
   cp .env.example .env
   ```

2. Edit `.env` and set at least `PUBLIC_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (or leave empty to use the one-time Setup Wizard), and a random 32+ character `SESSION_SECRET`.

3. Start PostgreSQL and the 3D Art Gallery container:

   ```bash
   docker compose up -d
   docker compose exec app npm run db:migrate
   ```

4. Open the application:
   - **3D Gallery Viewer:** `http://localhost:3000/`
   - **Curatorial Backoffice:** `http://localhost:3000/backoffice`
   - **Artist Portal:** `http://localhost:3000/artist`
   - **Health Check:** `http://localhost:3000/api/health`

## Running as a Node.js Server (From Source)

Requires **Node.js 22+** and **PostgreSQL 15+**.

```bash
git clone https://github.com/peer2p/art-gallery.git
cd art-gallery

npm ci
npm run build

cp .env.example .env
# Edit .env with your DATABASE_URL, PUBLIC_URL, SESSION_SECRET, and ADMIN_EMAIL

npm run db:migrate
NODE_ENV=production node packages/server/dist/index.js
```

In production, terminate TLS/HTTPS with a reverse proxy (Nginx, Caddy, or Traefik) in front of port `3000` and set `PUBLIC_URL` to your external HTTPS URL.

## Monorepo Architecture

| Package | Description |
| :--- | :--- |
| `packages/server` | Fastify 5 API server, Drizzle ORM + PostgreSQL, authentication, media processing, SMTP mailer, and static SPA hosting in production. |
| `packages/viewer` | Babylon.js 3D exhibition engine and public gallery directory UI. |
| `packages/backoffice` | Curatorial administration interface for exhibitions, artworks, open calls, users, and settings. |
| `packages/artist` | Self-service artist portal for profile management and open-call submissions. |
| `packages/shared` | Shared TypeScript types, i18n dictionaries (`en` / `de`), and UI utilities. |
| `docs` | Static HTML marketing and documentation site deployed to GitHub Pages. |

## Configuration

All configuration options are documented in [`.env.example`](.env.example) and the [full documentation](https://peer2p.github.io/art-gallery/docs.html#configuration).

Key environment variables:

| Variable | Description |
| :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string |
| `PUBLIC_URL` | Public base URL for links, emails, and OAuth callbacks |
| `SESSION_SECRET` | Random secret (32+ characters) for cookie signing |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Initial owner account bootstrapped on first startup |
| `STORAGE_DRIVER` | `local` (default) or `s3` (with `S3_*` variables) |
| `GOOGLE_CLIENT_ID` / `OIDC_ISSUER` | Optional OAuth / OpenID Connect SSO (also configurable in Backoffice) |
| `SMTP_HOST` / `SMTP_FROM` | Optional SMTP server for transactional emails (also configurable in Backoffice) |

## Local Development

```bash
# Start local PostgreSQL (add `--profile dev` to also start Mailpit on port 8025)
docker compose up -d postgres

# Install dependencies and migrate the database
npm install
npm run db:migrate

# Optional: seed demo data
npm run db:seed

# Start server, viewer, backoffice, and artist dev servers concurrently
npm run dev
```

### Verification & Tests

```bash
npm run type-check   # TypeScript type-check across all workspaces
npm test             # Run Vitest unit & integration test suite
npm run build        # Build all packages for production
npm run test:e2e     # Run Playwright end-to-end tests
```

## Contributing

Contributions are welcome! Please follow the engineering guidelines in [`AGENTS.md`](AGENTS.md):

- Keep all source code, comments, and tests in English.
- Add all human-facing UI strings to both `en` and `de` dictionaries in `@art-gallery/shared`.
- Add Vitest tests for new functionality and verify `npm run type-check` and `npm test` pass before opening a pull request.

## License

Licensed under the [Apache License 2.0](LICENSE).
