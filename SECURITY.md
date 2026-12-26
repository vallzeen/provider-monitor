# Security Policy

## Reporting a Vulnerability

Email **naufalzanuar@naufalzan.me** with a description of the issue, steps to reproduce it, and its potential impact.

Please do not open a public issue for security vulnerabilities, and do not include real API keys or tokens in your report.

## Deployment Notes

- **VPS mode requires a password.** When `DEPLOY_MODE=vps`, you must set `DASHBOARD_PASSWORD` to a strong, unique value. Do not keep the placeholder from `.env.example`.
- **Set `DASHBOARD_ORIGIN` in VPS mode.** Use the full URL of your dashboard so the server only accepts requests for that host.
- **Local mode has no authentication.** Keep `HOST=127.0.0.1` and do not expose the dashboard to a network in this mode.
- **Use HTTPS for remote access.** Put the dashboard behind a reverse proxy with TLS or access it through an SSH tunnel.
- **Protect local data.** `.env` and `data/` can contain credentials. Do not share or commit them.
