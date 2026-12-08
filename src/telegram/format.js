// Le texte du jeu est écrit avec la mise en forme « WhatsApp » historique (*gras*, _italique_) et des @identifiants pour les mentions.
// Telegram attend du HTML : on échappe tout, on convertit la mise en forme, et on remplace chaque @identifiant par le nom de la
// personne — un vrai lien de mention (qui prévient la personne) seulement si elle figure dans `mentions`.
import { nameOf } from './names.js'
import { num } from '../core/utils.js'

export const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const MAX_TEXT_LEN = 4096
export const MAX_CAPTION_LEN = 1024

export const toHtml = (text, mentions = []) => {
  const notify = new Set(mentions.map((m) => num(m)))
  const people = []
  // chaque @identifiant devient un repère « ‹n› » (caractères spéciaux du plan privé Unicode, absents du texte du jeu)
  let s = String(text ?? '').replace(/@(-?\d{3,})/g, (_, id) => `\uE000${people.push(id) - 1}\uE001`)
  s = escapeHtml(s)
  s = s.replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
  s = s.replace(/(^|[^\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu, '$1<i>$2</i>')
  s = s.replace(/\uE000(\d+)\uE001/g, (_, k) => {
    const id = people[Number(k)]
    const name = escapeHtml(nameOf(id) || 'Joueur')
    return notify.has(id) ? `<a href="tg://user?id=${id}">${name}</a>` : `<b>${name}</b>`
  })
  return s
}

// Texte brut sans mise en forme (secours si Telegram refuse le HTML)
export const toPlain = (text) =>
  String(text ?? '')
    .replace(/@(-?\d{3,})/g, (_, id) => nameOf(id) || 'Joueur')
    .replace(/\*([^*\n]+)\*/g, '$1')

// Coupe un texte long en morceaux de `max` caractères au plus, de préférence entre deux paragraphes ou deux lignes
export const chunkText = (text, max = MAX_TEXT_LEN - 200) => {
  const out = []
  let rest = String(text ?? '')
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n\n', max)
    if (cut < max / 2) cut = rest.lastIndexOf('\n', max)
    if (cut < max / 2) cut = max
    out.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest) out.push(rest)
  return out
}
