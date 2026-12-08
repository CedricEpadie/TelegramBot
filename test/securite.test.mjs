import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, jid } from './helpers.mjs'

const OK = '-1009000000777@g.tg'
const NO = '-1009000000778@g.tg'
const b = await boot({ env: { ALLOWED_GROUPS: '-1009000000777' } }) // identifiant donné sans « @g.tg »
const { cleanName, MAX_NAME } = await import('../src/game/players.js')
const { config } = await import('../src/config.js')
const { isGroupAllowed } = await import('../src/core/allowed.js')
const { deliver, resetTries } = await import('../src/game/broadcast.js')
const { MAX_TEXT } = await import('../src/telegram/messageHandler.js')
const { esc } = await import('../src/core/utils.js')
const { t } = await import('../src/render/kit.js')

test('groupes autorisés : un groupe non listé est ignoré (commandes et annonces)', async () => {
  assert.deepEqual(config.allowedGroups, [OK])
  assert.ok(isGroupAllowed(OK) && !isGroupAllowed(NO))
  b.mark()
  await b.send(OK, '237600000001', '/aide')
  assert.ok(b.has(/commandes/), 'groupe autorisé : réponse')
  b.mark()
  await b.send(NO, '237600000001', '/aide')
  assert.ok(!b.has(/commandes/), 'groupe non autorisé : silence')
  resetTries()
  assert.equal(await deliver(NO, 'test', async () => true), false, 'aucune annonce vers un groupe non autorisé')
  assert.equal(await deliver(OK, 'test', async () => true), true)
})

test('pseudo : longueur bornée, invisibles retirés', () => {
  assert.equal(Array.from(cleanName('A'.repeat(500))).length, MAX_NAME)
  assert.equal(cleanName('Jo​‮hn'), 'John')
  assert.equal(cleanName('😀'.repeat(100)).length > 0, true)
})

test('images : tout texte venant d’un joueur est échappé (pas d’injection SVG)', () => {
  const evil = '"><image href="file:///etc/passwd"/><script>alert(1)</script>&'
  const svg = t(10, 10, evil)
  assert.doesNotMatch(svg, /<image|<script/)
  assert.match(svg, /&lt;image/)
  assert.equal(esc(evil).includes('<'), false)
})

test('messages démesurés : tronqués avant traitement', async () => {
  assert.equal(MAX_TEXT, 1000)
  b.mark()
  await b.send(OK, '237600000002', `/aide ${'x'.repeat(100_000)}`)
  assert.ok(b.has(/Je ne connais pas la commande/), 'traité sans erreur')
  const sent = globalThis.__sock.sent.filter((m) => m.jid === OK && m.content.text).at(-1).content.text
  assert.ok(sent.length < 300, 'la réponse ne répète pas le texte démesuré')
})

test('anti-spam : la mémoire des délais ne fuit pas (nettoyage au-delà de 2000 entrées)', async () => {
  const { onCooldown } = await import('../src/core/cooldown.js')
  for (let i = 0; i < 2500; i++) onCooldown(`k${i}`, 0.001)
  await b.advance(1000)
  onCooldown('dernier', 1)
  assert.equal(onCooldown('dernier', 1), true)
})
