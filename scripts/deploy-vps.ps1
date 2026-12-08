$ErrorActionPreference = 'Stop'

npm run build
if ($LASTEXITCODE -ne 0) { throw 'Project build failed.' }

scp -r dist package.json package-lock.json data ecosystem.config.cjs .env.example user@your-vps-host:~/opencode-monitor/
if ($LASTEXITCODE -ne 0) { throw 'VPS deployment via scp failed.' }
