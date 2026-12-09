// Envoi de messages dans une discussion (groupe ou privé) : tout passe par la file de cadence (outbound.js).
import { config } from '../config.js'
import { getTransport } from './transport-ref.js'
import { sleep } from '../core/utils.js'
import { paced, isGroupChat } from './outbound.js'

// Une personne qui n'a jamais démarré le bot (ou l'a bloqué) ne peut pas recevoir de message privé : Telegram répond 403.
// On le retient pour ne pas insister, et sans bruit dans les journaux : ce n'est pas une panne.
const noDm = new Set()
// La personne vient d'écrire au bot en privé : il peut de nouveau lui répondre
export const allowDm = (chat) => noDm.delete(chat)
const isDmRefused = (chat, e) => !isGroupChat(chat) && (e?.error_code === 403 || /bot was blocked|can't initiate|user is deactivated|chat not found/i.test(String(e?.description || e?.message)))
const fail = (chat, what, e) => {
  if (isDmRefused(chat, e)) {
    noDm.add(chat)
    return null
  }
  console.error(`[imposteur] ${what} :`, e.description || e.message)
  return null
}

// opts.buttons : [[{ text, data }]] → boutons sous le message (data : 64 octets au plus)
export const say = async (chat, text, mentions = [], opts = {}) => {
  if (noDm.has(chat)) return null
  try {
    return await paced(chat, () => getTransport().sendMessage(chat, { text, mentions, ...(opts.buttons ? { buttons: opts.buttons } : {}) }))
  } catch (e) {
    return fail(chat, 'envoi impossible', e)
  }
}

// Cette personne peut-elle recevoir un message privé ? (a-t-elle appuyé sur « Démarrer » ?) Sans moyen de le savoir : oui.
export const canReach = async (chat) => {
  if (isGroupChat(chat)) return true
  if (noDm.has(chat)) return false
  const ok = (await getTransport().admin?.canDm?.(chat)) ?? true
  if (!ok) noDm.add(chat)
  return ok
}

// Envoie une image avec légende ; retourne null en cas d’échec (l’appelant peut alors envoyer un texte)
export const sayImage = async (chat, image, caption, mentions = [], opts = {}) => {
  try {
    return await paced(chat, () => getTransport().sendMessage(chat, { image, mimetype: 'image/jpeg', caption, mentions, ...(opts.buttons ? { buttons: opts.buttons } : {}) }))
  } catch (e) {
    return fail(chat, 'envoi de l’image impossible', e)
  }
}

// Message privé aux admins du bot (ADMIN_IDS) : incidents techniques qui ne regardent pas le groupe. Sans effet si aucun admin n’est défini.
// Chaque admin doit avoir démarré le bot en privé au moins une fois.
export const notifyAdmins = async (text) => {
  for (const n of config.admins) {
    const dm = `${n}@u.tg`
    try {
      await paced(dm, () => getTransport().sendMessage(dm, { text }))
    } catch (e) {
      console.warn('[imposteur] alerte admin impossible (l’admin a-t-il démarré le bot en privé ?) :', e.description || e.message)
    }
  }
}

// Modifie un message déjà envoyé. opts.buttons : nouveaux boutons ([] pour les retirer ; sans cette option Telegram les retire aussi).
export const editMsg = async (chat, sent, text, mentions = [], opts = {}) => {
  if (!sent?.key) return
  try {
    await paced(chat, () => getTransport().sendMessage(chat, { text, edit: sent.key, mentions, ...(sent.photo ? { captionEdit: true } : {}), ...(opts.buttons ? { buttons: opts.buttons } : {}) }))
  } catch {
    /* l’édition est un plus : on ignore les erreurs */
  }
}

export const deleteMsg = async (chat, sent) => {
  if (!sent?.key) return
  try {
    await paced(chat, () => getTransport().sendMessage(chat, { delete: sent.key }))
  } catch {
    /* un message déjà supprimé ou trop ancien : sans importance */
  }
}

// « en train d’écrire… » pendant `ms` millisecondes
export const typing = async (chat, ms) => {
  try {
    await getTransport().typing(chat)
    await sleep(ms)
  } catch {}
}
