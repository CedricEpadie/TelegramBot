// Registre des jeux du bot. Un jeu = un fichier `src/games/<id>/index.js` qui se déclare ici (voir docs/ARCHITECTURE.md).
//
// Définition d'un jeu :
//   id             identifiant court et stable (« imposteur ») : sert de clé dans la base
//   name, emoji    affichage (« L’Imposteur », 🕵️)
//   tagline        une phrase pour le menu /jeux
//   words[]        mots qui ouvrent le jeu : « /imposteur … » (le premier est le nom principal)
//   available      false → annoncé « bientôt » dans le menu, sans commandes
//   players        { min, max }
//   getGame(chat)  la partie en cours de ce groupe (ou undefined) : UNE seule partie, tous jeux confondus, par groupe
//   subcommands    Map « sous-commande → commande » (« /imposteur go »)
//   shortcuts      Map « raccourci → commande » (« /go » : n'agit que sur le jeu en cours dans le groupe)
//   open           commande lancée par « /imposteur » seul (ou suivi d'un nom de mode)
//   isOpenWord(w)  vrai si « /imposteur <w> » ouvre aussi une partie (ex. un nom de mode)
//   onStart(chat, me)  facultatif : « /start » en privé ; retourne vrai si le jeu a répondu (ex. renvoi du rôle)
//   menu           { commande: description } ajoutées au menu des commandes de Telegram
import { getSetting, setSetting } from '../storage/settings.js'

const games = new Map()

export const registerGame = (def) => {
  games.set(def.id, def)
  return def
}
export const unregisterGame = (id) => games.delete(id)
export const listGames = () => [...games.values()]
export const getGameDef = (id) => games.get(id)
export const gameByWord = (word) => listGames().find((d) => d.words.includes(word))

// Jeu qui occupe ce groupe en ce moment
export const activeGameOf = (chat) => listGames().find((d) => d.available && d.getGame(chat))
// Autre jeu que `id` en cours dans ce groupe (pour refuser l'ouverture d'une seconde partie)
export const otherActiveGame = (chat, id) => listGames().find((d) => d.id !== id && d.available && d.getGame(chat))

// Dernier jeu ouvert dans le groupe : c'est lui que visent /top, /stats… quand aucune partie n'est en cours
export const markLastGame = (chat, id) => setSetting(chat, 'last_game', id)
export const lastGameOf = (chat) => {
  const d = getGameDef(getSetting(chat, 'last_game'))
  return d?.available ? d : null
}

// Jeu visé par un raccourci (« /go », « /top »…) : la partie en cours, sinon le dernier jeu joué, sinon le premier jeu disponible
export const gameForShortcut = (chat, word) => {
  const has = (d) => d?.available && d.shortcuts?.has(word)
  const active = activeGameOf(chat)
  if (has(active)) return active
  const last = lastGameOf(chat)
  if (has(last)) return last
  return listGames().find(has) || null
}

export const gameMenu = () => Object.assign({}, ...listGames().filter((d) => d.available).map((d) => d.menu || {}))
