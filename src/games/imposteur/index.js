// Le jeu « L’Imposteur » : se déclare auprès du registre des jeux.
import { config } from '../../config.js'
import { registerGame } from '../../hub/registry.js'
import { getGame } from '../../game/store.js'
import { resolveMode } from '../../game/modes/index.js'
import { openCommand, bySubcommand, byShortcut, MENU } from '../../commands/index.js'
import { privateRole } from '../../commands/start.js'
import { handleGameText } from '../../game/phases/index.js'
import { onButton } from '../../game/buttons.js'
import { gamesOf } from '../../game/dm.js'

export default registerGame({
  id: 'imposteur',
  name: 'L’Imposteur',
  emoji: '🕵️',
  tagline: 'un mot secret, des indices, un vote : démasque l’imposteur',
  words: ['imposteur'],
  available: true,
  players: { min: config.game.minPlayers, max: config.game.maxPlayers },
  getGame,
  roster: (chat) => getGame(chat)?.players || [],
  subcommands: bySubcommand,
  shortcuts: byShortcut,
  open: openCommand,
  isOpenWord: (w) => !w || !!resolveMode(w),
  onStart: (chat, me) => privateRole(chat, me),
  playsIn: (me) => gamesOf(me.ids).length > 0,
  prefix: 'r:',
  onButton: (chat, me, data) => onButton(chat, me, data),
  onText: (chat, me, text, mentioned) => (text ? handleGameText(chat, me, text, mentioned, getGame(chat)) : undefined),
  menu: MENU,
})
