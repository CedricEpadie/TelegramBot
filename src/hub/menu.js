// Menu des commandes proposé par Telegram quand on tape « / ».
import { gameMenu, listGames } from './registry.js'

export const commandMenu = () => {
  const entries = {
    jeux: 'Les jeux du bot',
    ...Object.fromEntries(listGames().filter((d) => d.available).map((d) => [d.words[0], `Ouvrir une partie : ${d.name}`])),
    ...gameMenu(),
    general: 'Classement général (tous les jeux)',
    id: 'Mon identifiant Telegram',
  }
  // les entrées propres à un jeu ne sont proposées que si elles correspondent à un raccourci ou à un mot d'ouverture
  const ok = new Set(['jeux', 'id', 'general', ...listGames().filter((d) => d.available).flatMap((d) => [...d.words, ...(d.shortcuts?.keys() || [])])])
  return Object.entries(entries).filter(([name]) => ok.has(name)).map(([command, description]) => ({ command, description }))
}
