/**
 * Reads environment variables lazily and fails loudly if one is missing,
 * instead of silently running with an empty key.
 */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See apps/web/.env.example.`);
  return v;
}

export const env = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  serviceRoleKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  siteUrl: () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  encryptionKey: (version: string) => required(`FIELD_ENCRYPTION_KEY_${version.toUpperCase()}`),
  encryptionActive: () => process.env.FIELD_ENCRYPTION_ACTIVE ?? "v1",
};
