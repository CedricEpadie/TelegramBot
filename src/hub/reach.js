// 📲 Joignables dès l'inscription : Telegram interdit au bot d'écrire le premier en privé. Dès qu'un joueur rejoint une salle d'attente,
// on vérifie qu'il a appuyé sur « Démarrer » ; sinon le groupe le sait tout de suite (avec un bouton pour démarrer le bot),
// au lieu de le découvrir à la distribution des rôles. Quand il appuie sur Démarrer, le groupe est prévenu.
import { say, canReach } from '../telegram/messenger.js'
import { getBotUsername } from '../telegram/messageHandler.js'
import { activeGameOf } from './registry.js'
import { num, tag } from '../core/utils.js'

const probed = new Map() // groupe → { game, nums:Set } : qui a déjà été vérifié dans cette salle
const pending = new Map() // groupe → Map(num → jid) : inscrits injoignables

const startLink = () => {
  const u = getBotUsername()
  return u ? `https://t.me/${u}?start=jouer` : null
}

const lobbyOf = (chat) => {
  const def = activeGameOf(chat)
  const g = def?.getGame(chat)
  return g && g.phase === 'lobby' && def.roster ? { def, g } : null
}

// À appeler après chaque commande ou bouton d'un groupe : vérifie les nouveaux inscrits d'une salle d'attente
export const checkLobbyReach = async (chat) => {
  const lobby = lobbyOf(chat)
  if (!lobby) {
    probed.delete(chat)
    pending.delete(chat)
    return
  }
  let seen = probed.get(chat)
  if (!seen || seen.game !== lobby.g) {
    seen = { game: lobby.g, nums: new Set() }
    probed.set(chat, seen)
    pending.set(chat, new Map())
  }
  const roster = lobby.def.roster(chat)
  const fresh = roster.filter((p) => !seen.nums.has(num(p.jid)))
  for (const p of fresh) seen.nums.add(num(p.jid))
  const bad = []
  for (const p of fresh) if (!(await canReach(p.jid))) bad.push(p)
  if (!bad.length) return
  for (const p of bad) pending.get(chat).set(num(p.jid), p.jid)
  const link = startLink()
  const who = bad.map((p) => tag(p.jid)).join(', ')
  await say(
    chat,
    `📲 ${who} ${bad.length > 1 ? 'n’ont' : 'n’a'} pas encore démarré le bot : sans ça, je ne peux pas ${bad.length > 1 ? 'leur' : 'lui'} envoyer ${bad.length > 1 ? 'leurs' : 'son'} rôle en privé.\n👉 Appuyez sur *▶️ Démarrer* (une seule fois), puis revenez ici.`,
    bad.map((p) => p.jid),
    link ? { buttons: [[{ text: '▶️ Démarrer le bot', url: link }]] } : {}
  )
}

// Quelqu'un vient d'appuyer sur « Démarrer » en privé : les salles où il était signalé injoignable sont prévenues
export const markReached = async (me) => {
  const n = num(me.jid)
  for (const [chat, map] of pending) {
    if (!map.delete(n)) continue
    if (lobbyOf(chat)) await say(chat, `✅ ${tag(me.jid)} a démarré le bot : prêt à jouer !`, [me.jid])
  }
}

// Joueurs de la salle encore signalés injoignables (pour le résumé au lancement)
export const unreachableIn = (chat) => [...(pending.get(chat)?.values() || [])]

export const _resetReach = () => {
  probed.clear()
  pending.clear()
}
