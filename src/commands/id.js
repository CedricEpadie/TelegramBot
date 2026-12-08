// /id : affiche l'identifiant Telegram de la personne et de la discussion (pour ADMIN_IDS et ALLOWED_GROUPS dans .env)
import { say } from '../telegram/messenger.js'
import { num } from '../core/utils.js'

export default {
  name: 'id',
  shortcut: true,
  groupOnly: false,
  async run({ chat, isGroup, me }) {
    return say(chat, `🪪 Ton identifiant : *${num(me.jid)}*${isGroup ? `\n💬 Identifiant de ce groupe : *${num(chat)}*` : ''}\n(à recopier dans ADMIN_IDS ou ALLOWED_GROUPS du fichier .env)`)
  },
}
