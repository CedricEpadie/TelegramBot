// 🧠 Mémoire des rôles reçus par chaque joueur (table loup_role_history) : sert à la rotation des rôles.
import { getDb } from '../../storage/db.js'

export const HISTORY_DEPTH = 4 // nombre de parties passées prises en compte
const KEEP = 20 // lignes conservées par joueur

// Map(joueur → rôles reçus lors de ses dernières parties du groupe, le plus récent en premier)
export const recentRoles = (chat, players, depth = HISTORY_DEPTH) => {
  const q = getDb().prepare('SELECT role FROM loup_role_history WHERE chat = ? AND num = ? ORDER BY id DESC LIMIT ?')
  return new Map(players.map((p) => [p, q.all(chat, p.num, depth).map((r) => r.role)]))
}

// Enregistre les rôles qui viennent d'être distribués (même si la partie est ensuite interrompue : la carte a été vue)
export const recordRoles = (g) => {
  const d = getDb()
  const put = d.prepare('INSERT INTO loup_role_history (chat, num, role) VALUES (?, ?, ?)')
  const prune = d.prepare('DELETE FROM loup_role_history WHERE chat = ? AND num = ? AND id NOT IN (SELECT id FROM loup_role_history WHERE chat = ? AND num = ? ORDER BY id DESC LIMIT ?)')
  d.exec('BEGIN')
  try {
    for (const p of g.players) {
      put.run(g.key, p.num, p.role)
      prune.run(g.key, p.num, g.key, p.num, KEEP)
    }
    d.exec('COMMIT')
  } catch (e) {
    d.exec('ROLLBACK')
    throw e
  }
}
