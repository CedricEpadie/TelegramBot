import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { boot } from './helpers.mjs'

await boot()

test('état des parties : chiffré en base, relu normalement, ancien format toujours lisible', async () => {
  const { saveGameState, loadGameStates } = await import('../src/storage/games.js')
  const { getDb } = await import('../src/storage/db.js')
  const { encryptText, decryptText } = await import('../src/storage/crypto.js')
  saveGameState('-100728195555@g.tg', { word: 'Real Madrid', imposters: ['237600000001'] })
  const raw = getDb().prepare('SELECT state FROM games WHERE key = ?').get('-100728195555@g.tg').state
  assert.match(raw, /^enc:v1:/)
  assert.doesNotMatch(raw, /Real Madrid|237600000001/, 'ni le mot ni les imposteurs en clair')
  assert.equal(loadGameStates().find((s) => s.key === '-100728195555@g.tg').state.word, 'Real Madrid')
  // ancienne base : JSON en clair
  getDb().prepare('INSERT OR REPLACE INTO games (key, state, updated) VALUES (?, ?, ?)').run('-100789946511@g.tg', JSON.stringify({ word: 'x' }), Date.now())
  assert.equal(loadGameStates().find((s) => s.key === '-100789946511@g.tg').state.word, 'x')
  // chiffrement authentifié : une donnée altérée est refusée
  const bad = raw.slice(0, -6) + 'AAAAA='
  assert.throws(() => decryptText(bad))
  // deux chiffrements du même texte diffèrent (IV aléatoire)
  assert.notEqual(encryptText('a'), encryptText('a'))
  getDb().prepare('DELETE FROM games').run()
})

test('état des parties : une partie illisible (mauvaise clé) est ignorée sans faire planter la reprise', async () => {
  const { saveGameState, loadGameStates } = await import('../src/storage/games.js')
  const { getDb } = await import('../src/storage/db.js')
  const { _resetKey } = await import('../src/storage/crypto.js')
  saveGameState('-100794720791@g.tg', { word: 'secret' })
  process.env.STATE_KEY = 'une-autre-cle'
  _resetKey()
  assert.deepEqual(loadGameStates(), [])
  delete process.env.STATE_KEY
  _resetKey()
  getDb().prepare('DELETE FROM games').run()
})

test('sauvegarde de la base : vrai instantané, rotation, et restauration', async () => {
  const { execFileSync } = await import('node:child_process')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-bak-'))
  const root = path.resolve(import.meta.dirname, '..')
  const script = `
    const { getDb } = await import('./src/storage/db.js')
    const { backupNow, listBackups } = await import('./src/storage/backup.js')
    const { DatabaseSync } = await import('node:sqlite')
    getDb().prepare("INSERT INTO settings VALUES ('g', 'k', 'valeur-42')").run()
    for (let i = 0; i < 5; i++) backupNow(new Date(Date.UTC(2026, 10, 20 + i, 5, 0)))
    const list = listBackups()
    const copy = new DatabaseSync(list.at(-1).path)
    console.log(JSON.stringify({ n: list.length, first: list[0].file, last: list.at(-1).file, value: copy.prepare('SELECT value FROM settings').get().value }))`
  const env = { ...process.env, DATA_DIR: dir, DB_PATH: path.join(dir, 'imposteur.db'), BACKUP_KEEP: '3' }
  const out = JSON.parse(execFileSync('node', ['--input-type=module', '-e', script], { cwd: root, env }).toString().trim().split('\n').at(-1))
  assert.equal(out.n, 3, '3 copies conservées sur 5')
  assert.equal(out.first, 'imposteur-2026-11-22-05-00.db', 'les plus anciennes sont supprimées')
  assert.equal(out.last, 'imposteur-2026-11-24-05-00.db')
  assert.equal(out.value, 'valeur-42', 'la copie contient bien les données')

  // restauration : la base abîmée est remplacée par la copie, l’ancienne est gardée
  fs.writeFileSync(path.join(dir, 'imposteur.db'), 'abîmée')
  fs.writeFileSync(path.join(dir, 'imposteur.db-wal'), 'journal périmé')
  const msg = execFileSync('node', ['scripts/restore.js', out.last], { cwd: root, env }).toString()
  assert.match(msg, /Base restaurée/)
  assert.equal(fs.existsSync(path.join(dir, 'imposteur.db-wal')), false, 'ancien journal supprimé')
  assert.equal(fs.readFileSync(path.join(dir, 'imposteur.db.avant-restauration'), 'utf8'), 'abîmée')
  const { DatabaseSync } = await import('node:sqlite')
  assert.equal(new DatabaseSync(path.join(dir, 'imposteur.db')).prepare('SELECT value FROM settings').get().value, 'valeur-42')
})

// ── Sonde de santé (Docker) ──────────────────────────────────────────────────
const { healthStatus } = await import('../src/core/heartbeat.js')
test('healthStatus : sain, bloqué, déconnecté trop longtemps', () => {
  const now = 1_000_000_000
  assert.equal(healthStatus(null, now).ok, false)
  assert.equal(healthStatus({ ts: now - 10_000, connected: true, since: now - 5000 }, now).ok, true)
  assert.equal(healthStatus({ ts: now - 300_000, connected: true, since: now - 400_000 }, now).ok, false) // plus de battement
  assert.equal(healthStatus({ ts: now - 5000, connected: false, since: now - 5 * 60_000 }, now).ok, true) // reconnexion en cours
  assert.equal(healthStatus({ ts: now - 5000, connected: false, since: now - 20 * 60_000 }, now).ok, false) // déconnecté trop longtemps
})

// ── Alertes aux admins ───────────────────────────────────────────────────────
const alerts = await import('../src/core/alerts.js')
test('alertes : regroupées, dédoublonnées, envoyées une seule fois', async () => {
  alerts._reset()
  assert.equal(alerts.queueAlert('a', 'A', { now: 0 }), true)
  assert.equal(alerts.queueAlert('a', 'A bis', { cooldownMin: 30, now: 60_000 }), false) // trop récente
  assert.equal(alerts.queueAlert('b', 'B', { now: 60_000 }), true)
  const sent = []
  assert.equal(await alerts.flushAlerts(async (t) => sent.push(t)), 2)
  assert.deepEqual(sent, ['A\n\nB'])
  assert.equal(await alerts.flushAlerts(async (t) => sent.push(t)), 0) // file vidée
  assert.equal(alerts.queueAlert('a', 'A', { now: 31 * 60_000 }), true) // après le délai : de nouveau permise
})
