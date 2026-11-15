import { readdir, readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from './database.js'

const migrationsPath = fileURLToPath(new URL('../migrations/', import.meta.url))
const migrationFiles = (await readdir(migrationsPath))
  .filter((file) => file.endsWith('.sql'))
  .sort()
const client = await pool.connect()

try {
  await client.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id text PRIMARY KEY,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  )

  for (const file of migrationFiles) {
    const id = basename(file, '.sql')
    const existing = await client.query('SELECT 1 FROM schema_migrations WHERE id = $1', [id])
    if (existing.rowCount) {
      console.info(`Migration ${id} is already applied.`)
      continue
    }

    const sql = await readFile(join(migrationsPath, file), 'utf8')
    await client.query('BEGIN')
    try {
      await client.query(sql)
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [id])
      await client.query('COMMIT')
      console.info(`Migration ${id} completed.`)
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    }
  }
} catch (error) {
  console.error('Database migration failed.', error)
  process.exitCode = 1
} finally {
  client.release()
  await pool.end()
}
