// Le jeu « L’Imposteur » : se déclare auprès du registre des jeux.
import { config } from '../../config.js'
import { registerGame } from '../../hub/registry.js'
import { getGame } from '../../game/store.js'
import { resolveMode } from '../../game/modes/index.js'
import { openCommand, bySubcommand, byShortcut, MENU } from '../../commands/index.js'
import { privateRole } from '../../commands/start.js'

export default registerGame({
  id: 'imposteur',
  name: 'L’Imposteur',
  emoji: '🕵️',
  tagline: 'un mot secret, des indices, un vote : démasque l’imposteur',
  words: ['imposteur'],
  available: true,
  players: { min: config.game.minPlayers, max: config.game.maxPlayers },
  getGame,
  subcommands: bySubcommand,
  shortcuts: byShortcut,
  open: openCommand,
  isOpenWord: (w) => !w || !!resolveMode(w),
  onStart: (chat, me) => privateRole(chat, me),
  menu: MENU,
})
