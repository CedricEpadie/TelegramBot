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

const dmText = (p, re) => sock.sent.filter((r) => r.jid === jid(p) && re.test(r.content.text || r.content.caption || ''))
const roleOf = (p) => {
  const t = dmText(p, /TON RÔLE/).at(-1)?.content.caption || ''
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
    if (wolfTarget && /QUI DÉVORER/.test(card.content.text || card.content.caption)) btn = rows.find((x) => x.text === `Joueur ${wolfTarget.slice(-2)}`) || btn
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

// Joue la partie jusqu'au bout : à chaque étape, les joueurs en vie votent pour un loup vivant (les loups, pour un villageois)
const playOut = async (P) => {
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
  await playOut(P)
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
  assert.ok(b.hasInImage(/NIVEAU \d+/), 'la carte de stats est une image')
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

test('revanche : mêmes joueurs, d’autres loups, réservée aux joueurs de la dernière partie', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  const wolves = P.filter((p) => roleOf(p) === 'loup')
  await toDay(P)
  await playOut(P)
  assert.ok(b.has(/FIN DE PARTIE/))
  b.mark()
  await b.send(G, PL[12], '/loup revanche')
  assert.ok(b.has(/Seuls les joueurs de la dernière partie/))
  b.mark()
  await b.send(G, PL[1], '/loup revanche')
  assert.ok(b.has(/REVANCHE/))
  const g = games.get(G)
  assert.equal(g.players.length, 6, 'tout le monde est réinscrit')
  assert.equal(g.avoidWolves.size, wolves.length)
  b.mark()
  await b.send(G, PL[0], '/loup go') // seul le lanceur (PL[1]) peut lancer
  assert.ok(b.has(/Seul le lanceur/))
  await b.send(G, PL[1], '/stop')
  assert.equal(games.size, 0)
})

test('paris des spectateurs : un seul pari, réservé aux non-joueurs, résultat annoncé et classement des voyants', async () => {
  answered.clear()
  const P = await start(6)
  await b.advance(26000)
  assert.ok(b.has(/pariez sur un loup/))
  const spectator = PL[10]
  b.mark()
  await b.send(G, P[0], `/loup parier @${P[1]}`, [jid(P[1])])
  assert.ok(b.has(/réservés aux spectateurs/))
  b.mark()
  await b.send(G, spectator, `/loup parier @${P[1]}`, [jid(P[1])])
  assert.ok(dmText(spectator, /Pari enregistré/).length >= 1, 'confirmation en privé')
  await b.send(G, spectator, `/loup parier @${P[2]}`, [jid(P[2])])
  assert.equal(games.get(G).bets.length, 1, 'un seul pari par spectateur')
  await toDay(P)
  await playOut(P)
  assert.ok(b.has(/Paris des spectateurs/))
  b.mark()
  await b.send(G, PL[0], '/loup voyants')
  assert.ok(b.has(/Classement des voyants/))
})

test('surnoms et titres : le surnom vient des statistiques, les titres de seuils chiffrés', async () => {
  const { getDb } = await import('../src/storage/db.js')
  const { refreshStyles, styleInfoOf, titleStats } = await import('../src/games/loup/insights.js')
  const { titleProgress } = await import('../src/games/loup/titles.js')
  const chat = '-1005550000001@g.tg'
  const put = getDb().prepare("INSERT INTO loup_results (game_id, group_jid, num, jid, name, role, won, survived, mayor, xp, nights, players, ts, death_kind, death_night, messages) VALUES (?, ?, '77', '77@u.tg', 'Awa', 'loup', 1, 1, 0, 50, 3, 8, ?, NULL, NULL, 12)")
  assert.equal(styleInfoOf(chat, '77').style, null, 'pas de surnom sans partie')
  for (let i = 0; i < 6; i++) put.run(`g${i}`, chat, 1000 + i)
  const changes = refreshStyles(chat, ['77'])
  assert.equal(changes.length, 1)
  assert.ok(changes[0].first && changes[0].reason.length > 0)
  assert.equal(styleInfoOf(chat, '77').id, changes[0].to, 'surnom mémorisé')
  assert.equal(refreshStyles(chat, ['77']).length, 0, 'inchangé : rien à annoncer')
  const t = titleProgress(titleStats(chat, '77'))
  assert.ok(t.earned.some((x) => x.id === 'menteur'), '6 victoires en loup : Menteur né')
  assert.ok(t.next, 'un prochain titre est proposé')
  b.mark()
  await b.send(chat, '77', '/loup stats')
  assert.ok(b.hasInImage(/Prochain titre|SURNOM/) || b.hasInImage(/Menteur/), 'surnom et titres sur la carte')
})

test('tout en image : règles, rôles, composition, cartes de nuit, récap et podium', async () => {
  answered.clear()
  b.mark()
  await b.send(G, PL[0], '/loup regles')
  assert.ok(b.hasInImage(/RÈGLES DU LOUP-GAROU/), '/loup regles est une image')
  b.mark()
  await b.send(G, PL[0], '/loup roles')
  assert.equal(b.inImages().length, 2, '/loup roles : la carte des rôles puis la composition')
  assert.ok(b.hasInImage(/LES RÔLES/) && b.hasInImage(/COMPOSITION/))
  const P = await start(6)
  await b.advance(26000)
  assert.ok(b.hasInImage(/COMPOSITION/), 'composition de la partie en image')
  const cards = sock.sent.filter((r) => r.content.image && r.content.buttons?.length && /QUI /.test(r.content.caption || ''))
  assert.ok(cards.length >= 1, 'les cartes de choix de la nuit sont des images avec boutons')
  assert.ok(cards.every((c) => c.photo !== false))
  await toDay(P, { wolfTarget: P.find((p) => roleOf(p) === 'autre') })
  await playOut(P)
  assert.ok(b.hasInImage(/GAGNE|ÉGALITÉ/), 'récap de fin en image')
  assert.ok(b.hasInImage(/CLASSEMENT DU GROUPE/), 'podium en image après la partie')
})
