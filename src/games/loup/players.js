// Joueurs : identification, recherche, listes
import { num, tag } from '../../core/utils.js'
import { labelOf } from '../../game/players.js'
import { games } from './state.js'

export const toPlayer = (s) => ({ num: num(s.jid), jid: s.jid, dm: s.dm, ids: s.ids, name: s.name || '', role: null, alive: true })
export const hasId = (p, ids) => !!p && [...ids].some((i) => p.ids.has(i))
export const findPlayer = (g, ids) => g.players.find((p) => hasId(p, ids))
export const jidsOf = (list) => list.map((p) => p.jid)
export const listOf = (list) => list.map((p) => tag(p.jid)).join(', ')
export const living = (g) => g.players.filter((p) => p.alive)
export const alive = (g) => games.get(g.key) === g && !g.aborted
export const plainName = (p) => labelOf(p) // nom en clair (sans @mention) : dans les boutons et les cartes privées
