// Le Loup-Garou sur le socle : salle d'attente, rôles en privé, nuit par boutons, vote par @mention, chasseur, groupes annexes, reprise, XP globale.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, PL, G, jid } from './helpers.mjs'

const b = await boot()
await import('../src/games/index.js')
const { games } = await import('../src/games/loup/state.js')
const { resumeGames } = await import('../src/games/loup/resume.js')
const { profiles } = await import('../src/games/loup/stats.js')
const { generalRanking } = await import('../src/hub/commands.js')
const sock = b.sock

const dmText = (p, re) => sock.sent.filter((r) => r.jid === jid(p) && re.test(r.content.text || ''))
const roleOf = (p) => {
  const t = dmText(p, /TON RÔLE/).at(-1)?.content.text || ''
  return /LOUP-GAROU/.test(t) ? 'loup' : /SORCIÈRE/.test(t) ? 'sorciere' : /CHASSEUR/.test(t) ? 'chasseur' : /VOYANTE/.test(t) ? 'voyante' : /GARDE/.test(t) ? 'garde' : 'autre'
}

// Lance une partie à n joueurs jusqu'à la première nuit
const start = async (n = 6, chat = G) => {
  const P = PL.slice(0, n)
  b.mark()
  await b.send(chat, P[0], '/loup')
  for (const p of P.slice(1)) await b.send(chat, p, '/join')
  await b.send(chat, P[0], '/go')
  await b.advance(4000)
  return P
}

// Répond aux cartes de nuit en attente (dernier message privé avec boutons de chaque joueur), sans rien refaire pour les cartes déjà traitées
const answered = new Set()
const answerNight = async (P, { wolfTarget } = {}) => {
  for (const p of P) {
    const card = [...sock.sent].reverse().find((r) => r.jid === jid(p) && r.content.buttons?.some((row) => row.some((x) => String(x.data).startsWith('l:'))))
    if (!card || answered.has(card)) continue
    const rows = card.content.buttons.flat()
    let btn = rows.find((x) => /:w:none$/.test(x.data)) || rows.find((x) => /:p:/.test(x.data))
    if (wolfTarget && /QUI DÉVORER/.test(card.content.text)) btn = rows.find((x) => x.text === `Joueur ${wolfTarget.slice(-2)}`) || btn
    answered.add(card)
    await b.click(jid(p), p, btn.data)
  }
}

// Avance jusqu'au débat en répondant aux cartes à mesure
const toDay = async (P, opts) => {
  for (let i = 0; i < 120 && !b.has(/DÉBAT/); i++) {
    await answerNight(P, opts)
    await b.advance(3000)
  }
}

test('salle d’attente : /loup, rejoindre, quitter, minimum de joueurs', async () => {
  b.mark()
  await b.send(G, PL[0], '/loup')
  assert.ok(b.has(/Rejoindre/) && b.has(/Démarrer/))
  await b.send(G, PL[1], '/join')
  await b.send(G, PL[2], '/join')
  await b.send(G, PL[2], '/quitter')
  assert.ok(b.has(/quitte la partie/))
  b.mark()
  await b.send(G, PL[0], '/go')
  assert.ok(b.has(/Il manque encore/))
  await b.send(G, PL[0], '/stop')
  assert.equal(games.size, 0)
})

test('distribution : chacun reçoit son rôle en privé, le groupe annonce la composition', async () => {
  const P = await start(6)
  for (const p of P) assert.equal(dmText(p, /TON RÔLE/).length, 1, `rôle de ${p}`)
  assert.ok(b.has(/Composition de la partie/))
  assert.ok(P.filter((p) => roleOf(p) === 'loup').length >= 1, 'au moins un loup')
  await b.send(G, PL[0], '/stop')
})

test('un joueur injoignable (403) est signalé dans le groupe, /role le renvoie', async () => {
  sock.failFor.add(jid(PL[5]))
  await start(6)
  assert.ok(b.has(/pas pu écrire en privé/))
  sock.failFor.delete(jid(PL[5]))
  b.mark()
  await b.advance(70000)
  const had = dmText(PL[5], /TON RÔLE/).length
  await b.send(jid(PL[5]), PL[5], '/start') // il appuie enfin sur « Démarrer » : le rôle lui arrive
  assert.equal(dmText(PL[5], /TON RÔLE/).length, had + 1)
  await b.send(G, PL[0], '/stop')
})

test('partie complète : nuit par boutons, vote par @mention, victoire du village, XP et classement', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  assert.ok(b.has(/nuit/i))
  const wolf = P.find((p) => roleOf(p) === 'loup')
  await toDay(P, { wolfTarget: P.find((p) => roleOf(p) === 'autre') })
  assert.ok(b.has(/DÉBAT/))
  // le groupe était fermé la nuit puis rouvert
  const perms = sock.ops.filter((o) => o[0] === 'setPermissions')
  assert.ok(perms.length >= 2 && perms[0][2].can_send_messages === false && perms.at(-1)[2].can_send_messages === true)
  // élection du maire puis votes : tout le monde en vie désigne un loup vivant (les loups, un villageois)
  for (let i = 0; i < 600 && !b.has(/FIN DE PARTIE/); i++) {
    const g = games.get(G)
    if (g && (g.phase === 'mayor' || g.phase === 'vote')) {
      const alive = g.players.filter((p) => p.alive)
      const w = alive.find((p) => p.role === 'loup') || alive[0]
      for (const v of alive) if (!g.votes?.has(v)) await b.vote(G, v.num, v === w ? alive.find((x) => x !== w).num : w.num)
    }
    await answerNight(P)
    await b.advance(5000)
  }
  assert.ok(b.has(/FIN DE PARTIE/))
  assert.equal(games.size, 0)
  assert.ok(profiles(G).size >= 6, 'XP enregistrée pour tous les joueurs')
  b.mark()
  await b.send(G, PL[0], '/loup top')
  assert.ok(b.has(/Classement du Loup-Garou/))
  b.mark()
  await b.send(G, PL[0], '/general')
  assert.ok(b.has(/Classement général/))
  assert.ok(generalRanking(G).length >= 6, 'les joueurs du seul Loup-Garou figurent au classement général')
  b.mark()
  await b.send(G, PL[0], '/loup stats')
  assert.ok(b.has(/Niveau \*?\d+/))
})

test('un répondre-à n’est pas un vote ; un seul @ par message', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  await toDay(P)
  const g = games.get(G)
  assert.ok(g)
  await b.advance(125000)
  assert.equal(g.phase === 'vote' || g.phase === 'mayor', true)
  const alive = g.players.filter((p) => p.alive)
  const before = g.votes.size
  await b.send(G, alive[0].num, 'je pense que c’est lui')
  assert.equal(g.votes.size, before)
  await b.send(G, alive[0].num, 'ni @a ni @b', [jid(alive[1].num), jid(alive[2].num)])
  assert.equal(g.votes.size, before, 'deux mentions : pas de vote')
  await b.vote(G, alive[0].num, alive[1].num)
  assert.equal(g.votes.size, before + 1)
  await b.send(G, PL[0], '/stop')
})

test('les morts ne parlent plus : leurs messages sont supprimés', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  await toDay(P)
  const g = games.get(G)
  const dead = g.players.find((p) => !p.alive)
  if (dead) {
    const before = sock.sent.length
    await b.send(G, dead.num, 'je vous vois !')
    assert.ok(sock.sent.slice(before).some((r) => r.content.delete), 'message supprimé')
  }
  await b.send(G, PL[0], '/stop')
  // à l'arrêt, le groupe est rouvert
  assert.equal(sock.ops.filter((o) => o[0] === 'setPermissions').at(-1)[2].can_send_messages, true)
})

test('groupes annexes : liaison /loup meute, liens à usage unique, loups retirés à la fin', async () => {
  const SIDE = '-1002000000009@g.tg'
  sock.statuses.set(`${G}|${jid(PL[0])}`, 'administrator')
  b.mark()
  await b.send(SIDE, PL[0], `/loup meute ${G.split('@')[0]}`)
  assert.ok(b.has(/relié/), 'liaison faite')
  // un message ordinaire dans le groupe annexe n'est pas traité
  b.mark()
  await b.send(SIDE, PL[1], '/join')
  assert.equal(b.texts().length, 0)
  answered.clear()
  sock.ops.length = 0
  const P = await start(8)
  assert.ok(sock.ops.some((o) => o[0] === 'inviteLink' && o[1] === SIDE), 'lien envoyé aux loups')
  for (const w of P.filter((p) => roleOf(p) === 'loup')) assert.ok(dmText(w, /t\.me\/\+/).length >= 1, 'le loup reçoit son lien en privé')
  await b.send(G, PL[0], '/stop')
  assert.ok(sock.ops.some((o) => o[0] === 'setPermissions' && o[1] === SIDE))
  b.mark()
  await b.send(SIDE, PL[0], '/loup meute delier')
  assert.ok(b.has(/délié/))
})

test('reprise après redémarrage : la partie sauvegardée repart', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  await toDay(P)
  b.crash()
  games.clear()
  b.mark()
  await resumeGames()
  await b.flush()
  assert.ok(b.has(/Le bot a redémarré/))
  assert.equal(games.size, 1)
  await b.send(G, PL[0], '/stop')
})
