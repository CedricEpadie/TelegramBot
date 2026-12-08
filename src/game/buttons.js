// Boutons sous les messages du bot : « Voir mon rôle » et vote. Chaque bouton porte l'identifiant court de la partie
// (callback_data : 64 octets au plus), ce qui rend inoffensif un bouton resté sous un message d'une ancienne partie.
import { getMode } from './modes/index.js'
import { getGame } from './store.js'
import { findPlayer, findAlive } from './players.js'
import { castVote } from './phases/vote.js'
import { sidOf } from './sid.js'

export const ROLE_ALERT_MAX = 200
export const roleAlert = (g, p) => {
  const text = getMode(g.mode).alertText(g, g.imposters.includes(p))
  const chars = Array.from(text)
  return chars.length > ROLE_ALERT_MAX ? chars.slice(0, ROLE_ALERT_MAX - 1).join('') + '…' : text
}

export const roleButton = (g) => [[{ text: '👁️ Voir mon rôle', data: `r:${sidOf(g)}` }]]

// Retourne { text, alert, after? } : la fenêtre à montrer à cette seule personne (alert : fenêtre à valider, sinon bandeau bref)
// et, éventuellement, la suite à exécuter une fois la réponse envoyée.
export const onButton = async (chat, me, data) => {
  const [kind, sid, arg] = String(data).split(':')
  const g = getGame(chat)
  if (!g || sidOf(g) !== sid) return { text: 'Cette partie est terminée.', alert: true }

  if (kind === 'r') {
    const p = findPlayer(g, me.ids)
    if (!p) return { text: 'Tu ne joues pas dans cette partie. Rejoins la prochaine avec /join !', alert: true }
    if (g.phase === 'lobby') return { text: 'Les rôles ne sont pas encore distribués.', alert: true }
    return { text: roleAlert(g, p), alert: true }
  }

  if (kind === 'v') {
    const voter = findAlive(g, me.ids)
    if (!voter) return { text: 'Seuls les joueurs encore en jeu votent.', alert: true }
    const suspect = g.players[Number(arg)]
    if (!suspect || g.eliminated.has(suspect)) return { text: 'Ce joueur n’est plus en jeu.', alert: true }
    return castVote(chat, g, voter, suspect)
  }
  return { text: '', alert: false }
}
