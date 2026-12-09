// Le socle « jeux » : registre, menu /jeux, un seul jeu par groupe, aiguillage des raccourcis, commandes du bot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, PL, G, jid } from './helpers.mjs'

const b = await boot()
const { registerGame, unregisterGame, activeGameOf, gameForShortcut, lastGameOf, markLastGame } = await import('../src/hub/registry.js')
const { commandMenu } = await import('../src/hub/menu.js')
await import('../src/games/index.js')

// Un faux jeu qui respecte le contrat : on vérifie que le socle ne dépend pas de L'Imposteur
const FAKE = '-1007777777@g.tg'
const running = new Set()
const calls = []
const fake = {
  id: 'fake',
  name: 'Jeu Test',
  emoji: '🧪',
  tagline: 'pour les tests',
  words: ['test2'],
  available: true,
  players: { min: 2, max: 5 },
  getGame: (chat) => (running.has(chat) ? { key: chat, starter: { ids: new Set() } } : undefined),
  subcommands: new Map([['go', { name: 'go', run: (c) => calls.push(['sub-go', c.chat]) }]]),
  shortcuts: new Map([['go', { name: 'go', run: (c) => calls.push(['go', c.chat]) }]]),
  open: { run: (c) => calls.push(['open', c.chat]) },
  isOpenWord: (w) => !w,
  menu: { go2: 'x' },
}

test('/jeux : liste les jeux, dit lequel est en cours ; Loup-Garou y figure', async () => {
  b.mark()
  await b.send(G, PL[0], '/jeux')
  assert.ok(b.has(/L’Imposteur/))
  assert.ok(b.has(/Loup-Garou/) && !b.has(/Bientôt disponible/))
  assert.ok(b.has(/Aucune partie en cours/))
  b.mark()
  await b.send(G, PL[0], '/imposteur')
  b.mark()
  await b.send(G, PL[1], '/jeux')
  assert.ok(b.has(/Ici : \*L’Imposteur\* est en cours/))
  await b.send(G, PL[0], '/stop')
})

test('/loup ouvre une salle de Loup-Garou ; /imposteur est alors refusé ; /stop la ferme', async () => {
  b.mark()
  await b.send(G, PL[0], '/loup')
  assert.ok(b.has(/Rejoindre/))
  assert.equal(activeGameOf(G).id, 'loup')
  b.mark()
  await b.send(G, PL[1], '/imposteur')
  assert.ok(b.has(/Loup-Garou est en cours/))
  await b.send(G, PL[0], '/stop')
  assert.equal(activeGameOf(G), undefined)
})

test('un seul jeu par groupe : un autre jeu en cours bloque /imposteur et /revanche', async () => {
  registerGame(fake)
  running.add(FAKE)
  try {
    b.mark()
    await b.send(FAKE, PL[0], '/imposteur')
    assert.ok(b.has(/Jeu Test est en cours/))
    b.mark()
    await b.send(FAKE, PL[0], '/revanche')
    assert.ok(b.has(/Jeu Test est en cours/))
    assert.equal(activeGameOf(FAKE).id, 'fake')
    assert.equal(activeGameOf(G)?.id === 'fake', false, 'les autres groupes ne sont pas concernés')
  } finally {
    running.delete(FAKE)
    unregisterGame('fake')
  }
})

test('raccourcis : /go vise la partie en cours du groupe, quel que soit le jeu ; « /<jeu> <sous-commande> » vise ce jeu', async () => {
  registerGame(fake)
  calls.length = 0
  try {
    running.add(FAKE)
    await b.send(FAKE, PL[0], '/go')
    assert.deepEqual(calls.pop(), ['go', FAKE])
    await b.send(FAKE, PL[0], '/test2 go')
    assert.deepEqual(calls.pop(), ['sub-go', FAKE])
    await b.send(FAKE, PL[0], '/test2')
    assert.deepEqual(calls.pop(), ['open', FAKE])
    running.delete(FAKE)
    // plus de partie : le dernier jeu joué dans le groupe prend le relais
    markLastGame(FAKE, 'fake')
    assert.equal(lastGameOf(FAKE).id, 'fake')
    assert.equal(gameForShortcut(FAKE, 'go').id, 'fake')
    assert.equal(gameForShortcut(FAKE, 'top').id, 'imposteur', 'raccourci que le dernier jeu ne connaît pas : un jeu qui le connaît répond')
    assert.equal(gameForShortcut('-100999@g.tg', 'go').id, 'imposteur', 'groupe neuf : premier jeu disponible')
  } finally {
    running.delete(FAKE)
    unregisterGame('fake')
  }
})

test('ouvrir une partie mémorise le jeu du groupe', async () => {
  const chat = '-1008888888@g.tg'
  await b.send(chat, PL[0], '/imposteur')
  assert.equal(lastGameOf(chat).id, 'imposteur')
  await b.send(chat, PL[0], '/stop')
})

test('commandes du bot : /id (groupe et privé), /start en privé, /aide', async () => {
  b.mark()
  await b.send(G, PL[0], '/id')
  assert.ok(b.has(/Identifiant de ce groupe/))
  b.mark()
  await b.send(jid(PL[3]), PL[3], '/start')
  assert.ok(b.has(/Bienvenue/) && b.has(/\/jeux/))
  b.mark()
  await b.send(G, PL[0], '/aide')
  assert.ok(b.has(/\/jeux/))
})

test('menu Telegram : /jeux et /imposteur, et /loup', () => {
  const names = commandMenu().map((c) => c.command)
  assert.ok(names.includes('jeux') && names.includes('imposteur') && names.includes('id') && names.includes('top'))
  assert.ok(names.includes('loup') && names.includes('vivants'))
  assert.equal(new Set(names).size, names.length, 'aucun doublon')
  assert.ok(names.length <= 100)
})
