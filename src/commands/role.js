// /role : renvoie son rôle en privé (et le bouton de secours si le bot ne peut pas écrire à la personne)
import { say } from '../telegram/messenger.js'
import { num, tag } from '../core/utils.js'
import { onCooldown } from '../core/cooldown.js'
import { findPlayer } from '../game/players.js'
import { roleButton } from '../game/buttons.js'
import { getGame } from '../game/store.js'
import { sendRoleDm, botLink } from '../game/dm.js'
import { privateRole } from './start.js'

export default {
  name: 'role',
  aliases: ['mot', 'rôle'],
  shortcut: true,
  groupOnly: false, // en privé, renvoie le rôle de la partie en cours
  async run({ chat, isGroup, me }) {
    if (!isGroup) {
      if (await privateRole(chat, me)) return
      return say(chat, '🎭 Tu ne joues dans aucune partie en cours. Ton rôle t’arrive ici quand une partie démarre.')
    }
    const g = getGame(chat)
    if (!g || g.phase === 'lobby') return say(chat, 'Il n’y a pas de partie en cours (ou les rôles ne sont pas encore distribués).')
    const p = findPlayer(g, me.ids)
    if (!p) return say(chat, `${tag(me.jid)}, tu ne joues pas dans cette partie.`, [me.jid])
    if (onCooldown(`role:${num(me.jid)}`, 10)) return say(chat, '⏳ Patiente quelques secondes avant de redemander ton rôle.')
    if (await sendRoleDm(g, p)) return say(chat, `📩 ${tag(me.jid)}, je t’ai renvoyé ton rôle en privé.`, [me.jid])
    return say(chat, `⚠️ ${tag(me.jid)}, je ne peux pas t’écrire. Ouvre ${botLink()} et appuie sur *Démarrer* (une fois pour toutes). Voici ton rôle en attendant :`, [me.jid], { buttons: roleButton(g) })
  },
}
