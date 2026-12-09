// Liens entre un groupe de jeu et ses groupes annexes « Meute » et « Morts » : Telegram interdit aux bots de créer des groupes,
// ce sont donc deux groupes créés à la main, où le bot est administrateur, et reliés une fois avec /loup meute et /loup morts.
import { getSetting, setSetting } from '../../storage/settings.js'
import { getDb } from '../../storage/db.js'

export const KINDS = { pack: 'loup_meute', dead: 'loup_morts' }

export const linkedGroup = (mainChat, kind) => getSetting(mainChat, KINDS[kind]) || null
export const setLink = (mainChat, kind, sideChat) => {
  setSetting(mainChat, KINDS[kind], sideChat)
  cache = null
}
export const clearLink = (mainChat, kind) => {
  getDb().prepare('DELETE FROM settings WHERE group_jid = ? AND key = ?').run(mainChat, KINDS[kind])
  cache = null
}

// Ce groupe est-il la Meute ou les Morts d'un groupe de jeu ? (ses messages ne sont pas des messages de jeu)
// La liste est gardée en mémoire : elle est consultée à chaque message de groupe.
let cache = null
const sides = () => {
  if (!cache) {
    cache = new Map()
    for (const r of getDb().prepare('SELECT group_jid, key, value FROM settings WHERE key IN (?, ?)').all(KINDS.pack, KINDS.dead)) {
      cache.set(r.value, { main: r.group_jid, kind: r.key === KINDS.pack ? 'pack' : 'dead' })
    }
  }
  return cache
}
export const sideGroupOf = (chat) => sides().get(chat) || null
