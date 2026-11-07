# Operator scripts

Run these from a trusted machine. Tokens stay in that machine's environment
(a password manager CLI or a `.env` file you never commit).

| Variable | What it is |
| --- | --- |
| `CONTROL_SUPABASE_URL`, `CONTROL_SERVICE_ROLE_KEY` | The control center project |
| `SUPABASE_ACCESS_TOKEN` | Supabase personal access token (Management API) |
| `SUPABASE_ORG_ID` | Organization new company projects are created in |
| `VERCEL_TOKEN`, `VERCEL_TEAM_ID` | Vercel token (scoped to the team) |
| `YANTRA_GITHUB_REPO_ID`, `YANTRA_GIT_REF` | Repo Vercel deploys from, and branch (default `main`) |

```bash
npm run tenant:create -- --job <provisioning job id>      # new company, resumable
npm run tenants:migrate -- --wave 0 --dry-run             # see who needs the latest schema
npm run tenants:migrate -- --wave 0                       # internal test company first
npm run tenants:migrate -- --tenant <slug>                # one company
```

`tenant:create` writes the company's field-encryption key once to `.secrets/`.
Move it to your password manager and delete the file.
