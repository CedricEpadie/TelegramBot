// 📈 Statistiques du Loup-Garou (table loup_results) et XP : l'XP gagnée ici s'ajoute à celle de L'Imposteur (un seul niveau par joueur).
import { getDb } from '../../storage/db.js'
import { groupStats } from '../../storage/scores.js'
import { levelOf } from '../../game/levels.js'
import { XP } from './config.js'
import { didWin } from './roles.js'

export const xpForGame = ({ won, role, survived, mayor }) => XP.game + (won ? XP.win + (role === 'loup' ? XP.wolfWin : 0) : 0) + (survived ? XP.survive : 0) + (mayor ? XP.mayor : 0)

// XP gagnée au Loup-Garou : Map numéro → { xp, jid, name } (utilisé par le profil global, voir hub/registry.js)
export const profiles = (chat) => {
  const rows = getDb()
    .prepare(
      `SELECT num, SUM(xp) AS xp, (SELECT r2.jid FROM loup_results r2 WHERE r2.group_jid = r.group_jid AND r2.num = r.num ORDER BY r2.id DESC LIMIT 1) AS jid,
        (SELECT r2.name FROM loup_results r2 WHERE r2.group_jid = r.group_jid AND r2.num = r.num AND r2.name != '' ORDER BY r2.id DESC LIMIT 1) AS name
       FROM loup_results r WHERE group_jid = ? GROUP BY num`
    )
    .all(chat)
  return new Map(rows.map((r) => [r.num, { xp: r.xp, jid: r.jid, name: r.name || '' }]))
}

// Enregistre une partie terminée (winner : 'village' | 'loups' | 'egalite'). Retourne la progression de chacun :
// [{ p, gain, levelBefore, level }] — le niveau est celui du profil global (tous jeux confondus).
export const recordGame = (g, winner, now = Date.now()) => {
  const d = getDb()
  const before = groupStats(g.key)
  const xpBefore = new Map([...profiles(g.key)].map(([n, x]) => [n, x.xp]))
  const put = d.prepare(
    `INSERT OR IGNORE INTO loup_results (game_id, group_jid, num, jid, name, role, won, survived, mayor, xp, nights, players, ts, death_kind, death_night, messages)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const putVote = d.prepare('INSERT INTO loup_votes (game_id, group_jid, night, voter, target, voter_role, target_role, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  const progress = []
  d.exec('BEGIN')
  try {
    for (const p of g.players) {
      const won = didWin(p.role, winner)
      const gain = xpForGame({ won, role: p.role, survived: p.alive, mayor: !!p.wasMayor })
      put.run(String(g.gameId), g.key, p.num, p.jid, p.name || '', p.role, won ? 1 : 0, p.alive ? 1 : 0, p.wasMayor ? 1 : 0, gain, g.nightNo || 0, g.players.length, now, p.death?.kind ?? null, p.death?.no ?? null, p.msgs ?? 0)
      const base = before.get(p.num) || {}
      const x0 = xpBefore.get(p.num) || 0
      progress.push({ p, gain, levelBefore: levelOf({ ...base, xpOther: x0 }).level, level: levelOf({ ...base, xpOther: x0 + gain }).level })
    }
    for (const v of g.voteLog || []) putVote.run(String(g.gameId), g.key, v.night, v.voter.num, v.target.num, v.voter.role ?? null, v.target.role ?? null, now)
    d.exec('COMMIT')
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
  return progress
}

// Classement du groupe : victoires, puis taux de victoire, puis moins de parties. `since` : début de la période (ms).
export const topOf = (chat, { since = 0, camp = null, limit = 10 } = {}) => {
  const campSql = camp === 'loup' ? "AND role = 'loup'" : camp === 'village' ? "AND role != 'loup'" : ''
  const rows = getDb()
    .prepare(
      `SELECT num, MAX(jid) AS jid, COUNT(*) AS played, SUM(won) AS wins, SUM(xp) AS xp,
        (SELECT r2.name FROM loup_results r2 WHERE r2.group_jid = r.group_jid AND r2.num = r.num AND r2.name != '' ORDER BY r2.id DESC LIMIT 1) AS name
       FROM loup_results r WHERE group_jid = ? AND ts >= ? ${campSql}
       GROUP BY num ORDER BY wins DESC, (SUM(won) * 1.0 / COUNT(*)) DESC, played ASC, num ASC LIMIT ?`
    )
    .all(chat, since, limit)
  return rows
}

// Derniers rôles reçus (le plus récent d'abord) et dernier nom connu : pour la carte de stats
export const recentRolesOf = (chat, num, limit = 6) => getDb().prepare('SELECT role FROM loup_results WHERE group_jid = ? AND num = ? ORDER BY id DESC LIMIT ?').all(chat, num, limit).map((r) => r.role)
export const nameOf = (chat, num) => getDb().prepare("SELECT name FROM loup_results WHERE group_jid = ? AND num = ? AND name != '' ORDER BY id DESC LIMIT 1").get(chat, num)?.name || ''

// Statistiques d'un joueur (ou null s'il n'a jamais terminé de partie ici)
export const statsOf = (chat, num) => {
  const d = getDb()
  const rows = d.prepare('SELECT role, won, survived, mayor, xp FROM loup_results WHERE group_jid = ? AND num = ? ORDER BY id').all(chat, num)
  if (!rows.length) return null
  const roles = {}
  let streak = 0
  let best = 0
  for (const r of rows) {
    roles[r.role] = (roles[r.role] || 0) + 1
    streak = r.won ? streak + 1 : 0
    best = Math.max(best, streak)
  }
  const wins = rows.filter((r) => r.won)
  return {
    played: rows.length,
    wins: wins.length,
    winsWolf: wins.filter((r) => r.role === 'loup').length,
    winsVillage: wins.filter((r) => r.role !== 'loup').length,
    survived: rows.filter((r) => r.survived).length,
    mayor: rows.filter((r) => r.mayor).length,
    xp: rows.reduce((n, r) => n + r.xp, 0),
    streak,
    bestStreak: best,
    roles,
  }
}
