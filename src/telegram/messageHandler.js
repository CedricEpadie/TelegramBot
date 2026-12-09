// Réception d'un message Telegram : extraction du texte, puis commande ou message de jeu ; et des appuis sur les boutons.
import { config } from '../config.js'
import { allowDm } from './messenger.js'
import { getTransport } from './transport-ref.js'
import { senderOf, chatJid, isGroupType, userJid } from './identity.js'
import { learn, idOfUsername } from './names.js'
import { handleCommand } from '../commands/router.js'
import { activeGameOf, gameByButton, listGames } from '../hub/registry.js'
import { LAUNCH_PREFIX, onLaunchButton } from '../hub/launcher.js'
import { isGroupAllowed } from '../core/allowed.js'
import { markChat } from '../storage/settings.js'

const P = config.prefix
export const MAX_TEXT = 1000

let botUsername = '' // @pseudo du bot (renseigné à la connexion) : « /join@MonBot » doit marcher, « /join@AutreBot » ne nous concerne pas
export const setBotUsername = (u) => {
  botUsername = String(u || '').toLowerCase()
}

export const getBotUsername = () => botUsername

// Identifiants des personnes mentionnées : @pseudo connus, mentions par nom (text_mention) ; à défaut, l'auteur du message cité
const mentionedOf = (msg, text, allowReply) => {
  const ids = []
  for (const e of msg.entities || msg.caption_entities || []) {
    if (e.type === 'text_mention' && e.user && !e.user.is_bot) {
      learn(e.user)
      ids.push(userJid(e.user.id))
    } else if (e.type === 'mention') {
      const id = idOfUsername(text.slice(e.offset + 1, e.offset + e.length))
      if (id) ids.push(userJid(id))
    }
  }
  const replied = msg.reply_to_message?.from
  if (allowReply && !ids.length && replied && !replied.is_bot) { // répondre à quelqu'un n'est une mention que pour une commande (/stats, /pari…), jamais pour le vote
    learn(replied)
    ids.push(userJid(replied.id))
  }
  return [...new Set(ids)]
}

// « /join@MonBot args » → « /join args » ; « /join@AutreBot » → null (adressé à un autre bot)
const stripBotSuffix = (text) => {
  const m = /^(\S+?)@(\w+)(\s|$)/.exec(text)
  if (!m) return text
  if (botUsername && m[2].toLowerCase() !== botUsername) return null
  return text.replace(/^(\S+?)@\w+/, '$1')
}

export const onMessage = async (msg) => {
  if (!msg?.chat || msg.from?.is_bot || msg.sender_chat) return // bots, canaux et administrateurs anonymes : pas de joueur identifiable
  const me = senderOf(msg.from)
  if (!me) return
  const chat = chatJid(msg.chat)
  const isGroup = isGroupType(msg.chat)

  if (isGroup) {
    if (listGames().some((d) => d.ignoresChat?.(chat, String(msg.text || msg.caption || '')))) return // groupe annexe d'un jeu (la Meute, les Morts) : aucune commande ni message de jeu
    if (!isGroupAllowed(chat)) return // ALLOWED_GROUPS : le bot ignore les groupes non listés
    markChat(chat, true)
  } else allowDm(chat)

  const original = String(msg.text || msg.caption || '') // les positions des mentions se mesurent sur le texte tel que reçu
  let text = original.trim()
  if (!text) return isGroup ? activeGameOf(chat)?.onText?.(chat, me, '', [], msg) : undefined // photo, autocollant… : seul le silence des morts s'y intéresse
  if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) // un message démesuré n'a rien à faire dans le jeu : on le tronque
  if (text.startsWith(P)) {
    text = stripBotSuffix(text)
    if (text == null) return
  }
  const mentioned = mentionedOf(msg, original, text.startsWith(P))

  if (text.startsWith(P)) return handleCommand(chat, isGroup, me, text, mentioned)
  if (isGroup) return activeGameOf(chat)?.onText?.(chat, me, text, mentioned, msg)
  for (const d of listGames()) if (d.available && d.onPrivateText && (await d.onPrivateText(me, text))) return
}

// Appui sur un bouton sous un message du bot : la réponse s'affiche dans une fenêtre visible par cette seule personne
export const onCallback = async (q) => {
  const answer = (text, alert = false) => getTransport().answerCallback(q.id, text, alert).catch(() => {})
  try {
    const me = senderOf(q.from)
    const chat = q.message?.chat && chatJid(q.message.chat)
    if (!me || !chat) return answer()
    const isGroup = isGroupType(q.message.chat)
    if (isGroup && !isGroupAllowed(chat)) return answer()
    const data = String(q.data || '')
    if (data.startsWith(LAUNCH_PREFIX)) {
      const r = await onLaunchButton(chat, me, data, isGroup)
      return answer(r?.text, r?.alert ?? false)
    }
    const def = gameByButton(data)
    if (!def?.onButton) return answer()
    const r = await def.onButton(chat, me, data, isGroup)
    await answer(r?.text, r?.alert ?? true)
    if (r?.after) await r.after() // ex. dernier vote reçu : on passe au dépouillement
    return
  } catch (e) {
    console.error('[bot] erreur bouton :', e)
    return answer('Une erreur est survenue, réessaie.', true)
  }
}

// Le bot est ajouté à un groupe ou en est retiré
export const onMyChatMember = (u) => {
  if (!u?.chat || !isGroupType(u.chat)) return
  const jid = chatJid(u.chat)
  const status = u.new_chat_member?.status
  if (['member', 'administrator', 'creator'].includes(status)) {
    if (isGroupAllowed(jid)) markChat(jid, true)
  } else if (['left', 'kicked'].includes(status)) markChat(jid, false)
}
