// Phase 2 · Distribution des rôles : chaque joueur reçoit son rôle en message privé du bot.
// Telegram n'autorise un message privé qu'à qui a déjà écrit au bot : pour les autres, le groupe l'indique et propose le bouton
// « Voir mon rôle » (fenêtre visible par la seule personne qui appuie) en secours.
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
import { sendRoles, botLink } from '../dm.js'
import { tag } from '../../core/utils.js'

const { readSeconds } = config.game

export const distributeRoles = async (key, g) => {
  const mode = getMode(g.mode)
  const total = g.players.length
  if (!isActive(g)) return
  g.phase = 'ready'
  const failed = await sendRoles(g)
  if (!isActive(g)) return
  await say(
    key,
    `${header('dm', g)}👥 ${total} joueurs : ${listOf(g)}\n🏷️ Catégorie : ${g.category}\n🎮 Mode : ${modeLabel(g, mode)}\n` +
      (g.imposters.length > 1 ? `🥷 *${g.imposters.length} imposteurs* se cachent parmi vous !\n` : '') +
      (g.format === 'rounds' ? `🔁 Plusieurs manches : un joueur éliminé par manche, jusqu’à ${config.rounds.stopAt} joueurs.\n` : '') +
      `\n🎭 *Les rôles sont distribués !*\n` +
      `📩 Chacun a reçu son rôle *en message privé* du bot.\n` +
      (failed.length
        ? `\n⚠️ Je ne peux pas écrire à ${failed.map((p) => tag(p.jid)).join(', ')}. Ouvre ${botLink()} et appuie sur *Démarrer* (une seule fois), puis tape /role dans le groupe. En attendant, appuie sur le bouton ci-dessous : ton rôle s’affiche pour toi seul.\n`
        : '') +
      `\n🎬 Les indices commencent dans *${readSeconds} s*…`,
    jidsOf(g),
    failed.length ? { buttons: roleButton(g) } : {}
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
