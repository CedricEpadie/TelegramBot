// ♻️ Reprise des parties après un redémarrage ou un plantage.
// La phase en cours (nuit ou jour) recommence depuis son début, avec les rôles, les morts, les potions, le maire et les groupes annexes.
import { RESUME_MAX_MINUTES } from './config.js'
import { say, setGroupLocked } from './io.js'
import { games, putGame } from './state.js'
import { clearSave, loadSaves } from './saves.js'
import { jidsOf } from './players.js'
import { resumeGame } from './flow.js'

const restore = (s) => {
  const players = s.players.map((d) => ({ ...d, ids: new Set(d.ids) }))
  const byNum = (n) => players.find((p) => p.num === n) || null
  return {
    key: s.key,
    gameId: s.gameId || `${s.key}#${s.savedAt}`,
    phase: s.resumeAt === 'day' ? 'day' : 'night',
    starter: byNum(s.starter) || players[0],
    players,
    timer: null,
    ticks: [],
    deadline: 0,
    prompts: new Map(),
    nightNo: s.nightNo,
    witch: s.witch,
    lastProtected: byNum(s.lastProtected),
    mayor: byNum(s.mayor),
    deadNoticed: s.deadNoticed,
    locked: !!s.locked,
    perms: s.perms || null,
    avoidWolves: new Set(s.avoidWolves || []),
    bets: s.bets || [],
    betsOpen: !!s.betsOpen,
    voteLog: (s.voteLog || []).flatMap((v) => {
      const voter = byNum(v.voter)
      const target = byNum(v.target)
      return voter && target ? [{ night: v.night, voter, target }] : []
    }),
    deadGroup: s.deadGroup && { jid: s.deadGroup.jid, added: new Set(s.deadGroup.added.map(byNum).filter(Boolean)), necroIn: false, deadNeeding: [] },
    wolfGroup: s.wolfGroup && { jid: s.wolfGroup.jid, present: s.wolfGroup.present, removed: new Set(s.wolfGroup.removed.map(byNum).filter(Boolean)), locked: false, perms: s.wolfGroup.perms || null },
  }
}

// À appeler une fois connecté. Ne bloque pas : chaque partie reprise tourne en arrière-plan.
export const resumeGames = async () => {
  for (const s of loadSaves()) {
    if (games.has(s.key)) continue
    const ageMin = (Date.now() - s.savedAt) / 60000
    if (ageMin > RESUME_MAX_MINUTES) {
      console.log(`[loup] sauvegarde trop ancienne (${Math.round(ageMin)} min), partie abandonnée : ${s.key}`)
      clearSave(s.key)
      await setGroupLocked(s.key, { perms: s.perms || null }, false) // le groupe a pu rester fermé
      await say(s.key, '🕯️ La partie précédente a été interrompue par un redémarrage et est trop ancienne pour reprendre. Relancez-en une avec */loup* !')
      continue
    }
    const g = restore(s)
    putGame(g)
    console.log(`[loup] reprise de la partie ${g.key} (${s.resumeAt}, nuit ${g.nightNo})`)
    await say(g.key, `♻️ *Le bot a redémarré.* La partie reprend ${s.resumeAt === 'day' ? `au début du jour ${g.nightNo}` : `à la nuit ${g.nightNo + 1}`}, tous les rôles et les morts sont conservés.`, jidsOf(g.players))
    resumeGame(g, s.resumeAt).catch((e) => console.error('[loup]', e))
  }
}
