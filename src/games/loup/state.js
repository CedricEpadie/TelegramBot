// Parties de Loup-Garou en cours : une par groupe (clé = jid du groupe).
import { setGamesCounter, touchHeartbeat } from '../../core/heartbeat.js'

export const games = new Map()
setGamesCounter(() => games.size)
export const putGame = (g) => {
  games.set(g.key, g)
  touchHeartbeat()
}
export const dropGame = (key) => {
  games.delete(key)
  touchHeartbeat()
}
