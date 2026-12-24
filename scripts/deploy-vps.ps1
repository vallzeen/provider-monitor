$ErrorActionPreference = 'Stop'

# Placeholder: isi nilai asli secara lokal sebelum deploy, jangan di-commit.
$VpsUser = "user"
$VpsHost = "your-vps-host"

npm run build
if ($LASTEXITCODE -ne 0) { throw 'Project build failed.' }

scp -r dist package.json package-lock.json data ecosystem.config.cjs .env.example "${VpsUser}@${VpsHost}:~/opencode-monitor/"
if ($LASTEXITCODE -ne 0) { throw 'VPS deployment via scp failed.' }
