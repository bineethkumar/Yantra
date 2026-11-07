/**
 * Shared helpers for operator scripts. These run on a trusted operator machine,
 * never in a web app. Tokens come from that machine's environment only.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function need(name: string): string {
  const v = process.env[name];
  if (!v) { console.error(`Missing ${name}. See scripts/README.md.`); process.exit(2); }
  return v;
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function call<T>(url: string, init: RequestInit & { token: string }, label: string): Promise<T> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${init.token}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${label} failed (${res.status}): ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

// ---------------------------------------------------------------- Supabase Management API
const SB = "https://api.supabase.com/v1";
export const supabaseMgmt = {
  createProject: (body: { name: string; organization_id: string; region: string; db_pass: string }) =>
    call<{ id: string; ref?: string; status: string }>(`${SB}/projects`, { method: "POST", body: JSON.stringify(body), token: need("SUPABASE_ACCESS_TOKEN") }, "Create Supabase project"),
  project: (ref: string) => call<{ status: string }>(`${SB}/projects/${ref}`, { method: "GET", token: need("SUPABASE_ACCESS_TOKEN") }, "Get project"),
  apiKeys: (ref: string) => call<{ name: string; api_key: string }[]>(`${SB}/projects/${ref}/api-keys`, { method: "GET", token: need("SUPABASE_ACCESS_TOKEN") }, "Get API keys"),
  sql: (ref: string, query: string) => call<unknown>(`${SB}/projects/${ref}/database/query`, { method: "POST", body: JSON.stringify({ query }), token: need("SUPABASE_ACCESS_TOKEN") }, "Run SQL"),
  authConfig: (ref: string, body: Record<string, unknown>) => call<unknown>(`${SB}/projects/${ref}/config/auth`, { method: "PATCH", body: JSON.stringify(body), token: need("SUPABASE_ACCESS_TOKEN") }, "Update auth config"),
};

// ---------------------------------------------------------------- Vercel API
const VC = "https://api.vercel.com";
const team = () => (process.env.VERCEL_TEAM_ID ? `?teamId=${process.env.VERCEL_TEAM_ID}` : "");
export const vercel = {
  createProject: (body: Record<string, unknown>) => call<{ id: string; name: string }>(`${VC}/v10/projects${team()}`, { method: "POST", body: JSON.stringify(body), token: need("VERCEL_TOKEN") }, "Create Vercel project"),
  setEnv: (projectId: string, vars: { key: string; value: string; sensitive?: boolean }[]) =>
    call<unknown>(`${VC}/v10/projects/${projectId}/env${team()}${team() ? "&" : "?"}upsert=true`, {
      method: "POST",
      body: JSON.stringify(vars.map((v) => ({ key: v.key, value: v.value, type: v.sensitive ? "sensitive" : "plain", target: ["production", "preview"] }))),
      token: need("VERCEL_TOKEN"),
    }, "Set Vercel env"),
  addDomain: (projectId: string, name: string) => call<unknown>(`${VC}/v10/projects/${projectId}/domains${team()}`, { method: "POST", body: JSON.stringify({ name }), token: need("VERCEL_TOKEN") }, "Add domain"),
  deploy: (project: string, repoId: string, ref: string) =>
    call<{ id: string; url: string }>(`${VC}/v13/deployments${team()}`, { method: "POST", body: JSON.stringify({ name: project, project, target: "production", gitSource: { type: "github", repoId, ref } }), token: need("VERCEL_TOKEN") }, "Deploy"),
};

// ---------------------------------------------------------------- Control center (service role, operator machine only)
export function control() {
  const url = need("CONTROL_SUPABASE_URL");
  const key = need("CONTROL_SERVICE_ROLE_KEY");
  const rest = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetch(`${url}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers ?? {}) } });
    const text = await res.text();
    if (!res.ok) throw new Error(`Control ${path} failed (${res.status}): ${text.slice(0, 300)}`);
    return (text ? JSON.parse(text) : null) as T;
  };
  return {
    get: <T>(path: string) => rest<T>(path),
    patch: <T>(path: string, body: unknown) => rest<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
    post: <T>(path: string, body: unknown) => rest<T>(path, { method: "POST", body: JSON.stringify(body) }),
  };
}

// ---------------------------------------------------------------- tenant migrations
export const MIGRATIONS_DIR = join(import.meta.dirname, "..", "supabase", "tenant", "migrations");

export function migrationFiles(): { version: string; file: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
    .map((f) => ({ version: f.slice(0, 4), file: f, sql: readFileSync(join(MIGRATIONS_DIR, f), "utf8") }));
}

export const TRACKING_SQL = `create table if not exists public.yantra_schema_migrations (version text primary key, file text not null, applied_at timestamptz not null default now());
alter table public.yantra_schema_migrations enable row level security;
revoke all on public.yantra_schema_migrations from anon, authenticated;`;

/** Applies pending migrations in order, each in its own transaction. Returns the last applied version. */
export async function migrateTenant(ref: string, log: (m: string) => void): Promise<string> {
  await supabaseMgmt.sql(ref, TRACKING_SQL);
  const applied = (await supabaseMgmt.sql(ref, "select version from public.yantra_schema_migrations")) as { version: string }[];
  const done = new Set(applied.map((r) => r.version));
  let last = [...done].sort().at(-1) ?? "0000";
  for (const m of migrationFiles()) {
    if (done.has(m.version)) continue;
    log(`Applying ${m.file}`);
    const file = m.file.replace(/'/g, "''");
    await supabaseMgmt.sql(ref, `begin;\n${m.sql}\ninsert into public.yantra_schema_migrations(version, file) values ('${m.version}', '${file}');\ncommit;`);
    last = m.version;
  }
  return last;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
