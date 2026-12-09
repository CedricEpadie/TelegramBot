// 📩 Choix en privé : un message avec un bouton par joueur (ordre mélangé pour chaque joueur) ; un appui = un choix.
import { shuffle } from '../../core/utils.js'
import { sidOf } from '../../game/sid.js'
import { ROLES } from './roles.js'
import { plainName } from './players.js'
import { sendPrivate, editMsg, deleteMsg } from './io.js'

export const pickButtons = (g, list, extraRows = []) => {
  const sid = sidOf(g)
  const rows = []
  list.forEach((p, i) => {
    if (i % 2 === 0) rows.push([])
    rows[rows.length - 1].push({ text: plainName(p).slice(0, 30), data: `l:${sid}:p:${i}` })
  })
  return [...rows, ...extraRows]
}

// Envoie la carte de choix et enregistre le choix attendu. `onPick(joueur)` est appelé à l'appui.
export const askPick = async (g, player, { role, title, subtitle, items, notes = [], kind = 'pick', onPick, keep = false, extra = {} }) => {
  const list = shuffle(items)
  const R = ROLES[role]
  const text = `${R.emoji} *${title}*\n${subtitle}\n\n${notes.join('\n')}${notes.length ? '\n\n' : ''}👇 Appuie sur un nom.`
  const pr = { kind, list, onPick, keep, text, title, g, ...extra }
  g.prompts.set(player, pr)
  const sent = await sendPrivate(player, text, { buttons: pickButtons(g, list) })
  if (!sent) console.warn('[loup] carte de choix non envoyée (le joueur n’a pas écrit au bot)')
  pr.msg = sent
  pr.sent = !!sent
  return list
}

// Fin d'une étape : les cartes de choix disparaissent (on ne laisse pas traîner des boutons périmés)
export const endPrompts = async (g) => {
  const prompts = [...g.prompts.entries()]
  g.prompts.clear()
  await Promise.all(prompts.map(([p, pr]) => (pr.msg ? deleteMsg(p.dm || p.jid, pr.msg).catch(() => {}) : null)))
}

// Met à jour la carte après un choix (boutons retirés, ou conservés si on peut changer d'avis)
export const confirmPick = async (player, pr, label) => {
  if (!pr.msg) return
  await editMsg(player.dm || player.jid, pr.msg, `${pr.text.replace(/\n\n👇.*$/s, '')}\n\n✅ *Choix enregistré :* ${label}${pr.keep ? '\n🔄 Tu peux encore changer d’avis jusqu’à la fin de l’étape.' : ''}`, [], pr.keep ? { buttons: pickButtons(pr.g, pr.list) } : { buttons: [] })
}
