// 💾 Sauvegarde des parties en cours (table loup_saves) pour les reprendre après un redémarrage.
// On sauvegarde à des points sûrs (début de nuit, début de jour) : la reprise recommence la phase depuis son début.
import { getDb } from '../../storage/db.js'

// Convertit une partie en données JSON (les Map/Set/objets joueurs deviennent des numéros)
const serialize = (g, resumeAt) => ({
  v: 1,
  key: g.key,
  gameId: g.gameId,
  resumeAt, // 'night' (rejouer la prochaine nuit) ou 'day' (rejouer le jour en cours)
  savedAt: Date.now(),
  starter: g.starter?.num ?? null,
  nightNo: g.nightNo || 0,
  witch: g.witch,
  lastProtected: g.lastProtected?.num ?? null,
  mayor: g.mayor?.num ?? null,
  deadNoticed: !!g.deadNoticed,
  locked: !!g.locked,
  perms: g.perms || null,
  avoidWolves: [...(g.avoidWolves || [])],
  bets: g.bets || [],
  betsOpen: !!g.betsOpen,
  voteLog: (g.voteLog || []).map((v) => ({ night: v.night, voter: v.voter.num, target: v.target.num })),
  players: g.players.map((p) => ({
    num: p.num, jid: p.jid, dm: p.dm, ids: [...p.ids], name: p.name, role: p.role, alive: p.alive,
    warnedDead: !!p.warnedDead, wasMayor: !!p.wasMayor, death: p.death || null, msgs: p.msgs || 0,
  })),
  deadGroup: g.deadGroup ? { jid: g.deadGroup.jid, added: [...g.deadGroup.added].map((p) => p.num) } : null,
  wolfGroup: g.wolfGroup ? { jid: g.wolfGroup.jid, present: g.wolfGroup.present, removed: [...g.wolfGroup.removed].map((p) => p.num), perms: g.wolfGroup.perms || null } : null,
})

export const saveGame = (g, resumeAt) => {
  const s = serialize(g, resumeAt)
  getDb().prepare('INSERT OR REPLACE INTO loup_saves (key, saved_at, data) VALUES (?, ?, ?)').run(s.key, s.savedAt, JSON.stringify(s))
}

export const clearSave = (key) => {
  getDb().prepare('DELETE FROM loup_saves WHERE key = ?').run(key)
}

export const loadSaves = () =>
  getDb()
    .prepare('SELECT data FROM loup_saves')
    .all()
    .flatMap((r) => {
      try {
        return [JSON.parse(r.data)]
      } catch {
        return [] // sauvegarde illisible : ignorée
      }
    })
