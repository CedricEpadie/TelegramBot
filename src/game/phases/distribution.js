// Phase 2 · Distribution des rôles : un bouton « Voir mon rôle » sous un message du groupe. Le rôle s'affiche dans une
// fenêtre que seule la personne qui appuie voit (aucun message privé, donc rien à démarrer ni à effacer), et se revoit à volonté.
import { config } from '../../config.js'
import { say } from '../../telegram/messenger.js'
import { jidsOf, listOf } from '../players.js'
import { header } from '../phases-meta.js'
import { getMode } from '../modes/index.js'
import { askTurn } from './clues.js'
import { modeLabel } from '../wording.js'
import { phaseTimer } from '../lifecycle.js'
import { isActive } from '../store.js'
import { roleButton } from '../buttons.js'

const { readSeconds } = config.game

export const distributeRoles = async (key, g) => {
  const mode = getMode(g.mode)
  const { secretLabel } = mode
  const total = g.players.length
  if (!isActive(g)) return
  g.phase = 'ready'
  await say(
    key,
    `${header('dm', g)}👥 ${total} joueurs : ${listOf(g)}\n🏷️ Catégorie : ${g.category}\n🎮 Mode : ${modeLabel(g, mode)}\n` +
      (g.imposters.length > 1 ? `🥷 *${g.imposters.length} imposteurs* se cachent parmi vous !\n` : '') +
      (g.format === 'rounds' ? `🔁 Plusieurs manches : un joueur éliminé par manche, jusqu’à ${config.rounds.stopAt} joueurs.\n` : '') +
      `\n🎭 *Les rôles sont distribués !*\n` +
      `👇 Appuie sur le bouton : ton ${secretLabel} s’affiche dans une fenêtre que *toi seul* peux voir. Tu peux la rouvrir à tout moment.\n\n` +
      `🎬 Les indices commencent dans *${readSeconds} s*…`,
    jidsOf(g),
    { buttons: roleButton(g) }
  )
  if (!isActive(g)) return
  armReady(g, readSeconds)
}

// Compte à rebours avant les indices (aussi utilisé à la reprise après un redémarrage)
export const armReady = (g, seconds) =>
  phaseTimer(g, seconds, () => askTurn(g.key), {
    marks: [10, 5],
    tick: (m) => say(g.key, `⏳ Début des indices dans *${m} s*…`),
  })
