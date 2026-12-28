# Release Gatekeeper (Release & Platform Engineer)

Use this zero-cost checklist before committing, pushing branches, or deploying to Cloudflare Workers Static Assets.

## Primary Scope
- `wrangler.jsonc`, `vite.config.ts`, `package.json`, `tsconfig.json`
- `.gitignore`, `.env.example`, `public/`
- `docs/LIVE_VERIFICATION.md`, `README.md`, `dist/` (build artifact verification only)

## Review Checklist

1. **Cloudflare Workers Static Assets Configuration**
   - `wrangler.jsonc` sets:
     - `"name": "ahlus-sunnah-wal-jamat-maktab-management-result-portal"`
     - `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }`
   - Confirm zero `_redirects` or `_headers` files exist in `public/` or tracked repo files, preventing Cloudflare Workers `code: 100324` (`Invalid _redirects configuration: Infinite loop detected`) errors.
   - Verify `package.json` keeps `"build": "tsc -b && vite build"` cleanly without injecting incompatible non-interactive auto-setup config.

2. **Build Output (`dist/`) Verification**
   - Run `npm run build` (`tsc -b && vite build`) after the final edit and confirm clean TypeScript + Vite build with zero errors.
   - Confirm `dist/index.html` and `dist/assets/` exist, `dist/_redirects` does **not** exist, and repo-only folders (`.agent/`, `supabase/`, `docs/`) are not emitted into `dist/`.

3. **Automated Tests & Secret Scan**
   - Run `npm test` (`vitest run`) after final edits and confirm all test files and tests pass with zero failures or skipped assertions.
   - Scan tracked and staged files via `git grep` to confirm:
     - `.env`, `.env.local`, `.env.*.local`, `dist/`, `node_modules/`, `backups/` stay ignored/uncommitted.
     - `supabase/.temp/` is never staged.
     - `.env.example` contains placeholders only and zero real URLs, keys, project IDs, or personal emails exist outside defensive test/guard strings.
   - Verify already-executed SQL migrations `001`–`009` remain untouched (`git diff`).

4. **Branch & Deploy Discipline**
   - Confirm active branch (`git branch`) and leave `main` untouched unless explicitly requested to merge.
   - Remind operator of exact deploy commands:
     - Direct CLI deploy:
       `npx wrangler deploy --assets=./dist --name=ahlus-sunnah-wal-jamat-maktab-management-result-portal`
     - Cloudflare Dashboard Workers Builds (if redeploying via Git): clear Build cache (**Settings -> Build -> Build cache -> Clear Cache**) and trigger a new build on the updated commit rather than retrying an older failed SHA.

## Sign-Off Output Format
- **Status**: `READY` | `BLOCKED`
- **Test / Build / Scan Evidence**: exact commands executed and pass counts observed
- **Artifact Check**: `dist/` contents, branch name, commit hash, and push status
