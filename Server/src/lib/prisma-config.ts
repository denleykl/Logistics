import type { PoolConfig } from 'pg'

/** Turns a Prisma-style URL into `pg` pool settings. */
export function poolConfig(databaseUrl: string, caCert?: string): PoolConfig {
  const url = new URL(databaseUrl)
  const sslmode = url.searchParams.get('sslmode')
  const max = Number(url.searchParams.get('connection_limit')) || 10
  // `pg` does not understand these Prisma parameters, and treats sslmode more strictly than libpq does.
  for (const key of ['pgbouncer', 'connection_limit', 'pool_timeout', 'connect_timeout', 'schema', 'sslmode']) {
    url.searchParams.delete(key)
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  // Remote databases are always encrypted. Supabase signs its certificate with a private CA, so identity
  // is verified only when that CA is supplied (Supabase dashboard > Database > SSL configuration).
  const ssl = sslmode === 'disable' || (isLocal && !sslmode)
    ? false
    : caCert
      ? { ca: caCert.replace(/\\n/g, '\n'), rejectUnauthorized: true }
      : { rejectUnauthorized: false }
  return { connectionString: url.toString(), ssl, max, connectionTimeoutMillis: 10_000, query_timeout: 12_000, idleTimeoutMillis: 30_000 }
}
