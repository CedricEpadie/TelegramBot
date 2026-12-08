// Renvoi du rôle en privé (appelé par /start et /role en privé). Appuyer sur « Démarrer » autorise le bot à écrire en privé.
import { gamesOf, sendRoleDm } from '../game/dm.js'
import { findPlayer } from '../game/players.js'

export const privateRole = async (chat, me) => {
  const games = gamesOf(me.ids)
  if (!games.length) return false
  for (const g of games) await sendRoleDm(g, findPlayer(g, me.ids))
  return true
}
