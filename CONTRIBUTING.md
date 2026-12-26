# Contributing

Thanks for your interest in improving Provider Monitor.

## Development Setup

1. Install Node.js 24, the version used in CI. The app supports Node.js 22 or later, but one test currently fails on Node.js 22.
2. Fork and clone the repository, then install dependencies:

   ```bash
   npm ci
   cp .env.example .env
   ```

3. Start the server and client in separate terminals:

   ```bash
   npm run dev:server
   npm run dev:client
   ```

## Before Opening a Pull Request

Run the same checks used during development:

```bash
npm run typecheck
npm test
npm run build
```

- Keep each pull request focused on one change.
- Add or update tests when server behavior changes.
- Never commit `.env`, files from `data/`, API keys, tokens, or real server addresses. Keep the placeholders in `scripts/deploy-vps.ps1`.

## Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org):

```text
feat: add provider latency filter
fix(gemini): handle missing quota data
docs: clarify environment variables
```

## Security Issues

Do not report vulnerabilities in public issues. Follow [SECURITY.md](SECURITY.md) instead.
