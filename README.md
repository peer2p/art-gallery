<p align="center">
  <img src="assets/brand/og-image.png" alt="3D Art Gallery" width="760" />
</p>

<h1 align="center">3D Art Gallery</h1>

<p align="center">
  <strong>A free, open-source, self-hostable 3D virtual exhibition platform powered by Babylon.js, Fastify, and PostgreSQL.</strong>
</p>

<p align="center">
  <a href="https://arts.peermedia.de/">
    <img src="https://img.shields.io/badge/Live%20Demo-arts.peermedia.de-d97706?style=for-the-badge" alt="Live Demo" />
  </a>
  <a href="https://peer2p.github.io/art-gallery/">
    <img src="https://img.shields.io/badge/Docs-GitHub%20Pages-2563eb?style=for-the-badge" alt="Documentation" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/peer2p/art-gallery/actions/workflows/ci.yml">
    <img src="https://github.com/peer2p/art-gallery/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
  <a href="https://github.com/peer2p/art-gallery/pkgs/container/art-gallery">
    <img src="https://img.shields.io/badge/GHCR-ghcr.io%2Fpeer2p%2Fart--gallery-blue?logo=docker" alt="GHCR Image" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/license-Apache--2.0-green" alt="License: Apache-2.0" />
  </a>
</p>

---

**3D Art Gallery** combines a real-time Babylon.js 3D exhibition viewer (`/`), a curatorial backoffice (`/backoffice`), and an artist submission portal (`/artist`) in a single self-hostable Node.js/Docker deployment.

- **Live Demo:** [**arts.peermedia.de**](https://arts.peermedia.de/) — explore live 3D exhibitions in your browser (no sign-up required)
- **Feature Overview & Full Documentation:** [**peer2p.github.io/art-gallery/docs.html**](https://peer2p.github.io/art-gallery/docs.html) (source in [`docs/`](docs/docs.html))
- **Container Registry:** `ghcr.io/peer2p/art-gallery`

> Looking for feature guides (procedural architecture, exterior skyboxes & window glazing, true-to-scale AR & 2D room staging, in-browser 3D Mesh Editor & artwork image restoration, live VR visits & spatial WebRTC voice, PDF/video exports, Stripe checkout & webhooks, or optional AI assistance)? See the **[Documentation](https://peer2p.github.io/art-gallery/docs.html)**.

## Quickstart with Docker (Recommended)

Multi-architecture images (`linux/amd64`, `linux/arm64`) are published to GitHub Container Registry on every tagged release.

1. Download `docker-compose.yml` and `.env.example` from the [latest GitHub Release](https://github.com/peer2p/art-gallery/releases) (or clone this repository):

   ```bash
   git clone https://github.com/peer2p/art-gallery.git
   cd art-gallery
   cp .env.example .env
   ```

2. Edit `.env` and set at least `PUBLIC_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (or leave empty to use the one-time Setup Wizard), and a random 32+ character `SESSION_SECRET`.

3. Start PostgreSQL and the 3D Art Gallery container (migrations and a starter exhibition are applied automatically on first boot):

   ```bash
   docker compose up -d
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

| Path | Description |
| :--- | :--- |
| `packages/server` | Fastify 5 API server, Drizzle ORM + PostgreSQL, authentication, media processing, SMTP mailer, and static SPA hosting in production. |
| `packages/viewer` | Babylon.js 3D exhibition engine, embeddable `<art-gallery>` Web Component (`npm run build:lib`), and public gallery directory UI. |
| `packages/backoffice` | Curatorial administration interface for exhibitions, artworks, 3D placement & Mesh Editor, open calls, users, and settings. |
| `packages/artist` | Self-service artist portal for portfolio management, open-call submissions, and telemetry/payout views. |
| `packages/shared` | Shared TypeScript types, Zod schemas, i18n dictionaries (`en` / `de`), and UI utilities. |
| `assets/skybox` | Optional skybox presets (`.jpg`, `.png`, `.webp` 4:3 cross / 2:1 360°, or `.glb`/`.gltf` 3D domes) auto-discovered by the server at `/api/assets/skybox-presets`. |
| `assets/wall-textures` | Seamless photorealistic wall surface textures (`.webp`, `.jpg`, `.png`) auto-discovered by the server at `/api/assets/wall-textures`. |
| `assets/floor-textures` | Seamless photorealistic floor surface textures (`.webp`, `.jpg`, `.png`) auto-discovered by the server at `/api/assets/floor-textures`. |
| `assets/material-textures` | Seamless architectural PBR material textures (marble, stone, wood, metals, glass, terrazzo) auto-discovered at `/api/assets/material-textures` for Albedo/Bump material slots and the Texture Library. |
| `docs` | Static HTML marketing and full feature documentation site deployed to GitHub Pages. |

## Configuration

All configuration options are documented in [`.env.example`](.env.example) and the [full documentation](https://peer2p.github.io/art-gallery/docs.html#configuration).

Key environment variables:

| Variable | Description |
| :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string |
| `PUBLIC_URL` | Public base URL for links, emails, and OAuth callbacks |
| `SESSION_SECRET` | Random secret (32+ characters) for cookie signing |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Initial owner account bootstrapped on first startup |
| `AUTO_MIGRATE` | Automatically apply pending Drizzle migrations on startup (`true` by default) |
| `SEED_INITIAL_DATA` | Preload a small starter gallery & 3D exhibition on an empty database (`true` by default) |
| `STORAGE_DRIVER` | `local` (default) or `s3` (with `S3_*` variables) |
| `GOOGLE_CLIENT_ID` / `OIDC_ISSUER` | Optional OAuth / OpenID Connect SSO (also configurable in Backoffice) |
| `SMTP_HOST` / `SMTP_FROM` | Optional SMTP server for transactional emails (also configurable in Backoffice) |
| `CMS_API_KEY` | Optional API key for CMS / external shop webhook authentication (`x-api-key`) |

### Custom Skybox Presets (`assets/skybox/`)

Drop, rename, or remove `.jpg`, `.jpeg`, `.png`, `.webp`, `.glb`, or `.gltf` files in `assets/skybox/` and restart the server — no code changes required. Display names are derived automatically from the filenames. See [Exterior Skyboxes & Window Glazing](https://peer2p.github.io/art-gallery/docs.html#skyboxes-windows) for format details.

### Custom Wall, Floor & Material Texture Presets (`assets/wall-textures/`, `assets/floor-textures/`, `assets/material-textures/`)

Drop, rename, or remove seamless `.webp`, `.jpg`, `.jpeg`, or `.png` textures in `assets/wall-textures/`, `assets/floor-textures/`, or `assets/material-textures/` — the server automatically discovers them via `/api/assets/wall-textures`, `/api/assets/floor-textures`, and `/api/assets/material-textures` and exposes them in the Backoffice PBR Material dialog (with live previews) and as import sources in the Texture Library. Display names are derived automatically from the filenames.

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
