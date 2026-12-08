$ErrorActionPreference = 'Stop'

git switch main
if ($LASTEXITCODE -ne 0) { throw 'Unable to switch to main.' }

git merge feat/core-auth feat/sync-engine feat/pollers feat/ui-dashboard --no-edit
if ($LASTEXITCODE -ne 0) { throw 'Worktree merge failed.' }

npm run build
if ($LASTEXITCODE -ne 0) { throw 'Project build failed.' }
