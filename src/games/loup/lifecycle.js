// 🏁 Fin de partie : victoire, statistiques, annulation
import { P } from './config.js'
import { say, lockGroup } from './io.js'
import { tag } from '../../core/utils.js'
import { alive, jidsOf, listOf, living } from './players.js'
import { stopTimers } from './timers.js'
import { dropGame } from './state.js'
import { ROLES, didWin } from './roles.js'
import { endWolfGroup, endDeadGroup } from './sideGroups.js'
import { recordGame } from './stats.js'
import { clearSave } from './saves.js'
import { tell } from './narrator.js'
import { refreshStyles } from './insights.js'
import { STYLE_BY_ID } from './style.js'
import { closingExtras } from './social.js'

export const winnerOf = (g) => {
  const alivePl = living(g)
  if (!alivePl.length) return 'egalite'
  const wolves = alivePl.filter((p) => p.role === 'loup').length
  if (wolves === 0) return 'village'
  if (wolves >= alivePl.length - wolves) return 'loups'
  return null
}

export const finish = async (g, winner) => {
  if (!alive(g)) return
  g.over = true
  stopTimers(g)
  dropGame(g.key)
  clearSave(g.key)
  if (g.locked) await lockGroup(g, false)

  let progress = []
  try {
    progress = recordGame(g, winner) // statistiques persistantes + XP gagnée par chacun
  } catch (e) {
    console.error('[loup] statistiques non enregistrées :', e)
  }

  const winners = g.players.filter((p) => didWin(p.role, winner))
  const title = tell(winner === 'village' ? 'winVillage' : winner === 'loups' ? 'winWolves' : 'winDraw')
  const recap = g.players.map((p) => `${ROLES[p.role].emoji} ${tag(p.jid)} — ${ROLES[p.role].label}${p.alive ? '' : ' 💀'}${p.wasMayor ? ' 👑' : ''}`).join('\n')
  await say(
    g.key,
    `🏁 *FIN DE PARTIE*\n\n${title}\n\n${winners.length ? `🏆 Vainqueur(s) : ${listOf(winners)}` : '💀 Aucun vainqueur'}\n\n🎭 *Les rôles*\n${recap}\n\n` +
      `🏆 *${P}top* : classement • 📈 *${P}stats* : ton profil • Rejouer : *${P}loup*`,
    jidsOf(g.players)
  )

  // Progression : seuls ceux qui passent un niveau sont mentionnés
  const ups = progress.filter((x) => x.level > x.levelBefore)
  if (ups.length) {
    await say(g.key, ups.map((x) => `⬆️ ${tag(x.p.jid)} passe *niveau ${x.level}* (+${x.gain} XP)`).join('\n'), ups.map((x) => x.p.jid))
  }

  // Surnoms : nouveaux surnoms et changements de style, avec la raison chiffrée (au plus 4 lignes). Protégé : jamais bloquant.
  try {
    const changes = refreshStyles(g.key, progress.map((x) => x.p.num))
    if (changes.length) {
      const shown = changes.slice(0, 4)
      const jidOf = (n) => g.players.find((p) => p.num === n)?.jid
      const lines = shown.map((c) => {
        const to = STYLE_BY_ID[c.to]
        return c.first ? `🏷️ ${tag(jidOf(c.num))} reçoit le surnom ${to.emoji} *${to.label}* — ${c.reason}. ${to.joke}` : `🔄 ${tag(jidOf(c.num))} : « ${STYLE_BY_ID[c.from]?.label || 'son ancien style'} » devient ${to.emoji} *${to.label}* — ${c.reason}. ${to.joke}`
      })
      if (changes.length > shown.length) lines.push(`…et ${changes.length - shown.length} autre(s) surnom(s) : *${P}loup stats* pour découvrir le tien.`)
      await say(g.key, lines.join('\n'), shown.map((c) => jidOf(c.num)).filter(Boolean))
    }
  } catch (e) {
    console.warn('[loup] surnoms non mis à jour :', e.message)
  }
  await closingExtras(g) // résultat des paris, composition gardée pour /loup revanche
  await Promise.all([endWolfGroup(g), endDeadGroup(g)])
}

export const abort = async (g) => {
  g.aborted = true
  stopTimers(g)
  dropGame(g.key)
  clearSave(g.key)
  g.finishStep?.()
  if (g.locked) await lockGroup(g, false)
  await Promise.all([endWolfGroup(g, { quick: true }), endDeadGroup(g, { quick: true })])
}
