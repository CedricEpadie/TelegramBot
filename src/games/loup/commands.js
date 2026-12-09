// 🕹️ Commandes « /loup … »
import { config } from '../../config.js'
import { say } from '../../telegram/messenger.js'
import { getBotUsername } from '../../telegram/messageHandler.js'
import { maintenanceActive, MAINTENANCE_TEXT } from '../../core/maintenance.js'
import { onCooldown } from '../../core/cooldown.js'
import { norm, num, tag } from '../../core/utils.js'
import { isAdmin } from '../../core/admin.js'
import { otherActiveGame, markLastGame } from '../../hub/registry.js'
import { weekWindow, groupStats } from '../../storage/scores.js'
import { levelOf, stars } from '../../game/levels.js'
import { MIN_PLAYERS, MAX_PLAYERS, LOBBY_SECONDS, REVANCHE_MAX_MINUTES, REVANCHE_LOBBY_SECONDS } from './config.js'
import { games, putGame } from './state.js'
import { findPlayer, hasId, jidsOf, listOf, living, plainName, toPlayer } from './players.js'
import { ROLES, ROLE_ORDER } from './roles.js'
import { tell } from './narrator.js'
import { waitStep, finishStep } from './timers.js'
import { beginGame, sendRoleCard } from './flow.js'
import { abort } from './lifecycle.js'
import { registerVote } from './day.js'
import { isVotePhase } from './mayor.js'
import { RULES, ROLES_TEXT, HELP } from './texts.js'
import { botRights, isChatAdmin, memberStatus } from './io.js'
import { resendWolfLink, resendDeadLink } from './sideGroups.js'
import { linkedGroup, setLink, clearLink, sideGroupOf } from './links.js'
import { topOf, statsOf, profiles, recentRolesOf, nameOf } from './stats.js'
import { sendImage } from './io.js'
import { rulesCard, rolesCard, compositionCard } from './cards/infoCards.js'
import { podiumCard } from './cards/endCards.js'
import { statsCard } from './cards/statsCard.js'
import { lastRosterOf, voyantsTop } from './social.js'
import { styleInfoOf, titleStats, rivalsOf } from './insights.js'
import { titleProgress } from './titles.js'

const P = config.prefix
const logError = (e) => console.error('[loup]', e)
const MEDALS = ['🥇', '🥈', '🥉']
const botLink = () => {
  const u = getBotUsername()
  return u ? `https://t.me/${u}?start=role` : 'le bot'
}

// ───────── Salle d'attente ─────────
// Crée la salle et lance son compte à rebours (départ automatique). `avoidWolves` : loups de la partie précédente (revanche).
const startLobby = async ({ chat, starter, players, seconds, marks, intro, mentions, avoidWolves = null }) => {
  const created = { key: chat, gameId: `${chat}#${Date.now()}`, phase: 'lobby', starter, players, timer: null, ticks: [], deadline: 0, prompts: new Map(), nightNo: 0 }
  if (avoidWolves) created.avoidWolves = avoidWolves
  putGame(created)
  markLastGame(chat, 'loup')
  const rights = await botRights(chat)
  const warn = rights && !rights.canRestrict ? `\n⚠️ Je ne suis pas *admin* (droit « Bannir/restreindre ») : je ne pourrai pas fermer le groupe la nuit ni supprimer les messages des morts. Faites-moi admin !` : ''
  waitStep(created, seconds, {
    marks,
    tick: (m) => say(chat, `⏳ Départ dans *${m} s* — ${created.players.length}/${MAX_PLAYERS} joueurs (minimum ${MIN_PLAYERS}).\n👥 ${listOf(created.players)}\n➡️ Rejoindre : *${P}loup join*`, jidsOf(created.players)),
  })
    .then(() => (games.get(chat) === created && created.phase === 'lobby' ? beginGame(chat) : undefined))
    .catch(logError)
  return say(chat, intro(warn), mentions)
}

// Refuse l'ouverture si une partie existe déjà (de ce jeu ou d'un autre) ; retourne true si c'est refusé
const refuseIfBusy = async (chat, g) => {
  if (g) {
    await say(chat, g.phase === 'lobby' ? `⏳ Une partie attend des joueurs (${g.players.length}/${MAX_PLAYERS}). Rejoins-la avec *${P}loup join* !` : '⚠️ Une partie est déjà en cours dans ce groupe.')
    return true
  }
  const other = otherActiveGame(chat, 'loup')
  if (other) {
    await say(chat, `⚠️ ${other.emoji} ${other.name} est en cours dans ce groupe : termine-le (ou *${P}stop*) avant de lancer une autre partie.`)
    return true
  }
  if (maintenanceActive()) {
    await say(chat, MAINTENANCE_TEXT)
    return true
  }
  return false
}

const open = {
  name: 'open',
  async run({ chat, me, game: g }) {
    if (await refuseIfBusy(chat, g)) return
    const starter = toPlayer(me)
    return startLobby({
      chat,
      starter,
      players: [starter],
      seconds: LOBBY_SECONDS,
      marks: [90, 60, 30, 10],
      mentions: [me.jid],
      intro: (warn) =>
        `${tell('lobbyIntro')}\n\n🎭 Rôles : ${ROLE_ORDER.map((r) => ROLES[r].emoji).join(' ')} (*${P}loup roles*)\n👥 Joueurs (1/${MAX_PLAYERS}, minimum ${MIN_PLAYERS}) : ${tag(me.jid)}\n` +
        `➡️ Rejoindre : *${P}loup join*\n▶️ Lancer : *${P}loup go* (lanceur), sinon départ automatique dans *${LOBBY_SECONDS} s*\n` +
        `📩 Pense à ouvrir ma conversation (${botLink()}) et à appuyer sur *Démarrer* : tes actions de nuit arrivent en privé.\n📖 Règles : *${P}loup regles*${warn}`,
    })
  },
}

// « /loup revanche » : relance avec les mêmes joueurs (ceux encore dans le groupe), rôles redistribués, d'autres loups
const STILL_THERE = new Set(['creator', 'administrator', 'member', 'restricted'])
const revanche = {
  name: 'revanche',
  aliases: ['rejouer'],
  async run({ chat, me, game: g }) {
    if (await refuseIfBusy(chat, g)) return
    const last = lastRosterOf(chat)
    if (!last || Date.now() - last.at > REVANCHE_MAX_MINUTES * 60_000) return say(chat, `🔁 Pas de partie récente à rejouer (moins de ${REVANCHE_MAX_MINUTES} min). Lance-en une avec *${P}loup* !`)
    if (!last.players.some((p) => hasId(p, me.ids))) return say(chat, `🔁 Seuls les joueurs de la dernière partie peuvent demander la revanche. Lance plutôt une nouvelle partie avec *${P}loup*.`)
    const starter = toPlayer(me)
    const others = []
    for (const p of last.players) {
      if (hasId(p, me.ids) || others.length >= MAX_PLAYERS - 1) continue
      const status = await memberStatus(chat, p.jid) // null : on ne sait pas (pas de droits) → on garde le joueur
      if (status === null || STILL_THERE.has(status)) others.push(toPlayer(p))
    }
    const players = [starter, ...others]
    return startLobby({
      chat,
      starter,
      players,
      seconds: REVANCHE_LOBBY_SECONDS,
      marks: [30, 10],
      avoidWolves: last.wolves,
      mentions: jidsOf(players),
      intro: (warn) =>
        `🔁 *REVANCHE !* ${players.length} joueur${players.length > 1 ? 's' : ''} de la dernière partie ${players.length > 1 ? 'sont déjà inscrits' : 'est déjà inscrit'} :\n👥 ${listOf(players)}\n\n` +
        `🎲 Les rôles sont redistribués : d’autres loups cette fois !\n▶️ Départ dans *${REVANCHE_LOBBY_SECONDS} s*, ou *${P}loup go* (lanceur)\n🚪 Absent ? *${P}loup quitter* • ➕ Un nouveau ? *${P}loup join*${warn}`,
    })
  },
}

const join = {
  name: 'join',
  aliases: ['rejoindre'],
  async run({ chat, game: g, me }) {
    if (!g) return say(chat, `Aucune partie ouverte. Lance-en une avec *${P}loup*.`)
    if (g.phase !== 'lobby') return say(chat, 'La partie a déjà commencé, rendez-vous à la prochaine ! 😉')
    if (findPlayer(g, me.ids)) return say(chat, 'Tu es déjà dans la partie 😉')
    if (g.players.length >= MAX_PLAYERS) return say(chat, `La partie est complète (${MAX_PLAYERS} joueurs max).`)
    g.players.push(toPlayer(me))
    const missing = MIN_PLAYERS - g.players.length
    await say(
      chat,
      `✅ ${tag(me.jid)} rejoint la partie ! (${g.players.length}/${MAX_PLAYERS})\n👥 ${listOf(g.players)}\n` + (missing > 0 ? `⏳ Il manque encore *${missing}* joueur(s) pour démarrer.` : `✅ Assez de joueurs ! Le lanceur peut taper *${P}loup go*.`),
      jidsOf(g.players)
    )
    if (g.players.length >= MAX_PLAYERS) {
      await say(chat, '🚪 Salle complète : on démarre tout de suite !')
      beginGame(chat).catch(logError)
    }
  },
}

const leave = {
  name: 'quitter',
  aliases: ['leave'],
  async run({ chat, game: g, me }) {
    if (!g || g.phase !== 'lobby') return say(chat, 'On ne peut quitter que pendant l’attente des joueurs.')
    const p = findPlayer(g, me.ids)
    if (!p) return say(chat, 'Tu n’es pas dans la partie 😉')
    g.players = g.players.filter((x) => x !== p)
    if (!g.players.length) {
      await abort(g)
      return say(chat, `🚪 ${tag(me.jid)} quitte la partie. Plus personne : salle fermée.`, [me.jid])
    }
    const handover = g.starter === p
    if (handover) g.starter = g.players[0]
    return say(chat, `🚪 ${tag(me.jid)} quitte la partie (${g.players.length}/${MAX_PLAYERS}).${handover ? `\n▶️ ${tag(g.starter.jid)} devient le lanceur.` : ''}`, [me.jid, ...(handover ? [g.starter.jid] : [])])
  },
}

const go = {
  name: 'go',
  aliases: ['start', 'lancer'],
  async run({ chat, game: g, isStarter }) {
    if (!g || g.phase !== 'lobby') return say(chat, 'Aucune partie en attente de lancement.')
    if (!isStarter) return say(chat, 'Seul le lanceur peut démarrer la partie 😉')
    beginGame(chat, true).catch(logError)
  },
}

const stop = {
  name: 'stop',
  aliases: ['fin'],
  async run({ chat, game: g, isStarter, me }) {
    if (!g) return say(chat, 'Aucune partie en cours.')
    if (!isStarter && !isAdmin(me)) return say(chat, 'Seul le lanceur peut annuler la partie 😉')
    const wasLobby = g.phase === 'lobby'
    await abort(g)
    return say(chat, '🛑 Partie annulée.' + (wasLobby ? '' : ' Le groupe est rouvert.'))
  },
}

// ───────── En jeu ─────────
const SELF_WORDS = new Set(['moi', 'me', 'soi', 'moimeme', 'moi-meme'])
const vote = {
  name: 'vote',
  async run({ chat, game: g, me, mentioned, rest }) {
    if (!g || !isVotePhase(g)) return say(chat, 'Le vote n’est possible que pendant la phase de vote.')
    const voter = findPlayer(g, me.ids)
    if (!voter || !voter.alive) return say(chat, 'Seuls les joueurs en vie peuvent voter.')
    const word = norm(rest[0] || '')
    let target = null
    if (SELF_WORDS.has(word)) target = voter
    else if (/^\d{1,2}$/.test(word)) {
      target = g.voteList?.[Number(word) - 1]
      if (!target) return say(chat, `Numéro invalide : choisis entre 1 et ${g.voteList?.length || '?'} (voir la liste).`)
    } else if (mentioned.length === 1) target = mentioned[0]
    if (!target) return say(chat, `Pour voter : *mentionne (@)* le suspect, ou *${P}loup vote 3* (numéro de la liste)${g.phase === 'mayor' ? ` ou *${P}loup vote moi*` : ''}.`)
    return registerVote(g, voter, target, true)
  },
}
const voteSelf = { name: 'moi', run: (ctx) => vote.run({ ...ctx, rest: ['moi'], mentioned: [] }) }

const skip = {
  name: 'passer',
  aliases: ['skip'],
  async run({ chat, game: g, isStarter }) {
    if (!g || g.phase !== 'day') return say(chat, 'Il n’y a pas de débat à passer pour le moment.')
    if (!isStarter) return say(chat, 'Seul le lanceur peut passer le débat 😉')
    finishStep(g)
  },
}

// ───────── Informations ─────────
const playerGame = (me) => [...games.values()].find((x) => x.players.some((p) => p.role) && findPlayer(x, me.ids))

const role = {
  name: 'role',
  aliases: ['carte', 'rôle'],
  groupOnly: false,
  async run({ chat, isGroup, me }) {
    const g = playerGame(me)
    if (!g) return say(chat, 'Je ne te trouve dans aucune partie en cours (ou les rôles ne sont pas encore distribués).')
    if (onCooldown(`role:${num(me.jid)}`, 10)) return say(chat, '⏳ Patiente quelques secondes avant de redemander ton rôle.')
    const p = findPlayer(g, me.ids)
    const ok = await sendRoleCard(g, p)
    await resendWolfLink(g, p).catch(() => {})
    await resendDeadLink(g, p).catch(() => {})
    if (!isGroup) return
    if (ok) return say(chat, `📩 ${tag(me.jid)}, je t’ai renvoyé ton rôle en privé.`, [me.jid])
    return say(chat, `⚠️ ${tag(me.jid)}, je ne peux pas t’écrire. Ouvre ${botLink()} et appuie sur *Démarrer*, puis retape *${P}role*.`, [me.jid])
  },
}

const phaseLabel = (g) => ({ lobby: '🚪 Salle d’attente', roles: '🎴 Distribution des rôles', night: `🌙 Nuit ${g.nightNo}`, day: `☀️ Jour ${g.nightNo} — débat`, vote: `🗳️ Jour ${g.nightNo} — vote`, hunter: '🏹 Tir du chasseur', mayor: '👑 Élection du maire', tie: '⚖️ Égalité : le maire tranche', succession: '👑 Succession du maire' })[g.phase] || g.phase
const state = {
  name: 'etat',
  aliases: ['statut'],
  run({ chat, game: g }) {
    if (!g) return say(chat, `Aucune partie en cours. Lance-en une avec *${P}loup*.`)
    const dead = g.players.filter((p) => !p.alive)
    const left = g.deadline ? Math.max(0, Math.ceil((g.deadline - Date.now()) / 1000)) : null
    return say(
      chat,
      `📊 *État de la partie*\n\n🧭 ${phaseLabel(g)}\n👥 En vie (${living(g).length}/${g.players.length}) : ${listOf(living(g))}\n` + (g.mayor ? `👑 Maire : ${tag(g.mayor.jid)}\n` : '') + (dead.length ? `💀 Morts : ${listOf(dead)}\n` : '') + (left !== null && g.phase !== 'night' ? `⏱️ Temps restant : *${left} s*\n` : ''),
      jidsOf(g.players)
    )
  },
}
const alivePlayers = {
  name: 'vivants',
  aliases: ['liste'],
  run({ chat, game: g }) {
    if (!g) return say(chat, 'Aucune partie en cours.')
    const list = g.phase === 'lobby' ? g.players : living(g)
    return say(chat, `👥 *${g.phase === 'lobby' ? 'Inscrits' : 'Joueurs en vie'}* (${list.length})\n${list.map((p, i) => `${i + 1}. ${tag(p.jid)}${p === g.mayor ? ' 👑' : ''}`).join('\n')}`, jidsOf(list))
  },
}

const named = (e) => (e.name || '').trim() || `Joueur ${String(e.num).slice(-4)}`
const top = {
  name: 'top',
  async run({ chat, rest }) {
    const w = rest.map(norm)
    const camp = w.some((x) => /^loups?$/.test(x)) ? 'loup' : w.some((x) => /^villag/.test(x)) ? 'village' : null
    const week = w.some((x) => /^sem/.test(x))
    const rows = topOf(chat, { since: week ? weekWindow().since : 0, camp })
    const label = `${week ? 'de la semaine' : 'depuis le début'}${camp ? ` — ${camp === 'loup' ? 'loups' : 'villageois'}` : ''}`
    if (!rows.length) return say(chat, `Aucune partie de Loup-Garou terminée ${week ? 'cette semaine' : 'pour l’instant'}. Lancez-en une avec *${P}loup* ! 🐺`)
    const lines = rows.map((e, i) => `${MEDALS[i] || '▫️'} ${named(e)} — ${e.wins} victoire(s) / ${e.played} partie(s)`)
    const foot = `📈 *${P}loup stats* : ton profil • *${P}general* : classement tous jeux\n🔎 *${P}loup top semaine* • *top loup* • *top villageois*`
    const title = camp === 'loup' ? 'MEILLEURS LOUPS' : camp === 'village' ? 'MEILLEURS VILLAGEOIS' : week ? 'CLASSEMENT DE LA SEMAINE' : 'CLASSEMENT GLOBAL'
    return sendImage(chat, () => podiumCard({ entries: rows, title, subtitle: week ? 'De la semaine' : 'Depuis le début' }), { caption: `🏆 *Classement du Loup-Garou* (${label})\n\n${foot}`, fallback: `🏆 *Classement du Loup-Garou* (${label})\n\n${lines.join('\n')}\n\n${foot}` })
  },
}

// Surnom, titres, bête noire et victime (calculés à partir du journal des parties et des votes). Les noms sont écrits sans mention.
const identityLines = (chat, n) => {
  const si = styleInfoOf(chat, n)
  const titles = titleProgress(titleStats(chat, n))
  const rivals = rivalsOf(chat, n)
  const who = (r) => r.name || `Joueur ${String(r.num).slice(-4)}`
  const lines = [
    si.style ? `🏷️ Surnom : ${si.style.emoji} *${si.style.label}* — ${si.reason}` : `🏷️ Surnom : encore ${Math.max(1, si.need - si.games)} partie(s) pour le découvrir (${si.games}/${si.need})`,
    titles.earned.length ? `🎖️ Titres : ${titles.earned.map((t) => t.label).join(', ')}` : '',
    titles.next ? `🎯 Prochain titre : ${titles.next.label} (${titles.next.have}/${titles.next.need} ${titles.next.what})` : '',
    rivals.nemesis ? `😈 Bête noire : ${who(rivals.nemesis)} — ${rivals.nemesis.n} votes contre toi${rivals.nemesis.wrong ? `, dont ${rivals.nemesis.wrong} à tort` : ''}` : '',
    rivals.target ? `🎯 Ta cible favorite : ${who(rivals.target)} — ${rivals.target.n} votes` : '',
    rivals.unmasked ? `🕵️ Loup le plus démasqué : ${who(rivals.unmasked)} — ${rivals.unmasked.n} fois` : '',
  ].filter(Boolean)
  return `\n\n${lines.join('\n')}`
}

const stats = {
  name: 'stats',
  aliases: ['stat', 'profil'],
  async run({ chat, me, mentioned }) {
    const who = mentioned[0] || me.jid
    const n = num(who)
    const s = statsOf(chat, n)
    if (!s) return say(chat, `📈 ${tag(who)} n’a pas encore terminé de partie de Loup-Garou ici. Lancez-en une avec *${P}loup* !`, [who])
    const base = groupStats(chat).get(n) || {}
    const lv = levelOf({ ...base, xpOther: profiles(chat).get(n)?.xp || 0 })
    const rate = Math.round((s.wins / s.played) * 100)
    const roles = Object.entries(s.roles).sort((a, b) => b[1] - a[1]).map(([r, k]) => `${ROLES[r]?.emoji || '❔'} ×${k}`).join('  ')
    const si = styleInfoOf(chat, n)
    const ranking = topOf(chat, { limit: 1000 })
    const idx = ranking.findIndex((e) => e.num === n)
    const entry = { ...s, name: (who === me.jid ? me.name : '') || nameOf(chat, n), jid: who }
    const identity = { style: si.style ? { emoji: si.style.emoji, label: si.style.label, reason: si.reason } : null, pending: si.style ? null : { games: si.games, need: si.need }, titles: titleProgress(titleStats(chat, n)) }
    const level = { ...lv, into: lv.xp - lv.floor, need: lv.next - lv.floor }
    const sent = await sendImage(chat, () => statsCard({ entry, rank: idx >= 0 ? { rank: idx + 1, total: ranking.length } : null, recent: recentRolesOf(chat, n), level, prestige: base.prestige || 0, identity }), {
      caption: `📈 *Loup-Garou — ${tag(who)}*`,
      fallback: '',
      mentions: [who],
    })
    if (sent) return sent
    return say(
      chat,
      `📈 *Loup-Garou — ${tag(who)}*\n\n⭐ Niveau *${lv.level}* ${lv.name} ${stars(base.prestige)} — ${lv.xp} XP (tous jeux confondus, ${s.xp} XP au Loup-Garou)\n` +
        `🎮 Parties : *${s.played}* • 🏆 Victoires : *${s.wins}* (${rate} %)\n🐺 Victoires en loup : ${s.winsWolf} • 🏡 en village : ${s.winsVillage}\n` +
        `🔥 Série : ${s.streak} (record ${s.bestStreak})\n🫀 Survivant : ${s.survived} fois • 👑 Maire : ${s.mayor} fois\n🎭 Rôles joués : ${roles}` + identityLines(chat, n),
      [who]
    )
  },
}

// ───────── Paris des spectateurs ─────────
// « /loup parier @joueur » : un spectateur désigne un loup ; un seul pari, modifiable jusqu'à la fin du premier vote
const parier = {
  name: 'parier',
  aliases: ['pari', 'bet'],
  async run({ chat, game: g, me, mentioned }) {
    if (!g || g.phase === 'lobby') return say(chat, '🔮 Aucune partie en cours : les paris s’ouvrent quand les rôles sont distribués.')
    if (findPlayer(g, me.ids)) return say(chat, `🔮 ${tag(me.jid)}, tu joues : les paris sont réservés aux spectateurs !`, [me.jid])
    if (!g.bets) return say(chat, '🔮 Les paris ne sont pas encore ouverts : patience, les rôles sont en cours de distribution.')
    if (!g.betsOpen) return say(chat, '🔮 Les paris sont clos : ils ferment à la fin du premier vote du village.')
    const t = mentioned[0]
    const target = t && findPlayer(g, new Set([num(t)]))
    if (!target) return say(chat, `🔮 Mentionne un joueur de la partie : *${P}loup parier @joueur*`)
    if (!target.alive) return say(chat, '🔮 Ce joueur est déjà éliminé : choisis un joueur encore en vie.')
    const key = num(me.jid)
    const changed = g.bets.some((b) => b.num === key)
    g.bets = g.bets.filter((b) => b.num !== key)
    g.bets.push({ num: key, jid: me.jid, name: me.name || '', target: target.num })
    const ok = me.dm && (await say(me.dm, `🔮 Pari ${changed ? 'modifié' : 'enregistré'} : tu penses que *${plainName(target)}* est un loup. Tu peux changer d’avis jusqu’à la fin du premier vote.`))
    if (!ok) await say(chat, `🔮 Pari de ${tag(me.jid)} ${changed ? 'modifié' : 'enregistré'} (je n’ai pas pu te l’écrire en privé).`, [me.jid])
  },
}

// « /loup voyants » : bons paris, depuis le début (« voyants semaine » : la semaine en cours)
const voyants = {
  name: 'voyants',
  aliases: ['voyant'],
  async run({ chat, rest }) {
    const week = rest.map(norm).some((w) => /^sem/.test(w))
    const rows = voyantsTop(chat, week ? weekWindow().since : 0)
    if (!rows.length) return say(chat, `🔮 Aucun pari ${week ? 'cette semaine' : 'pour l’instant'}. Spectateurs, pendant une partie : *${P}loup parier @joueur* pour désigner un loup !`)
    const lines = rows.map((e, i) => `${MEDALS[i] || '▫️'} ${named(e)} — ${e.wins} bon${e.wins > 1 ? 's' : ''} pari${e.wins > 1 ? 's' : ''} / ${e.played} (${Math.round((100 * e.wins) / e.played)} %)`)
    return sendImage(chat, () => podiumCard({ entries: rows, title: week ? 'VOYANTS DE LA SEMAINE' : 'MEILLEURS VOYANTS', subtitle: 'Les spectateurs qui flairent les loups', unit: { one: 'bon pari', many: 'bons paris', played: 'paris' } }), {
      caption: `🔮 *Classement des voyants* (${week ? 'de la semaine' : 'depuis le début'})`,
      fallback: `🔮 *Classement des voyants* (${week ? 'de la semaine' : 'depuis le début'}) — bons paris\n\n${lines.join('\n')}`,
    })
  },
}

const roles = {
  name: 'roles',
  async run({ chat }) {
    await sendImage(chat, rolesCard, { caption: '🎭 *Les rôles du Loup-Garou*', fallback: ROLES_TEXT() })
    await sendImage(chat, () => compositionCard(), { caption: '📊 *Composition selon le nombre de joueurs*', fallback: '' })
  },
}
const rules = { name: 'regles', aliases: ['regle', 'rules'], run: ({ chat }) => sendImage(chat, rulesCard, { caption: '📖 *Règles du Loup-Garou*', fallback: RULES() }) }
const help = { name: 'aide', aliases: ['help'], groupOnly: false, run: ({ chat }) => say(chat, HELP()) }

// ───────── Groupes annexes : « /loup meute <id du groupe de jeu> » tapé DANS le groupe annexe ─────────
const linkCommand = (kind, label, emoji) => ({
  name: kind === 'pack' ? 'meute' : 'morts',
  async run({ chat, me, rest, game: g }) {
    const arg = (rest[0] || '').replace(/^\+/, '')
    // Dans le groupe de jeu : état de la liaison
    if (!arg || arg === 'etat') {
      const linked = linkedGroup(chat, kind)
      return say(chat, linked ? `${emoji} Le groupe « ${label} » est relié (${num(linked)}). *${P}loup ${kind === 'pack' ? 'meute' : 'morts'} delier* pour le retirer.` : `${emoji} Aucun groupe « ${label} » relié.\n1️⃣ Crée un groupe, ajoute-moi comme *administrateur* (inviter + bannir)\n2️⃣ Dans ce groupe, tape : *${P}loup ${kind === 'pack' ? 'meute' : 'morts'} ${num(chat)}*`)
    }
    if (arg === 'delier') {
      const main = sideGroupOf(chat)?.main || chat // tapé dans le groupe annexe ou dans le groupe de jeu
      if (!(await isChatAdmin(main, me.jid)) && !isAdmin(me)) return say(chat, 'Seul un administrateur du groupe de jeu peut délier.')
      clearLink(main, kind)
      return say(chat, `${emoji} Groupe « ${label} » délié.`)
    }
    if (!/^-?\d+$/.test(arg)) return say(chat, `Utilisation : *${P}loup ${kind === 'pack' ? 'meute' : 'morts'} <id du groupe de jeu>* (l'id s'obtient avec *${P}id* dans ce groupe).`)
    const main = `${arg}@g.tg`
    if (main === chat) return say(chat, 'Ce doit être un autre groupe que celui où tu tapes la commande.')
    if (!(await isChatAdmin(main, me.jid)) && !isAdmin(me)) return say(chat, 'Seul un administrateur du groupe de jeu peut relier ce groupe.')
    if (games.get(main)) return say(chat, 'Une partie est en cours dans ce groupe de jeu : réessaie après.')
    if (linkedGroup(main, kind === 'pack' ? 'dead' : 'pack') === chat) return say(chat, 'Ce groupe sert déjà d’autre groupe annexe.')
    const rights = await botRights(chat)
    if (!rights?.admin || !rights.canInvite || !rights.canRestrict) return say(chat, `⚠️ Je dois être *administrateur* de ce groupe avec les droits « Inviter » et « Bannir/restreindre ». Corrige-le puis retape la commande.`)
    setLink(main, kind, chat)
    return say(chat, `${emoji} Groupe « ${label} » relié au groupe de jeu ${arg}. À la prochaine partie, ${kind === 'pack' ? 'les loups recevront en privé un lien d’invitation' : 'les morts recevront en privé un lien d’invitation'}.`)
  },
})
const pack = linkCommand('pack', 'Meute', '🐺')
const dead = linkCommand('dead', 'Morts', '👻')

const COMMANDS = [open, revanche, parier, voyants, join, leave, go, stop, vote, voteSelf, skip, role, state, alivePlayers, top, stats, roles, rules, help, pack, dead]
export const openCommand = open
export const bySubcommand = new Map(COMMANDS.flatMap((c) => [c.name, ...(c.aliases || [])].map((w) => [w, c])))
export const SHORTCUTS = ['join', 'go', 'stop', 'vote', 'moi', 'passer', 'role', 'etat', 'vivants', 'top', 'stats', 'quitter', 'revanche', 'parier', 'voyants']
export const byShortcut = new Map(SHORTCUTS.map((w) => [w, bySubcommand.get(w)]))
export const MENU = { loup: 'Ouvrir une partie de Loup-Garou', passer: 'Passer le débat (lanceur)', vivants: 'Joueurs en vie' }
