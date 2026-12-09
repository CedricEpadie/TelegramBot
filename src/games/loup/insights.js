// 🔎 Analyses du journal des parties du Loup-Garou : surnoms, titres, bête noire et victime.
// Tout est calculé à la demande à partir de loup_results et loup_votes ; seul le surnom courant est mémorisé (réglage `loup_style:<num>`).
import { getDb } from '../../storage/db.js'
import { getSetting, setSetting } from '../../storage/settings.js'
import { STYLE_WINDOW_GAMES, STYLE_MIN_GAMES } from './config.js'
import { pickStyle, scoreOf, STYLE_BY_ID } from './style.js'

const median = (list) => {
  if (!list.length) return 0
  const a = [...list].sort((x, y) => x - y)
  const mid = Math.floor(a.length / 2)
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2
}

// Métriques d'un joueur sur ses `window` dernières parties (voir style.js pour le sens de chaque champ)
const metricsOf = (d, chat, num, window = STYLE_WINDOW_GAMES) => {
  const rows = d.prepare('SELECT game_id, role, won, survived, mayor, death_night, messages FROM loup_results WHERE group_jid = ? AND num = ? ORDER BY id DESC LIMIT ?').all(chat, num, window)
  const m = { games: rows.length, wins: 0, wolfGames: 0, wolfWins: 0, villageGames: 0, survived: 0, early: 0, mayor: 0, votes: 0, votesRight: 0, received: 0, msgGames: 0, msgSum: 0 }
  const roles = new Set()
  for (const r of rows) {
    roles.add(r.role)
    m.wins += r.won
    m.survived += r.survived
    m.mayor += r.mayor
    if (!r.survived && r.death_night != null && r.death_night <= 1) m.early++
    if (r.role === 'loup') {
      m.wolfGames++
      m.wolfWins += r.won
    } else m.villageGames++
    if (r.messages != null) {
      m.msgGames++
      m.msgSum += r.messages
    }
  }
  if (rows.length) {
    const ids = rows.map((r) => r.game_id)
    const marks = ids.map(() => '?').join(',')
    for (const v of d.prepare(`SELECT voter, target, voter_role, target_role FROM loup_votes WHERE group_jid = ? AND game_id IN (${marks}) AND (voter = ? OR target = ?)`).all(chat, ...ids, num, num)) {
      if (v.voter === num && v.voter_role !== 'loup') {
        m.votes++
        if (v.target_role === 'loup') m.votesRight++
      }
      if (v.target === num && v.target_role !== 'loup') m.received++
    }
  }
  const g = Math.max(1, m.games)
  m.winRate = m.wins / g
  m.survivalRate = m.survived / g
  m.earlyRate = m.early / g
  m.mayorRate = m.mayor / g
  m.accuracy = m.votes ? m.votesRight / m.votes : 0
  m.receivedPerGame = m.received / Math.max(1, m.villageGames)
  m.msgPerGame = m.msgGames ? m.msgSum / m.msgGames : 0
  m.distinctRoles = roles.size
  return m
}

// Métriques de tous les joueurs du groupe + références du groupe (médiane des messages, moyenne des votes reçus)
export const chatProfile = (chat) => {
  const d = getDb()
  const nums = d.prepare('SELECT DISTINCT num FROM loup_results WHERE group_jid = ?').all(chat).map((r) => r.num)
  const metrics = new Map(nums.map((n) => [n, metricsOf(d, chat, n)]))
  const settled = [...metrics.values()].filter((m) => m.games >= STYLE_MIN_GAMES)
  const msgs = settled.filter((m) => m.msgGames >= STYLE_MIN_GAMES).map((m) => m.msgPerGame)
  const rec = settled.filter((m) => m.villageGames >= 1).map((m) => m.receivedPerGame)
  return { metrics, baselines: { msgMedian: median(msgs), receivedMean: rec.length ? rec.reduce((a, b) => a + b, 0) / rec.length : 0 } }
}

const styleOf = (chat, num) => getSetting(chat, `loup_style:${num}`)

// Surnom d'un joueur pour l'affichage : { id, style, games, need, reason } — id null tant qu'il n'a pas STYLE_MIN_GAMES parties
export const styleInfoOf = (chat, num) => {
  const { metrics, baselines } = chatProfile(chat)
  const m = metrics.get(num) || metricsOf(getDb(), chat, num)
  const id = styleOf(chat, num) || pickStyle(m, baselines)?.id || null
  const style = id ? STYLE_BY_ID[id] : null
  return { id, style, games: m.games, need: STYLE_MIN_GAMES, reason: style ? style.reason(m, baselines) : null }
}

// Met à jour le surnom des joueurs après une partie. Retourne les changements : [{ num, from, to, reason, first }]
// Hystérésis : on garde l'ancien surnom s'il s'applique encore et que le nouveau n'est pas nettement plus marqué (×1,25).
export const refreshStyles = (chat, nums) => {
  const { metrics, baselines } = chatProfile(chat)
  const changes = []
  for (const num of nums) {
    const m = metrics.get(num)
    if (!m) continue
    const best = pickStyle(m, baselines)
    if (!best) continue // pas encore assez de parties
    const current = styleOf(chat, num)
    let keep = current || best.id
    if (current && current !== best.id) {
      const old = scoreOf(current, m, baselines)
      if (old < 1 || best.score >= 1.25 * old) keep = best.id
    }
    if (keep === current) continue
    setSetting(chat, `loup_style:${num}`, keep)
    changes.push({ num, from: current || null, to: keep, reason: STYLE_BY_ID[keep].reason(m, baselines), first: !current })
  }
  return changes
}

// « loups démasqués » : votes d'un villageois contre un loup qui a bien été éliminé par ce vote
const UNMASKED = `v.group_jid = ? AND v.voter = ? AND v.voter_role <> 'loup' AND v.target_role = 'loup'
  AND EXISTS (SELECT 1 FROM loup_results r WHERE r.game_id = v.game_id AND r.group_jid = v.group_jid AND r.num = v.target AND r.death_kind = 'vote' AND r.death_night = v.night)`

// Données pour titles.js
export const titleStats = (chat, num) => {
  const d = getDb()
  const rows = d.prepare('SELECT role, won, survived, mayor FROM loup_results WHERE group_jid = ? AND num = ? ORDER BY id').all(chat, num)
  let streak = 0
  let best = 0
  for (const r of rows) {
    streak = r.won ? streak + 1 : 0
    best = Math.max(best, streak)
  }
  let prestige = 0
  try {
    prestige = JSON.parse(getSetting(chat, `prestige:${num}`) || 'null')?.n || 0
  } catch {
    /* prestige illisible : ignoré */
  }
  return {
    winsWolf: rows.filter((r) => r.won && r.role === 'loup').length,
    unmasked: d.prepare(`SELECT COUNT(*) AS n FROM loup_votes v WHERE ${UNMASKED}`).get(chat, num).n,
    survived: rows.filter((r) => r.survived).length,
    mayor: rows.filter((r) => r.mayor).length,
    bestStreak: best,
    played: rows.length,
    prestige,
  }
}

// { nemesis, target, unmasked } : chacun { num, name, n, wrong? } ou null (minimum 2 votes pour figurer)
export const rivalsOf = (chat, num, min = 2) => {
  const d = getDb()
  const nameOf = (n) => d.prepare("SELECT name FROM loup_results WHERE group_jid = ? AND num = ? AND name != '' ORDER BY id DESC LIMIT 1").get(chat, n)?.name || ''
  const pack = (row, key, extra = {}) => (row && row.n >= min ? { num: row[key], name: nameOf(row[key]), n: row.n, ...extra } : null)
  const nemesis = d.prepare("SELECT voter, COUNT(*) AS n, SUM(CASE WHEN target_role <> 'loup' THEN 1 ELSE 0 END) AS wrong FROM loup_votes WHERE group_jid = ? AND target = ? AND voter <> ? GROUP BY voter ORDER BY n DESC, voter ASC LIMIT 1").get(chat, num, num)
  const target = d.prepare('SELECT target, COUNT(*) AS n FROM loup_votes WHERE group_jid = ? AND voter = ? AND target <> ? GROUP BY target ORDER BY n DESC, target ASC LIMIT 1').get(chat, num, num)
  const unmasked = d.prepare(`SELECT v.target, COUNT(*) AS n FROM loup_votes v WHERE ${UNMASKED} GROUP BY v.target ORDER BY n DESC, v.target ASC LIMIT 1`).get(chat, num)
  return { nemesis: pack(nemesis, 'voter', { wrong: nemesis?.wrong }), target: pack(target, 'target'), unmasked: pack(unmasked, 'target') }
}
