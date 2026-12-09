// Passerelle du Loup-Garou vers Telegram : messages dans le groupe, messages privés, droits d'administrateur du bot.
import { say as tgSay, editMsg, deleteMsg } from '../../telegram/messenger.js'
import { sendCard, canRender } from '../../render/svg.js'
import { sayImage } from '../../telegram/messenger.js'
import { getTransport } from '../../telegram/transport-ref.js'
import { num } from '../../core/utils.js'
import { DEAD_SILENCE, LOCK_NIGHT, SELF_DESTRUCT } from './config.js'

export const say = tgSay
export { editMsg, deleteMsg }

// Message privé à un joueur, avec d'éventuels boutons ; `destruct` : effacé après N secondes. Retourne le message envoyé, ou null
// (le joueur n'a jamais écrit au bot : Telegram interdit au bot d'écrire le premier).
export const sendPrivate = async (p, text, { buttons, destruct = 0 } = {}) => {
  const chat = p.dm || p.jid
  const sent = await tgSay(chat, text, [], buttons ? { buttons } : {})
  if (sent && destruct > 0) setTimeout(() => deleteMsg(chat, sent).catch(() => {}), destruct * 1000).unref?.()
  return sent
}
// Carte en image en message privé (texte en repli) ; effacée après `destruct` secondes
export const sendPrivateCard = (p, { svg, caption, fallback = caption, destruct = 0 }) => sendCard(p.dm || p.jid, { svg, caption, fallback, destruct })

// Carte en image DÉJÀ rendue par cards/*.js (promesse d'un JPEG), avec boutons éventuels sous l'image ; repli : `fallback` en texte
// (mêmes boutons). Retourne le message envoyé, ou null si rien n'a pu partir. Sert aussi bien dans le groupe qu'en privé.
export const sendImage = async (chat, make, { caption = '', fallback = caption, buttons, destruct = 0, mentions = [] } = {}) => {
  let sent = null
  if (canRender()) {
    try {
      const image = await (typeof make === 'function' ? make() : make)
      sent = await sayImage(chat, image, caption, mentions, buttons ? { buttons } : {})
    } catch (e) {
      if (!e.degraded) console.warn('[loup] carte en image impossible, repli en texte :', e.message)
    }
  }
  if (!sent && fallback) sent = await tgSay(chat, fallback, mentions, buttons ? { buttons } : {})
  if (sent && destruct > 0) setTimeout(() => deleteMsg(chat, sent).catch(() => {}), destruct * 1000).unref?.()
  return sent
}
export const sendPrivateImage = (p, make, opts) => sendImage(p.dm || p.jid, make, opts)
export const tellPrivate = (p, text) => sendPrivate(p, text, { destruct: SELF_DESTRUCT })

// ───────── Droits du bot dans un groupe ─────────
const admin = () => getTransport()?.admin
export const botRights = async (chat) => (await admin()?.botRights(chat)) ?? null
export const memberStatus = async (chat, user) => (await admin()?.memberStatus(chat, user)) ?? null
export const isChatAdmin = async (chat, user) => ['creator', 'administrator'].includes(await memberStatus(chat, user))

const NO_SEND = {
  can_send_messages: false, can_send_audios: false, can_send_documents: false, can_send_photos: false, can_send_videos: false,
  can_send_video_notes: false, can_send_voice_notes: false, can_send_polls: false, can_send_other_messages: false, can_add_web_page_previews: false,
}
const ALL_SEND = Object.fromEntries(Object.keys(NO_SEND).map((k) => [k, true]))

// Ferme (lock = true) ou rouvre un groupe aux messages des membres ; les droits d'origine sont mémorisés dans `holder.perms` puis rétablis.
// Les administrateurs du groupe, eux, peuvent toujours écrire. Retourne true si le réglage a pu être appliqué.
export const setGroupLocked = async (chat, holder, lock) => {
  const t = admin()
  if (!t) return false
  try {
    if (lock) {
      holder.perms ||= await t.getPermissions(chat)
      await t.setPermissions(chat, NO_SEND)
    } else {
      await t.setPermissions(chat, { ...ALL_SEND, ...(holder.perms || {}) })
      holder.perms = null
    }
    holder.locked = lock
    return true
  } catch (e) {
    console.warn(`[loup] ${lock ? 'fermeture' : 'ouverture'} du groupe impossible :`, e.message)
    return false
  }
}

// Groupe de jeu : fermé la nuit si le bot a le droit de restreindre ; avertit une fois sinon
export const lockGroup = async (g, lock) => {
  if (!LOCK_NIGHT) return false
  const ok = await setGroupLocked(g.key, g, lock)
  if (!ok && !g.lockWarned) {
    g.lockWarned = true
    await say(g.key, `⚠️ Je ne peux pas ${lock ? 'fermer' : 'rouvrir'} le groupe : je ne suis pas *administrateur* avec le droit « Bannir des utilisateurs ». Faites-moi admin pour une vraie nuit silencieuse ; sinon, jouez le jeu : 🤫 *silence la nuit* !`)
  }
  return ok
}

// Retire quelqu'un d'un groupe (sans le bannir)
export const kickMember = async (chat, p) => {
  try {
    await admin()?.kick(chat, p.jid)
    return true
  } catch (e) {
    console.warn('[loup] retrait impossible :', e.message)
    return false
  }
}

// Lien d'invitation à usage unique, ou null
export const inviteLink = async (chat, name) => {
  try {
    return (await admin()?.inviteLink(chat, name)) || null
  } catch (e) {
    console.warn('[loup] lien d’invitation impossible :', e.message)
    return null
  }
}

// Supprime le message d'un joueur mort dans le groupe de jeu. Retourne true si c'est fait.
export const deleteUserMessage = async (chat, messageId) => {
  if (DEAD_SILENCE === 'off') return false
  try {
    await getTransport().sendMessage(chat, { delete: { id: messageId } })
    return true
  } catch (e) {
    console.warn('[loup] suppression impossible :', e.message)
    return false
  }
}

export const groupNum = (chat) => num(chat)
