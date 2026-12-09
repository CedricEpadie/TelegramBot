// Petits utilitaires purs, sans dépendance au jeu ni à Telegram.
import { randInt, rand as randFloat } from './random.js'

// « 123456789@u.tg » → « 123456789 » (identifiant Telegram ; négatif pour un groupe)
export const num = (jid) => String(jid || '').split('@')[0]

export const tag = (jid) => '@' + num(jid)
export const pick = (arr) => arr[randInt(arr.length)]
// Durée aléatoire (en ms) entre min et max secondes
export const jitterMs = (minS, maxS) => Math.round((minS + randFloat() * Math.max(0, maxS - minS)) * 1000)
export const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export const shuffle = (arr) => {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Normalise un texte pour comparer des mots (minuscules, sans accents ni ponctuation)
export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// Radical d'un mot pour comparer singulier et pluriel : « murs » = « mur », « chevaux » = « cheval », « eaux » = « eau »
const stemWord = (w) => {
  if (w.length > 4 && w.endsWith('aux') && !w.endsWith('eaux')) return w.slice(0, -3) + 'al'
  return w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w
}
export const stem = (s) => norm(s).split(' ').map(stemWord).join(' ')
// Deux mots ou expressions sont-ils les mêmes, au singulier/pluriel, aux accents et à la casse près ?
export const sameWord = (a, b) => stem(a) === stem(b)

// Échappement XML (pour le SVG des cartes)
export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const progressBar = (done, total) => '▰'.repeat(done) + '▱'.repeat(total - done)

// « 🍽️ Plats et aliments » → « Catégorie : Plats et aliments »
export const plainCategory = (cat) => 'Catégorie : ' + String(cat).replace(/[^\p{L}\p{N}\s'’-]/gu, '').trim()
