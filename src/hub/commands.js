// Commandes du bot lui-même (pas d'un jeu) : /jeux, /id, /start.
import { config } from '../config.js'
import { say } from '../telegram/messenger.js'
import { num } from '../core/utils.js'
import { listGames, activeGameOf, otherProfiles } from './registry.js'
import { markReached } from './reach.js'
import { launcherButtons } from './launcher.js'
import prestigeCommand from '../commands/prestige.js'
import { groupStats } from '../storage/scores.js'
import { levelOf, totalXp, stars } from '../game/levels.js'

const P = config.prefix

export const jeuxText = (chat) => {
  const active = chat && activeGameOf(chat)
  const lines = listGames().map((d) =>
    d.available
      ? `${d.emoji} *${d.name}* — ${d.tagline}\n   ▶️ *${P}${d.words[0]}* ouvre une partie (${d.players.min} à ${d.players.max} joueurs) • *${P}${d.words[0]} aide* : les commandes`
      : `${d.emoji} *${d.name}* — ${d.tagline}\n   🔜 Bientôt disponible`
  )
  return (
    `🎲 *Les jeux du bot*\n\n${lines.join('\n\n')}\n\n` +
    (active ? `📍 Ici : *${active.name}* est en cours.\n` : `📍 Aucune partie en cours dans ce groupe : appuie sur un bouton ci-dessous pour en ouvrir une.\n`) +
    `ℹ️ Une seule partie à la fois par groupe. Les raccourcis (*${P}join*, *${P}go*, *${P}stop*, *${P}top*…) visent la partie en cours, ou le dernier jeu joué.`
  )
}

// Classement général : l'XP gagnée dans tous les jeux (un seul niveau par joueur)
export const generalRanking = (chat, limit = 10) => {
  const rows = new Map()
  for (const [n, s] of groupStats(chat)) rows.set(n, { num: n, name: s.name, xp: totalXp(s), level: levelOf(s).level, prestige: s.prestige || 0 })
  for (const [n, pr] of otherProfiles(chat)) if (!rows.has(n)) rows.set(n, { num: n, name: pr.name, xp: pr.xp, level: levelOf({ xpOther: pr.xp }).level, prestige: 0 })
  return [...rows.values()].sort((a, b) => b.xp - a.xp || a.num.localeCompare(b.num)).slice(0, limit)
}

export const HUB_COMMANDS = {
  jeux: { aliases: ['games'], groupOnly: false, run: ({ chat, isGroup }) => say(chat, jeuxText(chat), [], { buttons: isGroup ? launcherButtons(chat) : undefined }) },
  general: {
    aliases: ['général'],
    groupOnly: true,
    run: ({ chat, isGroup }) => {
      if (!isGroup) return say(chat, `🏆 Le classement général se consulte dans un groupe : *${P}general*.`)
      const rows = generalRanking(chat)
      if (!rows.length) return say(chat, `Aucune partie terminée ici pour l’instant. Tape *${P}jeux* pour choisir un jeu !`)
      const medals = ['🥇', '🥈', '🥉']
      return say(chat, `🏆 *Classement général* (tous les jeux)\n\n${rows.map((r, i) => `${medals[i] || '▫️'} ${(r.name || '').trim() || `Joueur ${r.num.slice(-4)}`} ${stars(r.prestige)} — niveau ${r.level}, ${r.xp} XP`).join('\n')}\n\n📈 Chaque partie de n’importe quel jeu rapporte de l’XP : un seul niveau pour tous les jeux.`)
    },
  },
  // Prestige commun à tous les jeux : l'XP de chaque jeu compte pour le même niveau
  prestige: {
    aliases: ['prestiges'],
    groupOnly: false,
    run: (ctx) => (ctx.isGroup ? prestigeCommand.run(ctx) : say(ctx.chat, `⭐ Le prestige se demande dans un groupe : tape *${P}prestige* là où tu joues.`)),
  },
  id: {
    groupOnly: false,
    run: ({ chat, isGroup, me }) =>
      say(chat, `🪪 Ton identifiant : *${num(me.jid)}*${isGroup ? `\n💬 Identifiant de ce groupe : *${num(chat)}*` : ''}\n(à recopier dans ADMIN_IDS ou ALLOWED_GROUPS du fichier .env)`),
  },
  // Appui sur « Démarrer » : autorise le bot à écrire en privé ; chaque jeu peut renvoyer ce que la personne attend (rôle…)
  start: {
    groupOnly: false,
    async run(ctx) {
      if (ctx.isGroup) return
      await markReached(ctx.me).catch(() => {})
      let answered = false
      for (const d of listGames()) if (d.available && (await d.onStart?.(ctx.chat, ctx.me))) answered = true
      if (answered) return
      return say(ctx.chat, `🎲 Bienvenue ! Je t’enverrai ton rôle ici quand tu joueras. Ajoute-moi à ton groupe d’amis, puis tape *${P}jeux* pour voir les jeux et ouvrir une partie.`)
    },
  },
}
export const hubCommand = (word) => Object.entries(HUB_COMMANDS).find(([n, c]) => n === word || c.aliases?.includes(word))?.[1]
