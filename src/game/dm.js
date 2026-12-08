// Envoi des rôles en message privé. Telegram interdit à un bot d'écrire à quelqu'un qui ne lui a jamais écrit (erreur 403) :
// ceux-là sont signalés dans le groupe et gardent le bouton « Voir mon rôle » en secours.
import { say } from '../telegram/messenger.js'
import { getMode } from './modes/index.js'
import { getBotUsername } from '../telegram/messageHandler.js'

export const roleDmText = (g, p) => getMode(g.mode).roleText(g, g.imposters.includes(p))

// Envoie son rôle à un joueur ; true si le message est bien parti
export const sendRoleDm = async (g, p) => !!(p.dm && (await say(p.dm, roleDmText(g, p))))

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
