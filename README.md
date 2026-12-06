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

**3D Art Gallery** brings together a real-time 3D exhibition viewer, a curatorial backoffice, and an artist submission portal in a single self-hostable deployment. Designed for museums, independent galleries, cultural institutions, and artists who want full control over their digital exhibitions without vendor lock-in.

- **Live Demo:** [**arts.peermedia.de**](https://arts.peermedia.de/) — walk through live 3D exhibitions directly in your browser (no account or installation required)
- **Website & Documentation:** [peer2p.github.io/art-gallery](https://peer2p.github.io/art-gallery/)
- **Container Registry:** `ghcr.io/peer2p/art-gallery`

## Live Demo

Experience the platform immediately at **[https://arts.peermedia.de/](https://arts.peermedia.de/)** — hosted with the official Docker image (`docker-compose.demo.yml`), no sign-up or installation required:

- **Walk Through Live 3D Exhibitions:** Explore procedural multi-room galleries in real time with mouse, keyboard, touch controls, or WebXR/VR headsets — or start an automated **Guided Camera Tour**.
- **Inspect Artworks & Try „View in Your Room“:** Click any painting or 3D sculpture to inspect high-resolution details, audio guides, and test true-to-scale **Augmented Reality** (WebXR AR / Apple AR Quick Look `.usdz` / Android Scene Viewer / Smartphone QR handoff) or **2D Room Staging** (including uploading a photo of your own wall locally in the browser).
- **Multimedia & Visitor Interaction:** Experience 3D wall typography, interactive hotspots, ambient audio, digital guestbook, and shareable deep links (`?artwork=<slug>`).

## Key Features

- **Procedural Multi-Room Architecture (7.7M+ Style Combinations) & Custom GLB Spaces (`/`):** Generate museum-grade Babylon.js galleries without 3D modeling software — combining **5 loop-closed layout topologies** (1–24 rooms, optional corridors & partition walls), **12 architectural ceiling styles**, **7 window & daylight styles**, **4 column styles**, **4 skirting styles**, **4 ceiling track-lighting styles**, **2 portal frame trims**, **12 procedural PBR floor presets**, **3 PBR wall presets**, and **4 lighting moods** (over **7.7 million** discrete architectural combinations before even counting custom dimensions, colors, PBR textures, or 12 procedural furniture types), plus **15 one-click architectural presets** and full custom `.glb`/`.gltf` room import.
- **Real-Time 3D Viewer & Multimedia Storytelling (`/`):** Present **paintings, 3D sculptures, and self-hosted MP4/WebM video artworks & video screens**, **per-artwork audio guides** with automatic ambient-music ducking, **extruded 3D wall typography (`text_mesh`)**, automatic **artwork title wall text**, **interactive rich-HTML hotspots** with hover highlight glow, guided multi-room camera tours, WebXR/VR support, and an embeddable `<art-gallery>` Web Component (`npm run build:lib`).
- **True-to-Scale AR & 2D Room Staging („View in Your Room“):** Right inside the artwork detail modal, buyers and artists can preview any framed artwork or sculpture at exact 1:1 physical dimensions (`widthCm`, `heightCm`, `depthCm`) in **Augmented Reality** (**WebXR `immersive-ar`** with hit-test placement, client-side **Apple AR Quick Look `.usdz`** export, **Android Scene Viewer** for GLB sculptures, and instant **Smartphone QR-Code handoff** via `?artwork=<slug>&view=ar`) or in **2D Room Mockups** (4 true-to-scale architectural interiors — Living Room, Industrial Loft, Studio & Office, Gallery Wall — with customizable wall colors, local **Client Room** wall-photo upload with 2-point ruler scale calibration, realistic frame/matboard/shadow rendering, and 1-click **PNG marketing image download**).
- **Live Vernissages, Shared VR Visits & Visitor Engagement:** Per-exhibition toggleable **Shared Live VR Visit** (WebSocket sync) with **4 selectable 3D avatar styles** (*Minimal*, *Gallery Visor*, *Stylized Visitor*, *Studio Mannequin* — including directional gaze cues and transparent color-matched nameplates), **live text chat**, **self-hosted spatial WebRTC voice audio** (distance-attenuated audio + speaking rings, zero external media servers), a moderated **digital guestbook**, and anonymous artwork likes.
- **PDF Print Export, Social Video Clips, QR Codes & VIP Previews:** 1-click **PDF Exhibition Catalog**, **16:9 Presentation**, and **printable A4 Wall Labels** with deep-link QR codes; in-browser **Video Walkthrough / Social-Media Clip Export** directly from the guided camera tour in **16:9, 9:16 (Reels/TikTok), or 1:1**; instant **SVG/PNG QR Code Generator** and **Social Share** links (`?artwork=<slug>`); plus **password-protected VIP exhibitions** with a native unlock gate in the public viewer.
- **Curatorial Backoffice (`/backoffice`):** Unified Dashboard, interactive **3D placement editor** (Select/Place modes, Position/Rotation/Scale gizmos + 45° snap, projecting decorations/text/video onto walls or other 3D objects like desks, and an **Auto-Hanging Assistant**), an **integrated in-browser 3D Mesh Editor** ([`mesheditor`](https://peer2p.github.io/mesheditor/) `<mesh-editor>` Web Component) to create or edit GLB **sculptures, custom decorations, and custom 3D gallery models** directly in a fullscreen studio overlay, procedural 3D frames/pedestals/decorations, PBR texture manager with automatic in-browser normal-map generation, an **in-browser artwork image editor & restoration suite** (1-click auto-enhance, white-balance eyedropper, 4-corner perspective rectification, 90° rotate & fine straighten, tonal/color/detail filters, and before/after compare), drag-and-drop **Batch Artwork Import**, open calls, inquiry, guestbook & double opt-in newsletter management, sales ledger & artist payouts, contextual help dialogs & tooltips, user roles, and commerce/mail/auth settings.
- **Artist Portal (`/artist`):** Dedicated workspace for artists to manage their portfolio, upload artworks with automatic resolution & aspect-ratio quality diagnostics, submit works to open calls, and review their own privacy-safe artwork telemetry, sales, and payout settlements (`/artist/sales`, strictly without buyer PII).
- **Zero-Friction First Run & Starter Dataset:** Automatically applies Drizzle database migrations on startup (`AUTO_MIGRATE=true`), preloads a small, tasteful starter gallery (*Galerie Licht & Form* / *Licht & Form 2026*) on an empty database (`SEED_INITIAL_DATA=true`), and guides new administrators through initial setup on both `/` and `/backoffice`.
- **Flexible Commerce Modes & Sales Ledger:** Configure exhibitions as non-commercial showcases (`showcase`), personal inquiry flows (`inquiry`), external shop showcases (`external` / `mixed`), or direct purchases via **Stripe Checkout** (`direct_stripe`, with soft-reservation double-selling protection for unique works and mandatory EU/DE legal consent checkboxes). Define gallery/artist commission splits (`gross`, `net_after_tax`, `net_after_fees`) with cascade overrides, record immutable accounting snapshots per sale, track artist payouts, and export accountant-ready UTF-8 BOM CSV reports.
- **Privacy-First Telemetry:** Cookie-free visitor analytics using daily rotating HMAC hashes (no cookies, no PII, no cookie banner required) measuring exhibition views, artwork inspections, external shop clicks, and inquiry conversions.
- **WordPress / WooCommerce & Webhook Integration:** Automatic UTM tagging on external buy links, HMAC-SHA256 signed outbound webhooks (`inquiry.created`, `sale.created`, `sale.updated`), and an idempotent inbound endpoint (`POST /api/webhooks/external-sale`) to sync external shop orders and edition stock.
- **Flexible Authentication:** Email/password login, passwordless **Magic Link** login, automatic first-run owner setup wizard, Google OAuth, and generic OpenID Connect (OIDC).
- **Storage & Transactional Mail:** Local filesystem or S3-compatible object storage, automatic image processing with Sharp, SMTP email delivery (configurable via `.env` or Backoffice Settings), double opt-in newsletter subscriptions, and a visual HTML email template editor with live desktop/mobile preview and master layout color customization.
- **Optional AI Assistance (Disabled by Default):** Opt-in HTTP LLM integration configurable in **Backoffice → Settings** supporting 6 API protocols (OpenAI Chat Completions, Anthropic/Claude Messages, Google Gemini Native, OpenAI Responses API, Ollama Native, Azure OpenAI) for cloud APIs, self-hosted Ollama/LM Studio, or any custom OpenAI-compatible HTTP endpoint. Includes a customizable **User Prompt Suffix** and multimodal **AI Artwork Description Generation** (sending artwork metadata, artist biography, and the artwork image) in both Backoffice and Artist Portal — completely hidden until enabled.
- **Built-In i18n:** Full English (`en`) and German (`de`) support across UI, purchase modalities, PDF/CSV exports, and email templates, with automatic browser locale detection and fallback to English.

## Quickstart with Docker (Recommended)

Multi-architecture images (`linux/amd64`, `linux/arm64`) are published to GitHub Container Registry on every tagged release.

1. Download `docker-compose.yml` and `.env.example` from the [latest GitHub Release](https://github.com/peer2p/art-gallery/releases) (or clone this repository):

   ```bash
   git clone https://github.com/peer2p/art-gallery.git
   cd art-gallery
   cp .env.example .env
   ```

2. Edit `.env` and set at least `PUBLIC_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (or leave empty to use the one-time Setup Wizard), and a random 32+ character `SESSION_SECRET`.

3. Start PostgreSQL and the 3D Art Gallery container (migrations and a tasteful starter exhibition are applied automatically on first start):

   ```bash
   docker compose up -d
   ```

4. Open the application:
   - **3D Gallery Viewer:** `http://localhost:3000/` (explorable immediately with the starter exhibition *Licht & Form 2026*, plus a setup banner until admin onboarding is complete)
   - **Curatorial Backoffice:** `http://localhost:3000/backoffice` (guided First Steps checklist after signing in)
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
| `AUTO_MIGRATE` | Automatically apply pending Drizzle migrations on startup (`true` by default) |
| `SEED_INITIAL_DATA` | Preload a small starter gallery & 3D exhibition on an empty database (`true` by default) |
| `STORAGE_DRIVER` | `local` (default) or `s3` (with `S3_*` variables) |
| `GOOGLE_CLIENT_ID` / `OIDC_ISSUER` | Optional OAuth / OpenID Connect SSO (also configurable in Backoffice) |
| `SMTP_HOST` / `SMTP_FROM` | Optional SMTP server for transactional emails (also configurable in Backoffice) |
| `CMS_API_KEY` | Optional API key for CMS / external shop webhook authentication (`x-api-key`) |

## Procedural Gallery Architecture (7.7M+ Combinations)

Instead of forcing curators into a handful of static templates, the built-in procedural generator builds full PBR 3D museum spaces on the fly from orthogonal architectural parameters. Start from **15 curated one-click architectural presets** (*Luminous Grid Enfilade*, *Kunsthalle Skylight*, *Brutalist Concrete & Wood*, *Altstadt Parquet*, *Dark Pop-Art Corridor*, *Pastel Museum*, *Contemporary Baffles*, *Industrial Column Loft*, *Modern Skylight Pavilion*, *Classical Arched Salon*, *Horizon Penthouse Concrete*, *Futuristic Ribbed White*, *Oculus Rotunda Oak*, *Checkered Marble Atrium*, *Brick & Oak Contemporary*) and freely recombine every dimension:

| Architectural Dimension | Built-In Options | Details |
| :--- | :---: | :--- |
| **Floor Plan Topologies** | **5** | `single_hall`, `enfilade`, `corridor_wings`, `courtyard_loop`, `angled_loop` (all multi-room layouts close into loops with zero dead ends), **1–24 rooms**, optional connecting corridors & freestanding partition walls |
| **Ceiling Architecture** | **12** | `flat_recessed`, `skylight_beams`, `coffered`, `luminous_grid`, `pitched_truss_skylight`, `pitched_panel_skylights`, `wood_slat_perimeter_skylight`, `exposed_joists`, `baffle_skylight`, `ribbed_led_canopy`, `oculus_sky`, `coffered_sky_grid` |
| **Window & Daylight Reveals** | **7** | `none`, `industrial_end_window`, `corner_slit`, `low_ribbon`, `panoramic_landscape`, `arched_salon`, `skyline_terrace` |
| **Structural Columns** | **4** | `none`, `square_concrete`, `round_concrete`, `cast_iron` |
| **Skirting & Baseboards** | **4** | `flush`, `shadow_gap`, `vent_grille`, `recessed_plinth` (configurable height & color) |
| **Ceiling Track Lighting** | **4** | `wall_wash`, `perimeter_loop`, `recessed_slot`, `suspended_cable` (ThinInstance rails + spotlights) |
| **Portal Frame Trims** | **2** | `frameless`, `wood_trim` |
| **Procedural PBR Floors** | **12** (+ custom) | `white_resin`, `charcoal_tiles`, `polished_concrete`, `warm_oak`, `herringbone_parquet`, `mosaic_parquet`, `terrazzo_dark`, `terrazzo_light`, `slate_tiles`, `striped_stone`, `bleached_oak_runners`, `checkered_marble` |
| **Procedural PBR Walls** | **3** (+ custom) | `plaster_matte`, `raw_concrete`, `painted_brick` (+ accent walls, upper clerestory coves, partition edge colors) |
| **Lighting & Post-Processing** | **4** moods | `daylight`, `warm_museum`, `dramatic_spot`, `bright_white_cube` + continuous sun elevation/azimuth, spotlight Kelvin (2400K–7000K), beam angle, spacing, SSAO, shadows, bloom & ACES tone mapping |

Even counting only the built-in discrete style enums (`5 × 12 × 7 × 4 × 4 × 4 × 2 × 12 × 3 × 4`), the engine yields **7,741,440 distinct architectural style combinations** — before factoring in room counts (1–24), corridors, partition walls, continuous room dimensions (`3–100 m` width/depth, `2.4–20 m` height), custom hex colors, uploaded PBR texture maps, **12 procedural 3D furniture/decoration types** (benches, vitrines, pedestals, kiosks, planters, reception desks, floor lamps), or custom `.glb`/`.gltf` rooms.

## Multimedia Storytelling, 3D Typography & Hotspots

- **Video Artworks & 3D Video Screens:** Upload self-hosted MP4/WebM videos as artworks or wall/surface decorations (`VideoTexture` with looping, muted autoplay, and click-to-toggle sound). Project video screens, decals, or 3D text onto gallery walls or directly onto other 3D decorations (such as reception desks or display blocks).
- **Per-Artwork Audio Guides:** Attach spoken narration, artist commentary, or curator audio to individual artworks (with optional per-exhibition overrides). Playing an artwork audio guide automatically ducks the exhibition's ambient audio playlist and restores it when finished.
- **Extruded 3D Wall Text & Automatic Title Plates:** Place extruded 3D typography (`text_mesh`) with bundled fonts and custom PBR materials anywhere in a gallery or exhibition. Enable **Artwork Title as Wall Text** per exhibition to automatically render each artwork's title below paintings, on sculpture pedestals, or flat on the floor with configurable font, color, size, extrusion depth, curve resolution, and horizontal alignment.
- **Interactive Rich-HTML Hotspots:** Turn any placed decoration in the Gallery or Exhibition 3D editor into an interactive hotspot with a rich HTML popup, optional call-to-action link, pointer hand cursor, and an optional Babylon `HighlightLayer` hover glow.

## View in Your Room: True-to-Scale AR & 2D Room Staging

- **True-to-Scale Augmented Reality (1:1):** Every artwork detail modal includes a **View in Your Room** button. On supported devices, visitors can launch **WebXR `immersive-ar`** (surface hit-test + tap-to-place at real-world meters), open **Apple AR Quick Look** on iOS/iPadOS via a browser-generated specification-compliant `.usdz` file (including 3D frame bars, matboard, and embedded artwork texture), or launch **Android Scene Viewer** for 3D GLB sculptures. Desktop visitors receive an instant **QR Code** linking directly to `?artwork=<slug>&view=ar` to test the work on their own wall with a smartphone.
- **2D Room Mockups & Client Room Preview:** Project any artwork true-to-scale into **4 curated interior presets** (*Living Room*, *Industrial Loft*, *Studio & Office*, *Gallery Wall*) with selectable wall colors, or upload a **photo of your own wall** (processed strictly locally in the browser, never uploaded to a server). Calibrate uploaded room photos via the visible wall-width slider or the interactive **2-Point Reference Ruler**, drag the artwork directly on the wall, toggle physical dimension ticks or caption watermarks, and download a high-resolution **PNG marketing image**.

## Live Vernissages: Shared VR Visits, 3D Avatars, Spatial Voice & Guestbook

- **Shared Live VR Visits & 4 Avatar Styles:** Enable shared live VR visits per exhibition so visitors can explore together in real time. Choose from **4 procedural 3D avatar styles** (*Minimal*, *Gallery Visor*, *Stylized Visitor*, and *Studio Mannequin* — with clear directional gaze cues and transparent color-matched nameplates) and chat live in the built-in drawer.
- **Self-Hosted Spatial WebRTC Voice Audio:** Visitors can optionally join peer-to-peer WebRTC voice audio with distance-based spatial attenuation and live speaking indicator rings — relayed via the built-in Fastify WebSocket server with zero third-party media servers.
- **Moderated Digital Guestbook:** Visitors can leave guestbook entries directly inside the 3D exhibition, while curators review, approve, or remove entries in **Backoffice → Exhibitions**.

## PDF Catalogs, Video Walkthroughs, QR Codes & VIP Access

- **1-Click PDF Exports:** Generate a print-ready **Exhibition Catalog**, a **16:9 Presentation Deck**, or **A4 Printable Wall Labels** (complete with artwork metadata, prices, and deep-link QR codes) directly from the Backoffice for collectors, press, and hybrid physical exhibitions.
- **Video Walkthrough / Social-Media Clip Export:** Record the automated guided camera tour directly in the browser (`MediaRecorder`) in **16:9 landscape**, **9:16 vertical (Instagram Reels / TikTok / Shorts)**, or **1:1 square** for instant social promotion.
- **QR Codes, Deep Links & Social Sharing:** Download SVG/PNG QR codes for exhibitions and individual artworks (`?artwork=<slug>`) from the Backoffice, and let visitors share via Copy Link, WhatsApp, LinkedIn, X, or Email from the 3D viewer.
- **Password-Protected VIP Previews:** Restrict private or pre-opening exhibitions with an access code (`visibility: 'password'`), presenting a sleek unlock gate directly in the public 3D Viewer.

## Commerce, Telemetry & External Shop Webhooks

- **Exhibition Commerce Modes:** Each exhibition can be configured in the Backoffice as `showcase` (hides prices & buy buttons), `inquiry` (personal gallery consultation), `external` (redirects to WordPress/WooCommerce with automatic `utm_source`/`utm_medium`/`utm_campaign`/`utm_content` tags), or `mixed`. Gallery-wide default purchase, shipping, and pickup terms (`de`/`en`) can be overridden per exhibition and are displayed transparently in the 3D artwork modal.
- **Commission & Accounting Ledger:** Commission rates resolve via `exhibition call override → artist default → gallery default`. Recording a sale (manually, from an inquiry, or via external webhook) freezes an immutable snapshot (gross, net, VAT, fees, gallery share, artist share) and updates edition stock. Both Backoffice (`/api/admin/sales/export.csv`) and Artist Portal (`/api/artist/sales/export.csv`, without buyer PII) provide localized CSV exports.
- **Inbound External Sale Webhook (`POST /api/webhooks/external-sale`):** Authenticate with either `X-ArtGallery-Signature` + `X-ArtGallery-Timestamp` (HMAC-SHA256 using the shared secret configured in Backoffice Settings) or `x-api-key` (`CMS_API_KEY`). Artworks can be matched by `artworkId`, `artworkSlug`, or `artworkExternalId`, and duplicate retries are safely deduplicated via `externalOrderId`.
- **Outbound Webhooks:** Configure one or more target URLs and a shared HMAC secret in **Backoffice → Settings** to receive signed `POST` events for `inquiry.created`, `sale.created`, and `sale.updated`.
- **Stripe Direct Checkout (`POST /api/public/checkout/stripe` & `POST /api/webhooks/stripe`):** Configure your Stripe Secret Key, Webhook Signing Secret, default shipping cost, and soft-reservation window in **Backoffice → Settings**, enable direct purchase on selected artworks/editions, and register `POST <PUBLIC_URL>/api/webhooks/stripe` in Stripe for `checkout.session.completed` and `checkout.session.expired`. Completed orders automatically record an immutable `direct_stripe` sale, decrement edition stock, release soft-reservations, and email a localized order confirmation (`order_confirmation`).

## In-Browser Artwork Image Editor & Restoration

Weak, aged, faded, or crooked artwork photographs can be enhanced directly inside **Backoffice → Artworks** (click **Edit Image** on any artwork preview) without external desktop software. All processing runs locally on an HTML5 Canvas and includes a built-in **Help (`?`)** dialog explaining every tool:

- **1-Click Auto-Enhance & White Balance Eyedropper:** Automatically stretches faded tonal histograms (1%–99%) with gentle white balance, or click any neutral white/light-gray spot (paper, matboard, canvas edge) to eliminate yellowing and indoor lighting color casts.
- **Geometry & Perspective Rectification:** Interactive crop (with optional automatic artwork height adjustment to match the cropped aspect ratio), 90° rotation, fine straighten (−15° to +15° with alignment grid and automatic anti-corner-crop zoom), and **4-corner perspective correction** (homography warp) to turn angled smartphone photos into clean rectangles.
- **Light, Color & Detail Restoration:** Sliders for **Brightness**, **Midtones (Gamma)**, **Contrast**, **Saturation**, **Color Temperature**, **Shadows** (lift dark detail), **Highlights** (reduce varnish/glass glare), **Sharpen (Unsharp Mask)**, and **Denoise** (edge-preserving smoothing), plus a press-and-hold **Original** button for instant before/after comparison.

## In-Browser 3D Mesh Editor

Create new 3D assets from scratch or edit existing `.glb`/`.gltf` models directly inside the Backoffice — without leaving the browser or installing external 3D desktop software. Powered by the open-source [**Mesh Editor**](https://peer2p.github.io/mesheditor/) (`mesheditor` npm package & `<mesh-editor>` Web Component), the studio is lazy-loaded on demand in a clean fullscreen overlay with a minimal context bar:

- **Sculptures (`Backoffice → Artworks`):** When creating or editing a **Sculpture**, launch Mesh Editor directly below the asset dropzone (or from the sculpture preview header) to sculpt, refine, retopologize, or optimize 3D works.
- **Custom 3D Decorations (`Backoffice → Decorations`):** For **Custom 3D Model (`gltf`)** decorations, build or customize benches, vitrines, pedestals, signage, or props right in the browser — saving updates the live 3D decoration preview automatically.
- **Custom 3D Gallery Models (`Backoffice → Galleries`):** Under **Custom 3D Model**, design or tweak custom architectural rooms and export them straight back into your gallery as binary `.glb`.
- **Seamless Create & Edit Round-Trip:** When editing an existing sculpture, decoration, or gallery, clicking **Save to Gallery** inside Mesh Editor immediately uploads the updated `.glb` and persists it to the entity without losing unsaved form fields. When creating a new entry, the exported `.glb` is automatically attached to the form's file dropzone and can be re-opened in Mesh Editor before submitting.

## Optional AI Integration

AI features are **100% optional and disabled by default**. No external AI requests are made and all AI UI buttons stay hidden until an administrator explicitly enables and configures a provider under **Backoffice → Settings → LLM Provider & API Endpoint**.

- **Multi-Protocol Support & Presets:** Choose from quick presets or enter any custom HTTP/HTTPS endpoint across 6 native protocols: **OpenAI Chat Completions** (`/v1/chat/completions`), **Anthropic / Claude Messages** (`/v1/messages`), **Google Gemini Native** (`:generateContent`), **OpenAI Responses API** (`/v1/responses`), **Ollama Native** (`/api/chat` with `num_ctx`), and **Azure OpenAI / AI Foundry** (`api-key`). Supports cloud providers (OpenAI, Claude, Gemini, OpenRouter, DeepSeek, Mistral, Groq, xAI) as well as self-hosted/local HTTP servers (Ollama, LM Studio, llama.cpp, or any OpenAI-compatible gateway).
- **Server-Side Security & Docker-Ready:** All LLM requests are sent server-side by Fastify (no browser CORS issues). API keys are stored only in PostgreSQL (`instance_settings.ai_settings`), masked on reads, and never exposed to browsers — allowing both Backoffice curators and Artist Portal users to use AI safely without seeing credentials.
- **Artwork Description Generator & Custom Style Suffix:** Once enabled, a **Generate with AI** button appears above the description textarea in both **Backoffice → Artworks** and **Artist Portal → My Artworks**. Clicking it sends the artwork's metadata, the artist's biography, the resized artwork image (Vision), and your gallery's optional **User Prompt Suffix** (configured in Settings to control tone, style, and length) to the LLM. The generated text populates the textarea so you can review, edit, and save it.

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
