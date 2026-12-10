import { randomBytes } from 'node:crypto'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import pg from 'pg'

const [startupLog, exerciseSql, envFile, apiPort, dbPort] = process.argv.slice(2)
const log = readFileSync(startupLog, 'utf8').replace(/\x1b\[[0-9;]*m/g, '')
const outputField = (label) => log.split('\n').find(line => line.split('│')[1]?.trim() === label)?.split('│')[2]?.trim()
const localApi = `http://127.0.0.1:${apiPort}`
const publishable = outputField('Publishable')
const privateKey = outputField('Secret')
const db = log.match(/postgres(?:ql)?:\/\/[^\s│]+/)?.[0]
if (!db || !publishable || !privateKey || outputField('Project URL') !== localApi) {
  throw new Error('The expected local Supabase native status fields were not found')
}
const parsedDb = new URL(db)
if (!['127.0.0.1', 'localhost'].includes(parsedDb.hostname) || parsedDb.port !== dbPort || parsedDb.pathname !== '/postgres' ||
    parsedDb.username !== 'postgres' || parsedDb.search || parsedDb.hash || !parsedDb.password) {
  throw new Error('Exercise database connection fields do not identify the expected local database')
}
const ownedDatabases = realpathSync(join(dirname(startupLog), 'supabase-home', 'stacks'))
const client = new pg.Client({ host: '127.0.0.1', port: Number(dbPort), database: 'postgres', user: 'postgres', password: decodeURIComponent(parsedDb.password), ssl: false })
const accounts = Object.fromEntries(['resident', 'neighbor', 'daine-triage', 'daine-secretary', 'buna-triage', 'buna-practice', 'daine-practice', 'without-identity'].map(name => [name, randomBytes(24).toString('base64url')]))
await client.connect()
try {
  const { rows: [instance] } = await client.query("SELECT current_setting('data_directory') AS directory, host(inet_server_addr()) AS address")
  // The native gateway can forward the validated public port to another local port or Unix socket.
  if (![null, '127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(instance.address) || !realpathSync(instance.directory).startsWith(ownedDatabases + sep)) {
    throw new Error('Refusing fixture writes: PostgreSQL does not belong to this disposable stack')
  }
  for (const [account, password] of Object.entries(accounts)) {
    const result = await fetch(`${localApi}/auth/v1/admin/users`, {
      method: 'POST', redirect: 'error',
      headers: { apikey: privateKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${account}@oneindang.example`, password, email_confirm: true, user_metadata: { full_name: `Exercise ${account}` } }),
    })
    if (!result.ok) throw new Error(`Could not create local exercise account ${account} (HTTP ${result.status})`)
  }
  await client.query("SET oneindang.disposable_database = 'confirmed'")
  await client.query(readFileSync(exerciseSql, 'utf8').replace(/^\\set[^\n]*\n/, ''))
  await client.query(readFileSync(new URL('./assert-grants.sql', import.meta.url), 'utf8'))
  console.log('Disposable database path, Buna Lejos I membership, and effective practice grants verified.')
} finally {
  await client.end()
}
writeFileSync(envFile, `VITE_SUPABASE_URL=${localApi}\nVITE_SUPABASE_ANON_KEY=${publishable}\n`, { mode: 0o600, flag: 'wx' })
writeFileSync(join(dirname(envFile), 'exercise-passwords.json'), `${JSON.stringify(accounts, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
