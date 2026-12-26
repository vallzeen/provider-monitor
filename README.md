# Provider Monitor

A self-hosted dashboard for monitoring the health, latency, and quotas of [OpenCode](https://opencode.ai) AI providers and Google Gemini accounts.

![Provider Monitor overview page showing demo data](docs/assets/screenshot.png)

*Screenshot uses demo data. The dashboard interface is currently in Indonesian.*

## Features

- **Overview and health logs:** key metrics, latency and request charts, model distribution, and a persistent history of health checks and model tests.
- **OpenCode providers:** create, edit, and delete OpenCode V2 providers, test connections, send test messages to individual models, and detect balances or quotas from billing APIs and rate-limit headers.
- **Free Chinese providers:** a curated list built from your OpenCode providers, with search and automatic candidate detection.
- **Google Gemini:** track OAuth or manually added accounts, with 5-hour and weekly limits for the Gemini and Claude & GPT model groups.
- **Model playground:** compare 2–4 models in parallel, with automatic `/responses` fallback and a streaming retry for streaming-only providers.
- **Routing and configuration:** manage fallback chains and edit `opencode.json` with validation, automatic backups, and restore.
- **Dark and bright themes:** switchable themes with a collapsible sidebar.

## Tech Stack

- **Server:** [Fastify](https://fastify.dev) on Node.js
- **Client:** React and Tailwind CSS, built with [Vite](https://vite.dev)
- **Language:** [TypeScript](https://www.typescriptlang.org) throughout

## Getting Started

### Prerequisites

- Node.js 22 or later
- An OpenCode configuration at `~/.config/opencode/opencode.json`, or in the directory set by `OPENCODE_CONFIG_DIR`

### Installation

```bash
git clone https://github.com/vallzeen/provider-monitor.git
cd provider-monitor
npm ci
cp .env.example .env
```

Edit `.env` as needed. See [Environment Variables](#environment-variables).

### Development

Run the server and client in separate terminals:

```bash
npm run dev:server
npm run dev:client
```

Open `http://localhost:5173`. The Vite dev server proxies `/api` to `http://127.0.0.1:4090`.

### Production

```bash
npm run build
npm start
```

The dashboard is served at `http://127.0.0.1:4090` by default.

> **Note:** VPS mode (`DEPLOY_MODE=vps`) is implemented and covered by automated tests, but the author has never deployed it to a live server. Treat it as untested in production, and review [SECURITY.md](SECURITY.md) before exposing it to the internet.

For more detail in Indonesian, see the [development guide](docs/development-id.md). To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md). For security guidance, see [SECURITY.md](SECURITY.md).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev:server` | Start the Fastify server in watch mode |
| `npm run dev:client` | Start the Vite dev server for the client |
| `npm run build` | Build the client (`dist/client`) and server (`dist/server`) |
| `npm start` | Run the production server from `dist/` |
| `npm run typecheck` | Type-check the client and server |
| `npm test` | Run the server unit tests (use Node.js 24) |

## Environment Variables

Set these in `.env` at the project root.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4090` | HTTP server port |
| `HOST` | `127.0.0.1` | Address the server binds to; in local mode, the dashboard only responds at `localhost`, `127.0.0.1`, and `[::1]` |
| `OPENCODE_CONFIG_DIR` | `~/.config/opencode` | Directory containing the OpenCode `opencode.json` and provider `.env` |
| `DEPLOY_MODE` | `local` | Set to `vps` to enable session authentication and SSRF protection |
| `DASHBOARD_PASSWORD` | None | Dashboard password; required when `DEPLOY_MODE=vps` |
| `DASHBOARD_ORIGIN` | None | Full URLs of additional trusted origins, separated by commas, such as `https://monitor.example.com`. Recommended when `DEPLOY_MODE=vps`: the server then accepts only these hosts and local ones |
| `GEMINI_OAUTH_CLIENT_ID` | None | Google OAuth client ID; required for Gemini sign-in and token refresh |
| `GEMINI_OAUTH_CLIENT_SECRET` | None | Google OAuth client secret; required for Gemini sign-in and token refresh |
| `ANTIGRAVITY_CLI_PATH` | Auto-detected | Absolute path to the Antigravity CLI, if installed in a non-default location |

## Runtime Data

The server stores its state as JSON files in `data/`:

| Path | Contents |
| --- | --- |
| `health-history.json` | Health check and model test history |
| `gemini-accounts.json` | Gemini accounts and their OAuth tokens |
| `provider-meta.json` | Provider display names, dashboard links, and quota notes |
| `free-chinese-providers.json` | Curated provider list |
| `routing.json` | Fallback chains |
| `config-backups/` | Backups of `opencode.json` |

These files and `.env` are ignored by Git, so credentials and local data are not committed. Treat `gemini-accounts.json` and `config-backups/` as sensitive.

## License

Released under the [MIT License](LICENSE).
