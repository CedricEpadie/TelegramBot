// 🤝 Vie sociale du Loup-Garou : paris des spectateurs et dernière composition (revanche).
import { getDb } from '../../storage/db.js'
import { say } from './io.js'
import { P } from './config.js'
import { tag } from '../../core/utils.js'

// ───────── Dernière composition du groupe (revanche) ─────────
export const saveLastRoster = (g, at = Date.now()) => {
  const players = g.players.map((p) => ({ num: p.num, jid: p.jid, dm: p.dm, ids: [...p.ids], name: p.name || '' }))
  const wolves = g.players.filter((p) => p.role === 'loup').map((p) => p.num)
  getDb()
    .prepare(
      `INSERT INTO loup_roster (group_jid, at, starter, players, wolves) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (group_jid) DO UPDATE SET at = excluded.at, starter = excluded.starter, players = excluded.players, wolves = excluded.wolves`
    )
    .run(g.key, at, g.starter?.num ?? null, JSON.stringify(players), JSON.stringify(wolves))
}

// { at, starter, players: [{ num, jid, dm, ids: Set, name }], wolves: Set(num) } ou null
export const lastRosterOf = (chat) => {
  const r = getDb().prepare('SELECT * FROM loup_roster WHERE group_jid = ?').get(chat)
  if (!r) return null
  return { at: r.at, starter: r.starter, players: JSON.parse(r.players).map((p) => ({ ...p, ids: new Set(p.ids) })), wolves: new Set(JSON.parse(r.wolves)) }
}

// ───────── Paris des spectateurs ─────────
// g.bets : [{ num, jid, name, target }] (un pari par spectateur ; target = numéro du joueur désigné comme loup)
export const settleBets = (g, ts = Date.now()) => {
  const bets = g.bets || []
  if (!bets.length) return []
  const d = getDb()
  const put = d.prepare('INSERT INTO loup_bets (game_id, group_jid, num, jid, name, target, target_role, correct, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  const out = []
  for (const b of bets) {
    const target = g.players.find((p) => p.num === b.target)
    if (!target) continue
    const correct = target.role === 'loup'
    put.run(String(g.gameId), g.key, b.num, b.jid, b.name || '', b.target, target.role ?? null, correct ? 1 : 0, ts)
    out.push({ num: b.num, jid: b.jid, name: b.name || '', target, correct })
  }
  return out
}

// Classement des voyants (bons paris, puis taux de réussite, puis moins de paris)
export const voyantsTop = (chat, since = 0, n = 10) =>
  getDb()
    .prepare(
      `SELECT num, MAX(jid) AS jid, COUNT(*) AS played, SUM(correct) AS wins,
        (SELECT b2.name FROM loup_bets b2 WHERE b2.group_jid = b.group_jid AND b2.num = b.num AND b2.name != '' ORDER BY b2.id DESC LIMIT 1) AS name
       FROM loup_bets b WHERE group_jid = ? AND ts >= ?
       GROUP BY num ORDER BY wins DESC, (SUM(correct) * 1.0 / COUNT(*)) DESC, played ASC, num ASC LIMIT ?`
    )
    .all(chat, since, n)

// Annonce d'ouverture des paris (après la distribution des rôles)
export const openBets = async (g) => {
  g.bets = g.bets || []
  g.betsOpen = true
  await say(g.key, `🔮 *Spectateurs*, pariez sur un loup : *${P}loup parier @joueur* (je vous confirme en privé). Les paris ferment à la fin du premier vote • 🏅 *${P}loup voyants*`)
}

// En fin de partie : résultat des paris (annoncé) puis enregistrement de la composition (pour /loup revanche). Protégé : jamais bloquant.
export const closingExtras = async (g) => {
  try {
    const results = settleBets(g)
    if (results.length) {
      const hits = results.filter((r) => r.correct)
      const shown = hits.slice(0, 5)
      const who = hits.length ? `${hits.length > 1 ? `${hits.length} ont` : '1 a'} deviné un loup : ${shown.map((h) => tag(h.jid)).join(', ')}${hits.length > shown.length ? '…' : ''}` : 'personne n’a deviné un loup !'
      await say(g.key, `🔮 *Paris des spectateurs* — ${results.length} pari${results.length > 1 ? 's' : ''} : ${who}\n🏅 *${P}loup voyants* : le classement des voyants`, shown.map((h) => h.jid))
    }
  } catch (e) {
    console.warn('[loup] paris non enregistrés :', e.message)
  }
  try {
    saveLastRoster(g)
  } catch (e) {
    console.warn('[loup] composition non enregistrée :', e.message)
  }
}
