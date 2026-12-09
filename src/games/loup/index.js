// Le jeu « Loup-Garou » : se déclare auprès du registre des jeux.
import { registerGame } from '../../hub/registry.js'
import { config } from '../../config.js'
import { escRe } from '../../core/utils.js'
import { games } from './state.js'
import { MIN_PLAYERS, MAX_PLAYERS, SELF_DESTRUCT } from './config.js'
import { openCommand, bySubcommand, byShortcut, MENU } from './commands.js'
import { onText, onPrivateText, onButton } from './handlers.js'
import { sideGroupOf } from './links.js'
import { profiles } from './stats.js'
import { findPlayer } from './players.js'
import { resumeGames } from './resume.js'
import { roleCardText } from './flow.js'
import { sendPrivate } from './io.js'

// Dans la Meute et les Morts, seules les commandes de liaison sont lues
const LINK_CMD = new RegExp(`^${escRe(config.prefix)}(?:loup|loups)(?:@\\w+)?\\s+(?:meute|morts)\\b`, 'i')

export default registerGame({
  id: 'loup',
  name: 'Loup-Garou',
  emoji: '🐺',
  tagline: 'les loups dévorent la nuit, le village vote le jour',
  words: ['loup', 'loups', 'lg'],
  available: true,
  players: { min: MIN_PLAYERS, max: MAX_PLAYERS },
  getGame: (chat) => games.get(chat),
  subcommands: bySubcommand,
  shortcuts: byShortcut,
  open: openCommand,
  isOpenWord: (w) => !w,
  onStart: async (chat, me) => {
    const g = [...games.values()].find((x) => x.players.some((p) => p.role) && findPlayer(x, me.ids))
    if (!g) return false
    const p = findPlayer(g, me.ids)
    await sendPrivate(p, roleCardText(g, p), { destruct: SELF_DESTRUCT })
    return true
  },
  playsIn: (me) => [...games.values()].some((g) => g.players.some((p) => p.role) && findPlayer(g, me.ids)),
  prefix: 'l:',
  onButton,
  onText,
  onPrivateText,
  ignoresChat: (chat, text) => !!sideGroupOf(chat) && !LINK_CMD.test(String(text).trim()),
  profiles,
  resume: resumeGames,
  menu: MENU,
})
