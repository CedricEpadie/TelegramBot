// /start (en privé) : bienvenue, et renvoi du rôle si une partie est en cours. Appuyer sur « Démarrer » autorise le bot à écrire en privé.
import { say } from '../telegram/messenger.js'
import { gamesOf, sendRoleDm } from '../game/dm.js'
import { findPlayer } from '../game/players.js'

export const privateRole = async (chat, me) => {
  const games = gamesOf(me.ids)
  if (!games.length) return false
  for (const g of games) await sendRoleDm(g, findPlayer(g, me.ids))
  return true
}

export default {
  name: 'start',
  shortcut: true,
  groupOnly: false,
  async run({ chat, isGroup, me }) {
    if (isGroup) return
    if (await privateRole(chat, me)) return
    return say(chat, '🕵️ Bienvenue ! Je t’enverrai ton rôle ici quand tu joueras. Ajoute-moi à ton groupe d’amis, puis tape */imposteur* pour ouvrir une partie. */aide* liste les commandes.')
  },
}
