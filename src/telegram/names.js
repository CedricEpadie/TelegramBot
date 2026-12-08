// Noms affichables : Telegram n'envoie le nom d'une personne qu'avec ses messages. On retient le dernier nom vu pour chaque
// identifiant, afin d'écrire « Awa » (et non un numéro) dans les messages, et on retrouve un @pseudo tapé dans une commande.
import { cleanName } from '../game/players.js'

const names = new Map() // identifiant → nom
const byUsername = new Map() // pseudo (minuscules) → identifiant
const MAX = 20_000

export const displayName = (u) => cleanName([u?.first_name, u?.last_name].filter(Boolean).join(' ')) || (u?.username ? `@${u.username}` : '')

export const learn = (u) => {
  if (!u || u.is_bot || u.id == null) return ''
  const id = String(u.id)
  const name = displayName(u)
  if (name) names.set(id, name)
  if (u.username) byUsername.set(String(u.username).toLowerCase(), id)
  if (names.size > MAX) names.delete(names.keys().next().value)
  if (byUsername.size > MAX) byUsername.delete(byUsername.keys().next().value)
  return name
}
export const nameOf = (id) => names.get(String(id)) || ''
export const idOfUsername = (username) => byUsername.get(String(username || '').replace(/^@/, '').toLowerCase())
export const _resetNames = () => {
  names.clear()
  byUsername.clear()
}
