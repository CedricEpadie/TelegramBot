// Envoi des rôles en message privé. Telegram interdit à un bot d'écrire à quelqu'un qui ne lui a jamais écrit (erreur 403) :
// ceux-là sont signalés dans le groupe et gardent le bouton « Voir mon rôle » en secours.
import { getMode } from './modes/index.js'
import { sendCard } from '../render/svg.js'
import { cardSvg } from '../render/card.js'
import { getBotUsername } from '../telegram/messageHandler.js'

export const roleDmText = (g, p) => getMode(g.mode).roleText(g, g.imposters.includes(p))

// Envoie son rôle à un joueur ; true si le message est bien parti
// La carte de rôle est une image (le texte complet en légende) ; texte seul si l'image est impossible
export const sendRoleDm = async (g, p) => {
  if (!p.dm) return false
  const isImp = g.imposters.includes(p)
  return !!(await sendCard(p.dm, { svg: () => cardSvg(getMode(g.mode).card(g, isImp)), caption: roleDmText(g, p), fallback: roleDmText(g, p) }))
}

// Envoie tous les rôles ; retourne les joueurs injoignables
export const sendRoles = async (g) => {
  const failed = []
  for (const p of g.players) if (!(await sendRoleDm(g, p))) failed.push(p)
  return failed
}

// Lien qui ouvre la conversation avec le bot (un appui sur « Démarrer » suffit pour autoriser ses messages)
export const botLink = () => {
  const u = getBotUsername()
  return u ? `https://t.me/${u}?start=role` : 'le bot (@BotFather te donne son nom)'
}

// Parties en cours où cette personne joue (pour « /start » ou « /role » en privé)
import { allGames } from './store.js'
import { findPlayer } from './players.js'
export const gamesOf = (ids) => [...allGames()].filter((g) => g.phase !== 'lobby' && findPlayer(g, ids))
