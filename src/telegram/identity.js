// Identité d'une personne à partir d'un message Telegram : { jid, dm, ids, name, fromMe }.
import { num } from '../core/utils.js'
import { learn } from './names.js'

export const userJid = (id) => `${id}@u.tg`
export const chatJid = (chat) => (chat.type === 'group' || chat.type === 'supergroup' ? `${chat.id}@g.tg` : `${chat.id}@u.tg`)
export const isGroupType = (chat) => chat.type === 'group' || chat.type === 'supergroup'

export const senderOf = (from) => {
  if (!from || from.is_bot) return null
  const jid = userJid(from.id)
  return { jid, dm: jid, ids: new Set([num(jid)]), name: learn(from), fromMe: false }
}
