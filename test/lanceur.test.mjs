// Lanceur /jeux à boutons, joueurs joignables dès l'inscription, profil global du Loup-Garou (prestige).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, PL, G, jid } from './helpers.mjs'

const b = await boot()
await import('../src/games/index.js')
const { games } = await import('../src/games/loup/state.js')
const sock = b.sock
const { setBotUsername } = await import('../src/telegram/messageHandler.js')
setBotUsername('jeux_test_bot')

const stopAll = async () => {
  for (let i = 0; i < 3; i++) await b.send(G, PL[0], '/stop')
  await b.advance(2000)
}

test('/jeux : un bouton par jeu, un appui ouvre la partie', async () => {
  b.mark()
  await b.send(G, PL[0], '/jeux')
  const menu = [...sock.sent].reverse().find((r) => /Les jeux du bot/.test(r.content.text || ''))
  const data = menu.content.buttons.flat().map((x) => x.data)
  assert.ok(data.includes('j:imposteur') && data.includes('j:loup'), 'un bouton par jeu')
  b.mark()
  const a = await b.click(G, PL[0], 'j:loup')
  assert.ok(a && !a.alert, 'réponse discrète')
  assert.ok(games.has(G), 'la salle du Loup-Garou est ouverte')
  assert.ok(b.has(/Joueurs \(1\//))
  // un second appui est refusé : une seule partie par groupe
  const again = await b.click(G, PL[1], 'j:imposteur')
  assert.match(again.text, /déjà en cours/)
  await stopAll()
  assert.equal(games.size, 0)
})

test('un inscrit qui n’a pas démarré le bot est signalé tout de suite, puis « prêt » quand il démarre', async () => {
  sock.failFor.add(jid(PL[1]))
  b.mark()
  await b.send(G, PL[0], '/loup')
  await b.send(G, PL[1], '/join')
  assert.ok(b.has(/pas encore démarré le bot/), 'signalé dès l’inscription')
  const warn = [...sock.sent].reverse().find((r) => /pas encore démarré/.test(r.content.text || ''))
  assert.ok(warn.content.buttons?.[0]?.[0]?.text.includes('Démarrer'), 'bouton pour démarrer le bot')
  sock.failFor.delete(jid(PL[1]))
  b.mark()
  await b.send(jid(PL[1]), PL[1], '/start')
  assert.ok(b.has(/a démarré le bot : prêt à jouer/), 'le groupe est prévenu')
  await stopAll()
})

test('prestige et classement général communs : un joueur du seul Loup-Garou y a droit', async () => {
  const { groupStats } = await import('../src/storage/scores.js')
  const { getDb } = await import('../src/storage/db.js')
  const { levelOf, canPrestige } = await import('../src/game/levels.js')
  const { generalRanking } = await import('../src/hub/commands.js')
  const CH = '-1001000000777@g.tg'
  const n = '555000111'
  // un joueur qui n'a que des parties de Loup-Garou (≈ niveau 20 : 9 500 XP)
  getDb().prepare('INSERT INTO loup_results (game_id, group_jid, num, jid, name, role, won, survived, mayor, xp, nights, players, ts) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run('t1', CH, n, `${n}@u.tg`, 'Loupiot', 'loup', 1, 1, 0, 9600, 3, 8, Date.now())
  const s = groupStats(CH).get(n)
  assert.ok(s, 'présent au profil global malgré aucune partie d’Imposteur')
  assert.equal(s.name, 'Loupiot')
  assert.ok(canPrestige(s) && levelOf(s).level >= 20)
  assert.equal(generalRanking(CH)[0].num, n)
  b.mark()
  await b.send(CH, n, '/prestige')
  assert.ok(b.has(/Prestige 1/), 'proposition de prestige')
  await b.send(CH, n, '/prestige oui')
  assert.ok(b.has(/passe \*?Prestige 1/))
  const after = groupStats(CH).get(n)
  assert.equal(after.prestige, 1)
  assert.equal(levelOf(after).level, 1, 'retour au niveau 1')
  assert.equal(generalRanking(CH)[0].prestige, 1)
})
