// Passerelle vers l'API Telegram Bot. Le reste du programme ne connaît qu'une interface minimale :
//   sendMessage(jid, { text | image + caption, mentions, buttons, edit, delete })  → { key: { id, remoteJid } }
//   typing(jid) • answerCallback(queryId, text, alert) • setCommands(list)
// Identifiants : une personne = « <id>@u.tg », un groupe = « <id>@g.tg » (l'id Telegram, négatif pour un groupe).
import { InputFile } from 'grammy'
import { num } from '../core/utils.js'
import { toHtml, toPlain, chunkText, MAX_CAPTION_LEN } from './format.js'

const chatId = (jid) => Number(num(jid))
const markup = (buttons) =>
  buttons === undefined ? undefined : { inline_keyboard: buttons.map((row) => row.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data }))) }

// Erreurs que l'on s'attend à voir et qui ne sont pas des pannes
const NOT_MODIFIED = /message is not modified/i
const GONE = /message to (edit|delete) not found|message can't be (edited|deleted)|MESSAGE_ID_INVALID/i
const NO_HTML = /can't parse entities/i

export const createTransport = (bot) => {
  const api = bot.api
  const key = (jid, m) => ({ id: m.message_id, remoteJid: jid, fromMe: true })
  const stamp = (m) => ({ messageTimestamp: m?.date || Math.floor(Date.now() / 1000) })

  // Envoie en HTML ; si Telegram n'accepte pas la mise en forme, renvoie le même texte sans mise en forme plutôt que de le perdre
  const withFallback = async (call, text, mentions) => {
    try {
      return await call(toHtml(text, mentions), { parse_mode: 'HTML' })
    } catch (e) {
      if (!NO_HTML.test(String(e?.description || e?.message))) throw e
      return call(toPlain(text), {})
    }
  }

  const sendMessage = async (jid, content) => {
    const id = chatId(jid)
    const reply_markup = markup(content.buttons)

    if (content.delete) {
      try {
        await api.deleteMessage(id, Number(content.delete.id))
      } catch (e) {
        if (!GONE.test(String(e?.description || e?.message))) throw e
      }
      return { key: content.delete, ...stamp() }
    }

    if (content.edit) {
      try {
        await withFallback(
          // un message qui est une image se modifie par sa légende
          (text, extra) =>
            content.captionEdit
              ? api.editMessageCaption(id, Number(content.edit.id), { ...extra, caption: text, ...(reply_markup ? { reply_markup } : {}) })
              : api.editMessageText(id, Number(content.edit.id), text, { ...extra, link_preview_options: { is_disabled: true }, ...(reply_markup ? { reply_markup } : {}) }),
          content.text ?? content.caption ?? '',
          content.mentions || []
        )
      } catch (e) {
        if (!NOT_MODIFIED.test(String(e?.description || e?.message))) throw e
      }
      return { key: content.edit, ...stamp() }
    }

    if (content.image) {
      const caption = content.caption || ''
      const tooLong = toHtml(caption, content.mentions || []).length > MAX_CAPTION_LEN
      const photo = new InputFile(content.image, 'image.jpg')
      const m = await withFallback(
        (text, extra) => api.sendPhoto(id, photo, { ...extra, ...(tooLong ? {} : { caption: text }), ...(reply_markup ? { reply_markup } : {}) }),
        caption,
        content.mentions || []
      )
      // une légende de plus de 1024 caractères n'est pas acceptée : le texte complet suit l'image dans un second message
      if (tooLong) await sendMessage(jid, { text: caption, mentions: content.mentions })
      return { key: key(jid, m), ...stamp(m), photo: !tooLong }
    }

    const parts = chunkText(content.text ?? '')
    let first
    for (let i = 0; i < parts.length; i++) {
      const last = i === parts.length - 1
      const m = await withFallback(
        (text, extra) => api.sendMessage(id, text, { ...extra, link_preview_options: { is_disabled: true }, ...(last && reply_markup ? { reply_markup } : {}) }),
        parts[i],
        content.mentions || []
      )
      first ||= m
    }
    return { key: key(jid, first), ...stamp(first) }
  }

  // Opérations sur un groupe (le bot doit en être administrateur) : fermeture, droits, expulsion, liens d'invitation
  const botId = () => bot.botInfo?.id
  const admin = {
    // Cette personne a-t-elle démarré le bot ? (une action « écrit… » est refusée en 403 sinon ; rien n'est affiché si elle passe)
    canDm: async (jid) => {
      try {
        await api.sendChatAction(chatId(jid), 'typing')
        return true
      } catch (e) {
        if (e?.error_code === 403 || /can't initiate|blocked|deactivated|chat not found/i.test(String(e?.description || e?.message))) return false
        return true // erreur passagère (réseau, 429) : on ne conclut rien
      }
    },
    getPermissions: async (jid) => (await api.getChat(chatId(jid))).permissions || {},
    setPermissions: (jid, permissions) => api.setChatPermissions(chatId(jid), permissions),
    // Droits du bot dans ce groupe : { admin, canDelete, canRestrict, canInvite } (null si on ne sait pas)
    botRights: async (jid) => {
      try {
        const m = await api.getChatMember(chatId(jid), botId())
        const owner = m.status === 'creator'
        return { admin: owner || m.status === 'administrator', canDelete: owner || !!m.can_delete_messages, canRestrict: owner || !!m.can_restrict_members, canInvite: owner || !!m.can_invite_users }
      } catch {
        return null
      }
    },
    // Retire quelqu'un du groupe sans l'y bannir : il pourra y revenir avec un nouveau lien
    kick: async (jid, userJidValue) => {
      await api.banChatMember(chatId(jid), chatId(userJidValue))
      await api.unbanChatMember(chatId(jid), chatId(userJidValue), { only_if_banned: true })
    },
    // Lien d'invitation à usage unique
    inviteLink: async (jid, name = '') => (await api.createChatInviteLink(chatId(jid), { member_limit: 1, ...(name ? { name: name.slice(0, 32) } : {}) })).invite_link,
    // Statut d'une personne dans un groupe : 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked' | null (inconnu)
    memberStatus: async (jid, userJidValue) => {
      try {
        return (await api.getChatMember(chatId(jid), chatId(userJidValue))).status
      } catch {
        return null
      }
    },
    isMember: async (jid, userJidValue) => {
      try {
        const m = await api.getChatMember(chatId(jid), chatId(userJidValue))
        return !['left', 'kicked'].includes(m.status)
      } catch {
        return false
      }
    },
  }

  return {
    admin,
    sendMessage,
    typing: (jid) => api.sendChatAction(chatId(jid), 'typing'),
    answerCallback: (queryId, text = '', alert = false) => api.answerCallbackQuery(queryId, { text: text || undefined, show_alert: !!(alert && text) }),
    setCommands: (list) => api.setMyCommands(list),
  }
}
