// Le Loup-Garou : annoncé dans le menu, pas encore jouable (étape 2 du chantier).
import { registerGame } from '../../hub/registry.js'

export default registerGame({
  id: 'loup',
  name: 'Loup-Garou',
  emoji: '🐺',
  tagline: 'les loups dévorent la nuit, le village vote le jour',
  words: ['loup'],
  available: false,
  players: { min: 6, max: 20 },
  getGame: () => undefined,
  subcommands: new Map(),
  shortcuts: new Map(),
})
