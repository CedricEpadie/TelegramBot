// 🪪 Carte de rôle en image (envoyée en privé), construite sur la charte de L'Imposteur
import { cardSvg } from '../../render/card.js'
import { ROLES } from './roles.js'
import { plainName } from './players.js'

export const roleCardSvg = (g, p) => {
  const R = ROLES[p.role]
  const lines = [R.lines.join(' ').replace(/\s+/g, ' ')]
  if (p.role === 'loup') {
    const mates = g.players.filter((x) => x.role === 'loup' && x !== p).map(plainName)
    lines.push(mates.length ? `Tes complices : ${mates.join(', ')}` : 'Tu es le seul loup : sois discret !')
  }
  return cardSvg({ title: 'TON RÔLE', color: R.color, category: R.camp, big: R.label, lines })
}
