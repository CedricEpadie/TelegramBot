// Analyse un message commençant par le préfixe et l’aiguille : commande du bot (/jeux, /id, /start), ouverture ou sous-commande d’un jeu
// (« /imposteur go »), ou raccourci (« /go » : vise la partie en cours du groupe, sinon le dernier jeu joué).
import { config } from '../config.js'
import { say } from '../telegram/messenger.js'
import { checkCooldown } from '../core/cooldown.js'
import { isAdmin } from '../core/admin.js'
import { num, tag } from '../core/utils.js'
import { hasId } from '../game/players.js'
import { gameByWord, gameForShortcut, gameOfPlayer } from '../hub/registry.js'
import { hubCommand } from '../hub/commands.js'
import { checkLobbyReach } from '../hub/reach.js'
import '../games/index.js' // enregistre les jeux

const P = config.prefix

export const handleCommand = async (chat, isGroup, me, text, mentioned = []) => {
  const r = await route(chat, isGroup, me, text, mentioned)
  if (isGroup) await checkLobbyReach(chat).catch((e) => console.warn('[bot] vérification des joueurs joignables :', e.message))
  return r
}

const route = async (chat, isGroup, me, text, mentioned) => {
  const body = text.slice(P.length).trim()
  const [cmdRaw, ...args] = body.split(/\s+/)
  const cmd = (cmdRaw || '').toLowerCase()

  const base = { chat, isGroup, me, mentioned }

  // Commandes du bot lui-même
  const hub = hubCommand(cmd)
  if (hub) return hub.run({ ...base, rest: args.map((a) => a.toLowerCase()), raw: body.replace(/^\S+\s*/, '') })

  let def
  let word
  let rest
  let raw // arguments tels que tapés (casse conservée)
  let command
  const opener = gameByWord(cmd)
  if (opener) {
    def = opener
    if (!def.available) return say(chat, `${def.emoji} *${def.name}* arrive bientôt ! Tape *${P}jeux* pour voir les jeux disponibles.`)
    word = (args[0] || '').toLowerCase()
    rest = args.slice(1).map((a) => a.toLowerCase())
    raw = body.replace(/^\S+\s*\S*\s*/, '')
    command = def.subcommands.get(word)
  } else if ((def = (!isGroup && gameOfPlayer(me, cmd)) || gameForShortcut(chat, cmd))) {
    word = cmd
    rest = args.map((a) => a.toLowerCase())
    raw = body.replace(/^\S+\s*/, '')
    command = def.shortcuts.get(cmd)
  } else {
    return // commande inconnue : ignorée
  }

  const game = def.getGame(chat)
  const ctx = { ...base, word, rest, raw, game, isStarter: !!game && hasId(game.starter, me.ids), gameDef: def }

  // Anti-spam : un délai par joueur et par commande pour celles qui fabriquent une image (admins dispensés)
  const cooldown = command && config.cooldowns[command.name]
  if (cooldown && !isAdmin(me)) {
    const c = checkCooldown(`${chat}|${num(me.jid)}|${command.name}`, cooldown)
    if (!c.ok) return c.warn ? say(chat, `⏳ ${tag(me.jid)}, doucement : *${P}${command.name}* sera de nouveau disponible dans ${c.wait} s.`, [me.jid]) : undefined
  }

  if (command && command.groupOnly === false) return command.run(ctx) // utilisable aussi en privé

  if (!isGroup) {
    return say(chat, `🎲 Les jeux se jouent dans un groupe : ajoute-moi à ton groupe d’amis, puis tape *${P}jeux* pour choisir. *${P}aide* liste les commandes.`)
  }

  if (command) return command.run(ctx)

  // Pas de sous-commande, ou un nom de mode : ouverture d’une partie
  if (def.isOpenWord(word)) return def.open.run(ctx)

  return say(chat, `Commande inconnue. Tape *${P}aide* pour la liste des commandes et *${P}regles* pour les règles.`)
}
