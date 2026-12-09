// 🐺 La Meute et 👻 les Morts : deux groupes créés à la main (voir links.js), où le bot est administrateur.
// Le bot y fait entrer les joueurs avec des liens à usage unique envoyés en privé, retire les loups éliminés, ferme la Meute
// en dehors de sa phase de nuit, et vide les deux groupes à la fin de la partie.
import { sleep } from '../../core/utils.js'
import { alive, jidsOf, listOf, plainName } from './players.js'
import { say, sendPrivate, botRights, memberStatus, inviteLink, kickMember, setGroupLocked } from './io.js'
import { linkedGroup } from './links.js'
import { tell } from './narrator.js'
import { NECROMANCER } from './config.js'

const IN = new Set(['creator', 'administrator', 'member', 'restricted'])
export const isIn = async (chat, p) => IN.has(await memberStatus(chat, p.jid))

// Droits nécessaires au bot dans un groupe annexe : inviter et retirer
const usable = async (chat) => {
  const r = await botRights(chat)
  return !!r?.admin && r.canInvite && r.canRestrict
}

// Envoie à chacun un lien à usage unique (message privé). Retourne ceux qu'on n'a pas pu joindre.
const invite = async (chat, players, message) => {
  const failed = []
  for (const p of players) {
    if (await isIn(chat, p)) continue
    const link = await inviteLink(chat, plainName(p))
    if (!link || !(await sendPrivate(p, `${message}\n${link}\n⚠️ Ce lien ne sert qu’une fois : ne le partage pas.`))) failed.push(p)
  }
  return failed
}

// ───────── 🐺 La Meute ─────────
export const createWolfGroup = async (g) => {
  const wolves = g.players.filter((p) => p.role === 'loup')
  const chat = linkedGroup(g.key, 'pack')
  if (!chat || wolves.length < 2) return
  if (!(await usable(chat))) {
    await say(g.key, '⚠️ Le groupe de la meute est relié, mais je n’y suis pas *administrateur* (droits « Inviter » et « Bannir ») : les loups se concerteront par messages privés relayés.')
    return
  }
  g.wolfGroup = { jid: chat, present: true, removed: new Set(), locked: false, perms: null }
  await setGroupLocked(chat, g.wolfGroup, true)
  const failed = await invite(chat, wolves, '🐺 Tu es *loup-garou* ! Rejoins le groupe secret de ta meute avec ce lien :')
  await say(chat, `🐺 *LA MEUTE*\n\nBienvenue, loups-garous : ${listOf(wolves)}\n\n🔒 Ce groupe est fermé, sauf pendant votre étape de nuit : concertez-vous ici, puis votez avec les *boutons* de ma carte privée. Les loups éliminés sont retirés, et le groupe est vidé à la fin de la partie. 🌕`, jidsOf(wolves))
  await say(g.key, '🐺 La meute a son propre groupe secret… 🤫')
  if (failed.length) await say(g.key, `⚠️ Je n’ai pas pu envoyer le lien de la meute à ${listOf(failed)} : écrivez-moi d’abord en privé (*Démarrer*), puis tapez */loup role*.`, jidsOf(failed))
}

// Renvoie son lien à un loup (commande /loup role quand il n'est pas encore dans la meute)
export const resendWolfLink = async (g, p) => {
  const wg = g.wolfGroup
  if (!wg?.present || p.role !== 'loup' || !p.alive || (await isIn(wg.jid, p))) return
  await invite(wg.jid, [p], '🐺 Voici ton lien pour la meute :')
}

export const setWolfGroupOpen = async (g, open) => {
  const wg = g.wolfGroup
  if (wg?.present) await setGroupLocked(wg.jid, wg, !open)
}

export const syncWolfGroup = async (g) => {
  const wg = g.wolfGroup
  if (!wg?.present) return
  const dead = g.players.filter((p) => p.role === 'loup' && !p.alive && !wg.removed.has(p))
  if (!dead.length) return
  for (const p of dead) wg.removed.add(p)
  await say(wg.jid, `💀 ${listOf(dead)} a été éliminé : il quitte la meute…`, jidsOf(dead))
  for (const p of dead) await kickMember(wg.jid, p)
}

export const endWolfGroup = async (g, { quick = false } = {}) => {
  const wg = g.wolfGroup
  if (!wg) return
  g.wolfGroup = null
  if (!wg.present) return
  await say(wg.jid, '🌕 *La partie est terminée.* Ce groupe est vidé dans quelques secondes…')
  if (!quick) await sleep(6000)
  await setGroupLocked(wg.jid, wg, false) // droits d'origine rétablis
  for (const p of g.players.filter((x) => x.role === 'loup' && !wg.removed.has(x))) await kickMember(wg.jid, p)
}

export const notifyWolfVote = (g, wolves, w, t) =>
  g.wolfGroup?.present
    ? say(g.wolfGroup.jid, `🗳️ ${plainName(w)} vote contre *${plainName(t)}*`)
    : Promise.all(wolves.filter((o) => o !== w).map((o) => sendPrivate(o, `🐺 ${plainName(w)} vote contre *${plainName(t)}*.`)))

// ───────── 👻 Les Morts ─────────
const INVITE_DEAD = '👻 Tu es mort… Rejoins le groupe des morts avec ce lien :'
const necroOf = (g) => g.players.find((p) => p.role === 'necromancien' && p.alive)

const startDeadGroup = async (g, souls) => {
  const chat = linkedGroup(g.key, 'dead')
  if (!chat) return
  if (!(await usable(chat))) {
    if (!g.deadGroupWarned) {
      g.deadGroupWarned = true
      await say(g.key, '⚠️ Le groupe des morts est relié, mais je n’y suis pas *administrateur* (droits « Inviter » et « Bannir »).')
    }
    return
  }
  g.deadGroup = { jid: chat, added: new Set(), necroIn: false, deadNeeding: [] }
  await say(chat, `👻 *LES MORTS*\n\n🗣️ Ici, parlez librement : les vivants ne vous lisent pas.\n` +
    (g.players.some((p) => p.role === 'necromancien') ? '🕯️ Chaque nuit, le *Nécromancien* peut descendre vous poser des questions jusqu’à l’aube. Répondez… ou trompez-le !\n' : '') +
    '🤫 Ne dévoilez rien aux vivants : c’est une règle d’honneur.')
  await say(g.key, '👻 Un groupe des morts existe : les éliminés reçoivent un lien d’invitation en privé.')
}

export const syncDeadGroup = async (g) => {
  const souls = g.players.filter((p) => !p.alive)
  if (!souls.length || !linkedGroup(g.key, 'dead')) return
  if (!g.deadGroup) await startDeadGroup(g, souls)
  const dg = g.deadGroup
  if (!dg) return
  const fresh = souls.filter((p) => !dg.added.has(p))
  if (!fresh.length) return
  for (const p of fresh) dg.added.add(p)
  const failed = await invite(dg.jid, fresh, INVITE_DEAD)
  if (failed.length) await say(g.key, `⚠️ Je n’ai pas pu écrire à ${listOf(failed)} : écrivez-moi en privé (*Démarrer*) puis tapez */loup morts* pour recevoir le lien du groupe des morts.`, jidsOf(failed))
  await say(dg.jid, `💀 ${listOf(fresh)} rejoint les morts…`, jidsOf(fresh))
}

// /loup morts (un mort demande son lien) ; retourne le texte à afficher
export const resendDeadLink = async (g, p) => {
  const dg = g.deadGroup
  if (!dg) return 'Il n’y a pas (encore) de groupe des morts dans cette partie.'
  if (p.alive) return 'Le groupe des morts est réservé aux éliminés.'
  if (await isIn(dg.jid, p)) return 'Tu es déjà dans le groupe des morts.'
  const failed = await invite(dg.jid, [p], INVITE_DEAD)
  return failed.length ? 'Je ne peux pas t’écrire : ouvre une conversation avec moi (*Démarrer*) puis retape /loup morts.' : '📩 Lien envoyé en privé.'
}

const sleepWhile = async (g, ms) => {
  for (let left = ms; left > 0 && alive(g); left -= 1000) await sleep(Math.min(1000, left))
}

export const dismissNecro = async (g) => {
  const dg = g.deadGroup
  const necro = necroOf(g)
  if (!dg?.necroIn || !necro) return
  dg.necroIn = false
  await say(dg.jid, tell('necro.leave'))
  await kickMember(dg.jid, necro)
  await sendPrivate(necro, '🌅 Le jour se lève : tu quittes le groupe des morts. En as-tu appris assez ?')
}

export const necroVisit = async (g, seconds) => {
  const necro = necroOf(g)
  if (!necro || !NECROMANCER) return
  await syncDeadGroup(g)
  const dg = g.deadGroup
  if (!dg) {
    const anyDead = g.players.some((p) => !p.alive)
    await sendPrivate(necro, !linkedGroup(g.key, 'dead')
      ? '👻 *NÉCROMANCIEN* — Aucun groupe des morts n’est relié à cette partie : ton pouvoir reste sans effet.'
      : anyDead ? '👻 *NÉCROMANCIEN* — Le groupe des morts n’est pas utilisable cette nuit.' : '👻 *NÉCROMANCIEN* — Personne n’est encore mort : aucune âme à interroger cette nuit.')
    return
  }
  const failed = await invite(dg.jid, [necro], '👻 *NÉCROMANCIEN* — Descends chez les morts avec ce lien (jusqu’à l’aube) :')
  dg.necroIn = true
  if (failed.length) return
  await sendPrivate(necro, `👻 *NÉCROMANCIEN* — Tu as jusqu’à l’aube (au moins ${seconds} s). Pose-leur tes questions : ils peuvent répondre… ou mentir ! Ne révèle pas ton rôle au village.`)
  await say(dg.jid, tell('necro.visit'))
  await sleepWhile(g, seconds * 1000)
  if (alive(g)) await dismissNecro(g)
}

export const endDeadGroup = async (g, { quick = false } = {}) => {
  const dg = g.deadGroup
  if (!dg) return
  g.deadGroup = null
  await say(dg.jid, '🌕 *La partie est terminée.* Ce groupe est vidé dans quelques secondes…')
  if (!quick) await sleep(6000)
  for (const p of g.players.filter((x) => dg.added.has(x) || x.role === 'necromancien')) await kickMember(dg.jid, p)
}
