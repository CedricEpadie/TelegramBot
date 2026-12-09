// 📥 Ce que le Loup-Garou fait des messages et des boutons : choix de nuit en privé, votes par @mention, tir du chasseur, silence des morts.
import { findPlayer, plainName } from './players.js'
import { games } from './state.js'
import { isVotePhase } from './mayor.js'
import { registerVote } from './day.js'
import { handleHunterReply, silenceDead } from './deaths.js'
import { pickButtons, confirmPick, promptText } from './prompts.js'
import { finishStep } from './timers.js'
import { editMsg, sendPrivate } from './io.js'
import { SELF_DESTRUCT } from './config.js'
import { sidOf } from '../../game/sid.js'
import { roleCardText } from './flow.js'


const TALK_PHASES = new Set(['day', 'vote', 'mayor', 'tie', 'succession', 'hunter'])

// ───────── Messages du groupe de jeu ─────────
// Retourne vrai si le message a été pris en compte. `text` est vide pour une photo, un autocollant, un message vocal…
export const onText = async (chat, me, text, mentioned, msg) => {
  const g = games.get(chat)
  if (!g) return false
  const p = findPlayer(g, me.ids)
  if (p && me.name) p.name = me.name // garde les noms à jour

  // Le chasseur qui vient de mourir désigne sa cible dans le groupe (tir public)
  if (text && g.hunterPick && p && g.hunterPick.hunter === p && (await handleHunterReply(g, text, mentioned))) return true

  // Joueur éliminé : ses messages sont supprimés
  if (p && !p.alive && g.players.some((x) => x.role) && msg?.message_id && (await silenceDead(g, p, msg.message_id, text))) return true

  if (!text || !p?.alive) return false
  if (TALK_PHASES.has(g.phase)) p.msgs = (p.msgs || 0) + 1 // pour les surnoms « Bavard » / « Silencieux »
  // Seule une @mention vote, et un seul @ par message (répondre à un message ne vote pas : on discute !)
  if (isVotePhase(g) && mentioned.length === 1) {
    await registerVote(g, p, mentioned[0])
    return true
  }
  return false
}

// ───────── Messages privés : relais entre loups quand il n'y a pas de groupe pour la meute ─────────
export const onPrivateText = async (me, text) => {
  for (const g of games.values()) {
    const p = findPlayer(g, me.ids)
    const pr = p && g.prompts?.get(p)
    if (!pr || pr.kind !== 'wolf') continue
    if (g.wolfGroup?.present) {
      await sendPrivate(p, '🐺 Discute avec ta meute dans le groupe secret. Ici, vote avec les boutons.')
    } else if (pr.wolves?.length > 1) {
      for (const o of pr.wolves) if (o !== p) await sendPrivate(o, `🐺 ${plainName(p)} : ${text.slice(0, 200)}`, { destruct: SELF_DESTRUCT })
    } else return false
    return true
  }
  return false
}

// ───────── Boutons ─────────
const no = (text) => ({ text, alert: true })

// callback_data : `l:<sid>:p:<n>` (choix n°n de la carte), `l:<sid>:w:<life|death|none|back>` (potions), `l:<sid>:r` (voir mon rôle)
export const onButton = async (chat, me, data) => {
  const [, sid, kind, arg] = String(data).split(':')
  const g = [...games.values()].find((x) => sidOf(x) === sid && (x.key === chat || findPlayer(x, me.ids)))
  if (!g) return no('Cette partie est terminée.')
  const p = findPlayer(g, me.ids)
  if (!p) return no('Tu ne joues pas dans cette partie. Rejoins la prochaine avec /join !')

  if (kind === 'r') {
    if (!p.role) return no('Les rôles ne sont pas encore distribués.')
    const text = roleCardText(g, p).replace(/[*_]/g, '')
    return no(Array.from(text).slice(0, 200).join(''))
  }

  const pr = g.prompts?.get(p)
  if (!pr) return no('Ce choix n’est plus possible.')

  if (kind === 'p') {
    if (pr.kind === 'witch' && pr.stage !== 'death') return no('Choisis d’abord une potion.')
    const target = pr.list[Number(arg)]
    if (!target) return no('Choix invalide.')
    if (pr.kind === 'witch') {
      if (!g.witch.death) return no('Ta potion de mort est déjà utilisée.')
      g.witch.death = false
      g.night.poisoned = target
      g.prompts.delete(p)
      await editMsg(p.dm || p.jid, pr.msg, `${promptText(pr)}\n\n✅ *Potion de mort utilisée sur ${plainName(target)}.*`, [], { buttons: [] })
      return { text: '✅ Potion de mort utilisée.', alert: false, after: () => finishStep(g) }
    }
    if (!pr.keep) g.prompts.delete(p)
    await confirmPick(p, pr, plainName(target))
    return { text: `✅ ${plainName(target)}`, alert: false, after: () => pr.onPick(target) }
  }

  if (kind === 'w' && pr.kind === 'witch') {
    const done = async (label) => {
      g.prompts.delete(p)
      await editMsg(p.dm || p.jid, pr.msg, `${promptText(pr)}\n\n✅ *${label}*`, [], { buttons: [] })
      return { text: `✅ ${label}`, alert: false, after: () => finishStep(g) }
    }
    if (arg === 'none') return done('Tu ne fais rien cette nuit.')
    if (arg === 'life') {
      if (!g.witch.life) return no('Ta potion de vie est déjà utilisée.')
      if (!pr.victim) return no('Il n’y a personne à sauver cette nuit.')
      g.witch.life = false
      g.night.saved = true
      return done('Potion de vie utilisée.')
    }
    if (arg === 'death') {
      if (!g.witch.death) return no('Ta potion de mort est déjà utilisée.')
      pr.stage = 'death'
      const back = [[{ text: '↩️ Retour', data: `l:${sid}:w:back` }]]
      await editMsg(p.dm || p.jid, pr.msg, `🧙‍♀️ *QUI EMPOISONNER ?*\n\n👇 Appuie sur un nom.`, [], { buttons: [...pickButtons(g, pr.list), ...back] })
      return { text: '', alert: false }
    }
    if (arg === 'back') {
      pr.stage = 'main'
      await editMsg(p.dm || p.jid, pr.msg, promptText(pr), [], { buttons: pr.menu })
      return { text: '', alert: false }
    }
  }
  return no('Ce choix n’est plus possible.')
}

