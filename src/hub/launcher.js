// 🎮 Lanceur unique : « /jeux » affiche un bouton par jeu ; un appui ouvre la partie, comme si on avait tapé la commande.
import { listGames, getGameDef, activeGameOf } from './registry.js'
import { checkLobbyReach } from './reach.js'

export const LAUNCH_PREFIX = 'j:'

// Boutons du lanceur (aucun si une partie occupe déjà le groupe)
export const launcherButtons = (chat) => {
  if (chat && activeGameOf(chat)) return undefined
  const rows = listGames()
    .filter((d) => d.available)
    .map((d) => [{ text: `${d.emoji} ${d.name}`, data: `${LAUNCH_PREFIX}${d.id}` }])
  return rows.length ? rows : undefined
}

// Appui sur un bouton du lanceur : { text, alert } pour la fenêtre visible par cette seule personne
export const onLaunchButton = async (chat, me, data, isGroup) => {
  const def = getGameDef(String(data).slice(LAUNCH_PREFIX.length))
  if (!def?.available) return { text: 'Ce jeu n’est pas disponible.', alert: true }
  if (!isGroup) return { text: 'Les jeux se jouent dans un groupe : ajoute-moi à ton groupe d’amis.', alert: true }
  const busy = activeGameOf(chat)
  if (busy) return { text: `${busy.emoji} ${busy.name} est déjà en cours dans ce groupe.`, alert: true }
  const game = def.getGame(chat)
  await def.open.run({ chat, isGroup, me, mentioned: [], word: '', rest: [], raw: '', game, isStarter: false, gameDef: def })
  await checkLobbyReach(chat).catch(() => {})
  return { text: `${def.emoji} Partie ouverte !`, alert: false }
}

