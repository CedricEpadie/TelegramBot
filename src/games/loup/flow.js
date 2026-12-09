// ▶️ Déroulement d'une partie : lancement, distribution des rôles en privé, boucle nuit/jour
import { MIN_PLAYERS, MAYOR, P, READ_SECONDS, SELF_DESTRUCT } from './config.js'
import { say, sendImage, sendPrivateImage, lockGroup } from './io.js'
import { sleep, tag } from '../../core/utils.js'
import { alive, listOf, jidsOf } from './players.js'
import { composition, compoText, ROLES } from './roles.js'
import { stopTimers, waitStep } from './timers.js'
import { games, dropGame } from './state.js'
import { abort } from './lifecycle.js'
import { createWolfGroup, setWolfGroupOpen } from './sideGroups.js'
import { assignRolesAvoiding } from './assignment.js'
import { recentRoles, recordRoles } from './roleHistory.js'
import { saveGame } from './saves.js'
import { night } from './night.js'
import { day } from './day.js'
import { botLink } from '../../game/dm.js'
import { roleCardFor } from './cards/roleCard.js'
import { gameCompositionCard } from './cards/infoCards.js'
import { openBets } from './social.js'

// Boucle de jeu. À chaque tour on sauvegarde la partie (reprise possible après un redémarrage) puis on joue
// la nuit et le jour. resumeAt = 'day' : on reprend directement au jour en cours.
const playLoop = async (g, resumeAt = 'night') => {
  let skipNight = resumeAt === 'day'
  while (alive(g) && !g.over) {
    if (!skipNight) {
      saveGame(g, 'night')
      await night(g)
      if (!alive(g) || g.over) return
    }
    skipNight = false
    saveGame(g, 'day')
    await day(g)
  }
}

// Exécute `play` en protégeant la partie : en cas d'erreur, elle est interrompue proprement.
const guarded = async (g, play) => {
  try {
    await play()
  } catch (e) {
    console.error('[loup] erreur dans la partie :', e)
    if (alive(g)) {
      await say(g.key, '💥 Une erreur est survenue : la partie est interrompue.')
      await abort(g)
    }
  }
}

const runGame = (g) =>
  guarded(g, async () => {
    await distribute(g)
    await playLoop(g)
  })

// Reprise d'une partie sauvegardée (après un redémarrage) : la phase en cours recommence depuis son début.
export const resumeGame = (g, resumeAt) =>
  guarded(g, async () => {
    g.phase = resumeAt === 'day' ? 'day' : 'night'
    if (resumeAt === 'day') await lockGroup(g, false) // le groupe a pu rester fermé
    await setWolfGroupOpen(g, false)
    await playLoop(g, resumeAt)
  })

// Texte de la carte privée : le rôle et son pouvoir
export const roleCardText = (g, p) => {
  const R = ROLES[p.role]
  const mates = p.role === 'loup' ? g.players.filter((x) => x.role === 'loup' && x !== p) : []
  return (
    `${R.emoji} *TON RÔLE : ${R.label}*\n_${R.camp}_\n\n${R.lines.join(' ').replace(/\s+/g, ' ')}\n\n` +
    (mates.length ? `🐺 Tes complices : ${mates.map((m) => m.name || tag(m.jid)).join(', ')}\n\n` : p.role === 'loup' ? '🐺 Tu es le seul loup.\n\n' : '') +
    `🤫 Ne le montre à personne.${SELF_DESTRUCT ? ` Ce message s'efface après ${SELF_DESTRUCT} s : lis-le bien !` : ''}`
  )
}

// Envoie la carte de rôle (image, texte en légende) en privé ; retourne le message, ou null si le joueur est injoignable
export const sendRoleCard = (g, p) => sendPrivateImage(p, roleCardFor(g, p).render, { caption: roleCardText(g, p), destruct: SELF_DESTRUCT })

const distribute = async (g) => {
  g.phase = 'roles'
  const total = g.players.length
  const roles = composition(total)
  const history = recentRoles(g.key, g.players)
  // tirage pondéré par les dernières parties ; en revanche, jamais exactement les mêmes loups que la partie précédente
  const assigned = assignRolesAvoiding(g.players, roles, history, g.avoidWolves)
  g.players.forEach((p) => (p.role = assigned.get(p)))
  recordRoles(g)
  g.prompts = new Map()
  g.witch = { life: true, death: true }
  g.lastProtected = null
  g.nightNo = 0

  await say(g.key, `🎴 *DISTRIBUTION DES RÔLES*\n\n👥 ${total} joueurs : ${listOf(g.players)}\n\n📩 Je vous envoie votre rôle *en message privé*…`, jidsOf(g.players))
  const failed = []
  for (const p of g.players) {
    if (!alive(g)) return
    const sent = await sendRoleCard(g, p)
    if (!sent) failed.push(p)
    await sleep(120)
  }
  if (!alive(g)) return
  if (failed.length) {
    await say(
      g.key,
      `⚠️ Je n'ai pas pu écrire en privé à ${listOf(failed)}.\n👉 Ouvrez ma conversation (${botLink()}), appuyez sur *Démarrer*, puis tapez *${P}role* ici : je vous renvoie votre rôle.`,
      jidsOf(failed)
    )
  }
  await createWolfGroup(g)
  if (!alive(g)) return
  const compoCaption = `📖 Lisez bien votre rôle (renvoi : *${P}role*).\n` + (MAYOR ? '👑 Un maire sera élu au matin du jour 1.\n' : '') + `🌙 La première nuit tombe dans *${READ_SECONDS} s*…`
  await sendImage(g.key, () => gameCompositionCard(roles), { caption: `🎭 *Composition de la partie*\n${compoCaption}`, fallback: `🎭 *Composition de la partie*\n${compoText(roles)}\n\n${compoCaption}` })
  await openBets(g) // paris des spectateurs, jusqu'à la fin du premier vote
  if (!alive(g)) return
  await waitStep(g, READ_SECONDS, { marks: [10, 5], tick: (m) => say(g.key, `⏳ La nuit tombe dans *${m} s*…`) })
}

export const beginGame = async (key, manual = false) => {
  const g = games.get(key)
  if (!g || g.phase !== 'lobby') return
  if (g.players.length < MIN_PLAYERS) {
    if (manual) return say(key, `⛔ Il manque encore *${MIN_PLAYERS - g.players.length}* joueur(s) (${g.players.length}/${MIN_PLAYERS} minimum).`)
    dropGame(key)
    stopTimers(g)
    return say(key, `😕 Pas assez de joueurs (${g.players.length}/${MIN_PLAYERS} minimum). Partie annulée.`)
  }
  stopTimers(g)
  g.phase = 'roles'
  return runGame(g)
}
