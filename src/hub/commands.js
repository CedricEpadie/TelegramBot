// Commandes du bot lui-même (pas d'un jeu) : /jeux, /id, /start.
import { config } from '../config.js'
import { say } from '../telegram/messenger.js'
import { num } from '../core/utils.js'
import { listGames, activeGameOf } from './registry.js'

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
    (active ? `📍 Ici : *${active.name}* est en cours.\n` : `📍 Aucune partie en cours dans ce groupe : choisis un jeu ci-dessus.\n`) +
    `ℹ️ Une seule partie à la fois par groupe. Les raccourcis (*${P}join*, *${P}go*, *${P}stop*, *${P}top*…) visent la partie en cours, ou le dernier jeu joué.`
  )
}

export const HUB_COMMANDS = {
  jeux: { aliases: ['games'], groupOnly: false, run: ({ chat }) => say(chat, jeuxText(chat)) },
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
      for (const d of listGames()) if (d.available && (await d.onStart?.(ctx.chat, ctx.me))) return
      return say(ctx.chat, `🎲 Bienvenue ! Je t’enverrai ton rôle ici quand tu joueras. Ajoute-moi à ton groupe d’amis, puis tape *${P}jeux* pour voir les jeux et ouvrir une partie.`)
    },
  },
}
export const hubCommand = (word) => Object.entries(HUB_COMMANDS).find(([n, c]) => n === word || c.aliases?.includes(word))?.[1]
