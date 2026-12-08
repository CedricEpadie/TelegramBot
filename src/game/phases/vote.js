// Phase 5 · Vote : un bouton par joueur sous le message de vote ; dépouillement à la fin.
import { config } from '../../config.js'
import { say, typing, editMsg } from '../../telegram/messenger.js'
import { sayVisual } from '../../render/svg.js'
import { voteChartSvg } from '../../render/voteChart.js'
import { sleep, tag } from '../../core/utils.js'
import { getGame, isActive } from '../store.js'
import { phaseTimer, stopTimers } from '../lifecycle.js'
import { persistGame } from '../persistence.js'
import { alivePlayers, jidsOf, listOf, labelOf } from '../players.js'
import { header } from '../phases-meta.js'
import { pl, count, voteQuestion } from '../wording.js'
import { scoreVotes, mancheLines } from '../scoring.js'
import { resolveVote } from './verdict.js'
import { voteStats } from '../highlights.js'
import { sidOf } from '../sid.js'
import { host, phrase } from '../voice.js'

const { voteSeconds } = config.game

const pendingVoters = (g) => alivePlayers(g).filter((p) => !g.votes.has(p))

// Compte à rebours du vote (aussi utilisé à la reprise après un redémarrage)
export const armVote = (g, seconds) =>
  phaseTimer(g, seconds, () => endVote(g.key), {
    marks: [30, 15, 5],
    tick: (m) => {
      const waiting = pendingVoters(g)
      return say(
        g.key,
        `⏳ *${m} s* — ${g.votes.size}/${alivePlayers(g).length} ${pl(g.votes.size, 'vote')}.\n🕐 En attente : ${waiting.map((p) => tag(p.jid)).join(', ')}`,
        waiting.map((p) => p.jid)
      )
    },
  })

// Un bouton par joueur encore en jeu, deux par ligne ; « v:<partie>:<n° du joueur> »
const voteKeyboard = (g) => {
  const rows = []
  const row = []
  for (const p of alivePlayers(g)) {
    row.push({ text: Array.from(labelOf(p)).slice(0, 24).join(''), data: `v:${sidOf(g)}:${g.players.indexOf(p)}` })
    if (row.length === 2) rows.push(row.splice(0))
  }
  if (row.length) rows.push(row)
  return rows
}

const voteText = (g, left = voteSeconds) => {
  const waiting = pendingVoters(g)
  return (
    `${header('vote', g)}🗳️ *${voteQuestion(g)}*\n${host('voteStart')}\n\n${listOf(g)}\n\n` +
    `👇 Appuie sur le *nom de ton suspect* : un seul choix, modifiable tant que le vote est ouvert.\n` +
    `🔒 Les votes restent secrets jusqu’au dépouillement : seul toi vois ta confirmation.\n` +
    `⏱️ *${left} s* (le vote s’arrête dès que tout le monde a voté).\n\n` +
    `📊 ${g.votes.size}/${alivePlayers(g).length} ${pl(g.votes.size, 'vote')}` +
    (g.votes.size && waiting.length && waiting.length <= 3 ? ` • 🕐 En attente : ${waiting.map((p) => tag(p.jid)).join(', ')}` : '')
  )
}

export const startVote = async (key) => {
  const g = getGame(key)
  if (!g || g.phase !== 'discuss') return
  stopTimers(g)
  g.phase = 'vote'
  g.votes = new Map() // votant (joueur) → suspect (joueur)
  armVote(g, voteSeconds)
  g.voteMsg = await say(key, voteText(g), jidsOf(g), { buttons: voteKeyboard(g) })
}

// Le compteur du message de vote est rafraîchi au plus toutes les 3 s : l'éditer à chaque vote ferait inutilement beaucoup d'envois
const refreshVote = (g) => {
  if (g.voteRefresh) return
  g.voteRefresh = setTimeout(() => {
    g.voteRefresh = null
    if (g.phase === 'vote') editMsg(g.key, g.voteMsg, voteText(g), jidsOf(g), { buttons: voteKeyboard(g) })
  }, 3000)
}

// Un joueur appuie sur le nom d'un suspect. Retourne ce qu'on lui montre (à lui seul) et la suite éventuelle.
export const castVote = (chat, g, voter, suspect) => {
  if (g.phase !== 'vote') return { text: 'Le vote est terminé.', alert: true }
  if (suspect === voter) return { text: 'Tu ne peux pas voter pour toi-même 😉', alert: true }
  const changed = g.votes.has(voter)
  g.votes.set(voter, suspect) // un vote par personne : le dernier compte
  persistGame(g)
  const text = `${changed ? '🔄 Vote changé' : '🗳️ Vote enregistré'} : ${labelOf(suspect)}`
  if (!pendingVoters(g).length) return { text, alert: false, after: () => endVote(chat) }
  refreshVote(g)
  return { text, alert: false }
}

export const endVote = async (key) => {
  const g = getGame(key)
  if (!g || g.phase !== 'vote') return
  stopTimers(g)
  g.phase = 'counting'
  clearTimeout(g.voteRefresh)
  g.voteRefresh = null
  // plus de boutons : le message reste, avec le décompte final
  if (g.voteMsg) editMsg(key, g.voteMsg, `${header('vote', g)}🗳️ *Vote terminé* — ${g.votes.size}/${alivePlayers(g).length} ${pl(g.votes.size, 'vote')}.`, [], { buttons: [] })

  await say(key, `🔔 *Le vote est clos !*\n${phrase('counting')}`)
  await typing(key, 2500)
  if (!isActive(g)) return

  const counts = new Map()
  for (const target of g.votes.values()) counts.set(target, (counts.get(target) || 0) + 1)
  const ranking = [...counts.entries()].sort((a, b) => b[1] - a[1])

  g.voteStats = voteStats(g) // pour le « moment fort » de fin de partie
  scoreVotes(g) // points des votes justes

  if (!ranking.length) return resolveVote(key, g, { accused: null, tie: false, ranking })

  const detail = [...g.votes.entries()].map(([voter, target]) => `• ${tag(voter.jid)} ➜ ${tag(target.jid)}`).join('\n')
  const lines = ranking.map(([p, c]) => `${'🟥'.repeat(c)} ${tag(p.jid)} — ${count(c, 'vote')}`).join('\n')
  const abstainers = pendingVoters(g)
  const [top, topCount] = ranking[0]
  const tie = ranking.length > 1 && ranking[1][1] === topCount

  const missing = abstainers.length ? `\n\n🙈 N’ont pas voté : ${abstainers.map((p) => tag(p.jid)).join(', ')}` : ''
  // Graphique en image (barres + qui a voté pour qui) ; la légende garde les @mentions. Texte complet si l’image est impossible.
  await sayVisual(key, {
    svg: () => voteChartSvg(g, ranking, abstainers),
    caption: `📊 *Résultat du vote*\n\n🔍 *Détail*\n${detail}${missing}`,
    fallback: `📊 *Résultat du vote*\n\n${lines}\n\n🔍 *Détail*\n${detail}${missing}`,
    mentions: jidsOf(g),
  })
  if (g.format === 'rounds') {
    const pts = mancheLines(g)
    await say(key, pts.length ? `📈 *Points de la manche ${g.manche}*\n${pts.join('\n')}` : `📈 Aucun point marqué à la manche ${g.manche}.`, jidsOf(g))
  }
  await sleep(2500)
  if (!isActive(g)) return

  return resolveVote(key, g, { accused: tie ? null : top, tie, ranking })
}
