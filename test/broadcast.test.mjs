import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, jid } from './helpers.mjs'

const b = await boot() // horloge virtuelle : 14 novembre 2023
const scores = await import('../src/storage/scores.js')
const { announceUpdates } = await import('../src/game/updates.js')
const { announceSeasons, remindWeek } = await import('../src/game/seasons.js')
const { announceSeasonEnd } = await import('../src/game/saisons.js')
const { resetTries, MAX_TRIES } = await import('../src/game/broadcast.js')
const { getSetting, markChat } = await import('../src/storage/settings.js')
const { config } = await import('../src/config.js')

const G = ['A', 'B', 'C'].map((x) => `-100900000000${x === 'A' ? 1 : x === 'B' ? 2 : 3}@g.tg`)
const NEW = '-100000000199@g.tg' // le bot y est, mais aucune partie terminée
const row = (n) => ({ num: n, jid: jid(n), name: 'X', role: 'civil', won: true, points: 3 })
const lastWeek = new Date(2023, 10, 7, 12).getTime()
for (const [i, g] of G.entries()) scores.recordGame(g, `b${i}`, [row('237688880001'), { ...row('237688880002'), points: 1 }], lastWeek)

test('un groupe en échec n’empêche pas les autres et n’est pas marqué « fait » ; retenté ensuite', async () => {
  const sock = globalThis.__sock
  sock.failFor.add(G[0])
  b.mark()
  assert.equal(await announceSeasons(), 2, 'les groupes B et C reçoivent leur résumé malgré l’échec de A')
  assert.equal(getSetting(G[0], 'season_announced'), null, 'A : pas marqué fait')
  assert.equal(getSetting(G[1], 'season_announced'), '2023-11-06')
  sock.failFor.clear()
  await b.advance(11 * 60_000)
  assert.equal(await announceSeasons(), 1, 'A est retenté et reçoit son résumé')
  assert.equal(getSetting(G[0], 'season_announced'), '2023-11-06')
  assert.equal(await announceSeasons(), 0)
})

test('nouveautés : aussi pour un groupe où le bot est présent sans partie terminée ; échec = retenté', async () => {
  markChat(NEW, true) // groupes où le bot a été ajouté (Telegram ne permet pas de les lister)
  markChat(G[0], true)
  globalThis.__sock.failFor.add(NEW)
  b.mark()
  const first = await announceUpdates({ current: '2.4.0', pause: false })
  assert.equal(first, 3, 'les 3 groupes avec parties ; NEW échoue')
  assert.equal(getSetting(NEW, 'changelog_seen'), null)
  globalThis.__sock.failFor.clear()
  await b.advance(11 * 60_000)
  assert.equal(await announceUpdates({ current: '2.4.0', pause: false }), 1)
  assert.equal(getSetting(NEW, 'changelog_seen'), '2.4.0')
  assert.ok(globalThis.__sock.sent.some((m) => m.jid === NEW && /Nouveautés/.test(m.content.text || '')))
  assert.equal(await announceUpdates({ current: '2.4.0', pause: false }), 0)
})

test('fin de saison : retenté tant que l’envoi échoue, puis une seule fois', async () => {
  config.seasons.anchor = '2023-10-16' // saison 1 : du 16 octobre au 12 novembre ; le 14 novembre, la saison 2 a commencé
  const now = new Date(Date.now())
  const SG = '-100000000150@g.tg'
  scores.recordGame(SG, 'se1', [row('237688880003')], new Date(2023, 10, 1, 12).getTime())
  globalThis.__sock.failFor.add(SG)
  const n1 = await announceSeasonEnd(now)
  assert.equal(getSetting(SG, 'saison_closed', 0) >= 1, false, 'échec : saison non clôturée')
  globalThis.__sock.failFor.clear()
  await b.advance(11 * 60_000)
  const n2 = await announceSeasonEnd(now)
  assert.ok(n2 >= 1 && n1 < n2 + 5)
  assert.equal(Number(getSetting(SG, 'saison_closed', 0)), 1)
  assert.equal(await announceSeasonEnd(now), 0)
})

test('abandon après MAX_TRIES échecs consécutifs (jusqu’au redémarrage)', async () => {
  resetTries()
  const D = '-100000000160@g.tg'
  scores.recordGame(D, 'd1', [row('237688880004')], Date.now())
  globalThis.__sock.failFor.add(D)
  for (let i = 0; i < MAX_TRIES + 2; i++) {
    await announceUpdates({ current: '2.4.1', pause: false })
    await b.advance(11 * 60_000)
  }
  globalThis.__sock.failFor.clear()
  assert.equal(getSetting(D, 'changelog_seen'), null)
  assert.equal(await announceUpdates({ current: '2.4.1', pause: false }), 0, 'on a cessé d’insister')
  resetTries()
  assert.ok((await announceUpdates({ current: '2.4.1', pause: false })) >= 1, 'après redémarrage : réessai')
})
