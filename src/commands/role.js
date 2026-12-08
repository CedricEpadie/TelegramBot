// /role : remet sous les yeux le bouton « Voir mon rôle » (le message d'origine est peut-être loin dans la discussion)
import { say } from '../telegram/messenger.js'
import { num, tag } from '../core/utils.js'
import { onCooldown } from '../core/cooldown.js'
import { findPlayer } from '../game/players.js'
import { roleButton } from '../game/buttons.js'
import { getGame } from '../game/store.js'

export default {
  name: 'role',
  aliases: ['mot', 'rôle'],
  shortcut: true,
  groupOnly: false, // en privé, explique où trouver son rôle
  async run({ chat, isGroup, me }) {
    if (!isGroup) return say(chat, '🎭 Ton rôle s’affiche dans le groupe : appuie sur le bouton *👁️ Voir mon rôle* sous le message de la partie (ou tape /role dans le groupe).')
    const g = getGame(chat)
    if (!g || g.phase === 'lobby') return say(chat, 'Il n’y a pas de partie en cours (ou les rôles ne sont pas encore distribués).')
    if (!findPlayer(g, me.ids)) return say(chat, `${tag(me.jid)}, tu ne joues pas dans cette partie.`, [me.jid])
    if (onCooldown(`role:${num(me.jid)}`, 10)) return say(chat, '⏳ Patiente quelques secondes avant de redemander ton rôle.')
    return say(chat, `👁️ ${tag(me.jid)} : appuie ici pour voir ton rôle (visible par toi seul).`, [me.jid], { buttons: roleButton(g) })
  },
}
