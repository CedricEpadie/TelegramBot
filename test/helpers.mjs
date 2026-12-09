// Outils de test : horloge virtuelle, aléa fixé, faux transport Telegram, joueurs fictifs.
// À importer UNE fois par fichier de test (chaque fichier tourne dans son propre processus).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const G = '-1001000000001@g.tg'
export const PL = Array.from({ length: 16 }, (_, i) => `2376000000${String(i + 1).padStart(2, '0')}`)
export const jid = (n) => `${n}@u.tg`

export const boot = async ({ env = {}, seed = 1 } = {}) => {
  Object.assign(process.env, {
    SKIP_ENV_FILE: '1', // le .env de la machine ne doit pas changer le résultat des tests
    SEASON_WEEKS: '4',
    SEASON_ANCHOR: '2026-11-09',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    DB_PATH: ':memory:',
    DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'imposteur-test-')),
    TELEGRAM_BOT_TOKEN: '123456:TEST', // faux : le faux grammY n'ouvre aucune connexion
    SEND_GAP_MS: '0', // pas de cadence d'envoi dans les tests (testée à part)
    SEND_CHAT_GAP_MS: '0',
    GROUP_MSGS_PER_MIN: '0',
    DISCUSS_SECONDS: '60', // durées figées : les tests comptent les secondes
    VOTE_SECONDS: '45',
    ...env,
  })

  // aléa déterministe
  let a = seed * 2654435761 >>> 0
  const { setRandomSource } = await import('../src/core/random.js')
  setRandomSource(() => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  })

  // horloge virtuelle
  let now = 1_700_000_000_000
  let seq = 0
  const timers = new Map()
  const realSetImmediate = globalThis.setImmediate
  globalThis.setTimeout = (fn, ms = 0, ...args) => {
    const id = ++seq
    timers.set(id, { at: now + Math.max(0, ms), id, fn: () => fn(...args) })
    return id
  }
  globalThis.clearTimeout = (id) => {
    timers.delete(id)
  }
  Date.now = () => now
  const flush = async () => {
    for (let i = 0; i < 30; i++) await new Promise((r) => realSetImmediate(r))
    if (globalThis.__renderIdle) await globalThis.__renderIdle() // test de charge : attend les vrais rendus d'images
  }
  const advance = async (ms) => {
    const target = now + ms
    await flush()
    for (;;) {
      const next = [...timers.values()].filter((t) => t.at <= target).sort((x, y) => x.at - y.at || x.id - y.id)[0]
      if (!next) break
      timers.delete(next.id)
      now = Math.max(now, next.at)
      next.fn()
      await flush()
    }
    now = target
    await flush()
  }

  const silent = process.env.TEST_VERBOSE ? null : () => {}
  if (silent) for (const k of ['log', 'warn', 'error']) console[k] = silent

  await import(new URL('../index.js', import.meta.url).href)
  await flush()
  const sock = globalThis.__sock

  const { onMessage, onCallback } = await import('../src/telegram/messageHandler.js')
  const { getGame } = await import('../src/game/store.js')
  const { sidOf } = await import('../src/game/sid.js')
  const user = (n) => ({ id: Number(n), is_bot: false, first_name: globalThis.__pushName?.(n) ?? `Joueur ${String(n).slice(-2)}` })
  const tgChat = (chat, from) => (chat.endsWith('@g.tg') ? { id: Number(chat.split('@')[0]), type: 'supergroup', title: 'Groupe' } : { id: Number(from), type: 'private' })
  let mid = 0

  // message entrant (groupe si chat se termine par @g.tg, sinon privé) ; mentions = jids mentionnés
  const send = async (chat, from, text, mentions = []) => {
    const msg = {
      message_id: ++mid,
      date: Math.floor(now / 1000),
      chat: tgChat(chat, from),
      from: user(from),
      text,
      ...(mentions.length ? { entities: mentions.map((j) => ({ type: 'text_mention', offset: 0, length: 1, user: user(j.split('@')[0]) })) } : {}),
    }
    onMessage(msg).catch((e) => console.error(e))
    await flush()
  }

  // appui sur un bouton (callback_data) par `from` dans le groupe `chat` ; retourne la réponse montrée à cette personne
  let qid = 0
  const click = async (chat, from, data) => {
    const before = sock.answers.length
    onCallback({ id: `q${++qid}`, from: user(from), message: { chat: tgChat(chat, from), message_id: 1 }, data }).catch((e) => console.error(e))
    await flush()
    return sock.answers.length > before ? sock.answers.at(-1) : null
  }
  // « Voir mon rôle »
  const roleClick = (chat, from) => click(chat, from, `r:${sidOf(getGame(chat))}`)
  // vote par mention : `voter` désigne `target` (numéros)
  const vote = (chat, voter, target) => send(chat, voter, `je pense que c'est @${target}`, [jid(target)])
  // rôles reçus en message privé, par numéro de joueur (remplis par readRoles / startGame)
  const roles = new Map()
  const readRoles = async (chat, players) => {
    for (const p of players) {
      const dm = [...sock.sent].reverse().find((r) => r.jid === jid(p) && /IMPOSTEUR|CIVIL/.test(r.content.text || r.content.caption || ''))
      roles.set(p, dm?.content.text || dm?.content.caption || '')
    }
  }

  let baseline = 0 // les recherches ne regardent que les messages envoyés après mark()
  const mark = () => {
    baseline = sock.sent.length
  }
  const texts = () => sock.sent.slice(baseline).map((r) => r.content.text || r.content.caption || '')
  // texte dessiné DANS les images (le faux sharp renvoie le SVG tel quel)
  const inImages = () => sock.sent.slice(baseline).filter((r) => r.content.image).map((r) => String(r.content.image))
  const hasInImage = (re) => inImages().some((t) => re.test(t))
  const has = (re) => texts().some((t) => re.test(t))
  const count = (re) => texts().filter((t) => re.test(t)).length
  const last = (re) => [...texts()].reverse().find((t) => re.test(t))
  // SVG de la dernière image dont la légende correspond (le faux « sharp » renvoie le SVG tel quel) ; '' si aucune
  const image = (re) => String([...sock.sent.slice(baseline)].reverse().find((r) => r.content.image && re.test(r.content.caption || ''))?.content.image || '')
  const dmOf = (n) => roles.get(n) || '' // rôle de ce joueur (message privé reçu)

  const waitFor = async (re, maxMs = 200000, step = 1000) => {
    for (let t = 0; t < maxMs; t += step) {
      if (has(re)) return true
      await advance(step)
    }
    return has(re)
  }

  // simule un plantage du processus : les minuteries disparaissent (la base, elle, survit)
  const crash = () => timers.clear()

  return { sock, send, click, roleClick, vote, readRoles, advance, flush, texts, has, hasInImage, inImages, count, last, image, dmOf, waitFor, mark, crash }
}

// Ouvre une partie, fait rejoindre `n` joueurs, lance, et avance jusqu’au premier tour d’indices
export const startGame = async (b, { n = 4, open = '/imposteur', format = null, chat = G } = {}) => {
  const P = PL.slice(0, n)
  b.mark()
  await b.send(chat, P[0], open)
  if (format) await b.send(chat, P[0], String(format))
  for (const p of P.slice(1)) await b.send(chat, p, '/join')
  await b.send(chat, P[0], '/go')
  await b.advance(1000)
  await b.readRoles(chat, P) // les rôles arrivent en message privé dès la distribution
  await b.advance(25000) // compte à rebours avant les indices
  const imposters = P.filter((p) => /IMPOSTEUR/.test(b.dmOf(p)))
  return { P, imposters, civils: P.filter((p) => !imposters.includes(p)) }
}

// Joueur dont c’est le tour d’indice
export const currentTurn = (b) => (b.last(/C’est à @(\d+) !/) || '').match(/C’est à @(\d+) !/)?.[1]

// Joue tous les tours d’indices (un mot différent à chaque fois) jusqu’au débat
export const playClues = async (b, chat = G) => {
  let k = 0
  const DEBATE = /Tableau des indices|Récapitulatif des indices/
  const debates = b.count(DEBATE) // débats déjà ouverts (manches précédentes)
  for (let i = 0; i < 60 && b.count(DEBATE) === debates; i++) {
    const who = currentTurn(b)
    const before = b.count(/a donné son indice/)
    await b.send(chat, who, `indice${++k}x`)
    await b.advance(4000)
    if (b.count(/a donné son indice/) === before) await b.advance(1000)
  }
}

// Passe au vote (le lanceur tape /vote), puis chacun des `voters` vote pour `target`
export const voteFor = async (b, voters, target, { chat = G, starter = PL[0] } = {}) => {
  await b.send(chat, starter, '/vote')
  for (const v of voters) if (v !== target) await b.vote(chat, v, target)
}
