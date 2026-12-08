// Cadence des envois vers Telegram. Telegram plafonne un groupe à environ 20 messages par minute et le bot à environ
// 30 messages par seconde ; au-delà il répond « 429 Too Many Requests » avec un délai d'attente. Le bot reste donc sous ces
// plafonds de lui-même, au lieu d'attendre l'erreur :
//  • une file PAR discussion (un groupe très bavard ne retarde pas les autres) ;
//  • un écart minimal entre deux envois vers une même discussion, et au plus `groupPerMinute` envois par minute et par groupe ;
//  • un écart minimal entre deux envois quelle que soit la discussion ;
//  • si Telegram répond quand même 429, on attend le délai demandé puis on réessaie.
import { config } from '../config.js'
import { sleep } from '../core/utils.js'

const JOB_TIMEOUT_MS = 60_000 // un envoi qui ne revient pas ne doit pas bloquer la file de sa discussion
const MAX_RETRIES = 2
const chats = new Map() // discussion → { tail, last, window }
let globalNext = 0

export const isGroupChat = (chat) => String(chat).endsWith('@g.tg')

// Délai (en ms) demandé par Telegram dans une erreur 429, ou 0 si l'erreur n'est pas une limite d'envoi
export const retryAfterMs = (e) => {
  if (e?.error_code !== 429 && e?.parameters?.retry_after == null) return 0
  return Math.max(1, Number(e?.parameters?.retry_after) || 5) * 1000
}

const withTimeout = (p) => {
  let timer
  const guard = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error('envoi sans réponse (délai dépassé)')), JOB_TIMEOUT_MS)
  })
  return Promise.race([p, guard]).finally(() => clearTimeout(timer))
}

const stateOf = (chat) => {
  let c = chats.get(chat)
  if (!c) chats.set(chat, (c = { tail: Promise.resolve(), last: 0, window: [], pausedUntil: 0 }))
  return c
}

// Exécute fn() à son tour dans la file de `chat`. Rejette comme fn() (hors limite 429, réessayée automatiquement).
export const paced = (chat, fn) => {
  const { chatGapMs, globalGapMs, groupPerMinute } = config.telegram
  const c = stateOf(chat)
  const job = async () => {
    for (let attempt = 0; ; attempt++) {
      let now = Date.now()
      c.window = c.window.filter((t) => now - t < 60_000)
      const local = [c.last + chatGapMs - now, c.pausedUntil - now]
      if (isGroupChat(chat) && c.window.length >= groupPerMinute) local.push(c.window[0] + 60_000 - now)
      const slot = Math.max(now + Math.max(0, ...local), globalNext) // premier créneau libre pour cette discussion ET pour le bot
      globalNext = slot + globalGapMs // réserve le créneau avant d'attendre : les autres discussions s'alignent derrière
      const wait = slot - now
      if (wait > 20_000) console.warn(`[imposteur] file d'envoi chargée : prochain message vers ${chat} dans ${Math.round(wait / 1000)} s`)
      if (wait > 0) await sleep(wait)
      now = Date.now()
      c.last = now
      c.window.push(now)
      try {
        return await withTimeout(Promise.resolve().then(fn))
      } catch (e) {
        const ra = retryAfterMs(e)
        if (!ra || attempt >= MAX_RETRIES) throw e
        c.pausedUntil = Date.now() + ra + 500
        console.warn(`[imposteur] Telegram demande d'attendre ${Math.round(ra / 1000)} s (${chat}) : envoi réessayé ensuite`)
      }
    }
  }
  const run = c.tail.then(job)
  c.tail = run.catch(() => {})
  if (chats.size > 500) for (const [k, v] of chats) if (Date.now() - v.last > 3_600_000) chats.delete(k)
  return run
}

export const _resetOutbound = () => {
  chats.clear()
  globalNext = 0
}
