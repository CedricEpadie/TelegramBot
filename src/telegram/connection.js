// Connexion à Telegram (grammY, sondage long) : reconnexion automatique, réception des messages et des boutons.
// Pas de QR code, pas de session à conserver : le jeton du bot (BotFather) suffit.
import { Bot, HttpError } from 'grammy'
import { config } from '../config.js'
import { sleep } from '../core/utils.js'
import { setTransport } from './transport-ref.js'
import { createTransport } from './transport.js'
import { onMessage, onCallback, onMyChatMember, setBotUsername } from './messageHandler.js'
import { chatJid } from './identity.js'
import { resumeGames } from '../game/resume.js'
import { listGames } from '../hub/registry.js'
import { setConnected, downForMs, isConnected } from '../core/heartbeat.js'
import { queueAlert, flushAlerts, appVersion } from '../core/alerts.js'
import { commandMenu } from '../hub/menu.js'

const { prefix } = config
let resumed = false // les parties interrompues ne sont reprises qu'une fois par lancement du bot
let generation = 0 // numéro de la connexion active : les événements d'une ancienne connexion sont ignorés
let current = null
let lastInfo = null // identité du bot, connue après le premier démarrage réussi

const fatal = (msg) => {
  console.error(`❌ ${msg}`)
  process.exit(1)
}

// Un seul traitement à la fois par discussion (l'ordre des messages d'un groupe compte), mais des groupes différents en parallèle :
// un groupe qui attend (délai d'envoi, pause entre deux annonces) ne retarde pas les autres.
const tails = new Map()
const serial = (key, fn) => {
  const run = (tails.get(key) || Promise.resolve()).then(fn)
  const tail = run.catch(() => {})
  tails.set(key, tail)
  tail.then(() => tails.get(key) === tail && tails.delete(key))
  return run
}
const safe = (label, p) =>
  Promise.resolve(p).catch((e) => console.error(`[imposteur] erreur (${label}) :`, e))

const onOpen = (me) => {
  const downMin = Math.round(downForMs() / 60_000)
  const firstOpen = !resumed
  setConnected(true)
  console.log(`✅ Bot connecté (@${me.username}). Préfixe : ${prefix}`)
  if (!me.can_read_all_group_messages) {
    console.warn(
      '⚠️ Le mode confidentialité du bot est ACTIF : dans un groupe, il ne reçoit que les commandes, pas les indices tapés par les joueurs.\n' +
        '   Dans @BotFather : /mybots → ton bot → Bot Settings → Group Privacy → Turn off, puis retire et ré-ajoute le bot dans chaque groupe.'
    )
    queueAlert('privacy', '⚠️ Le mode confidentialité du bot est actif : les parties ne fonctionneront pas dans les groupes. Désactive-le dans @BotFather (Group Privacy → Turn off) puis ré-ajoute le bot au groupe.', { cooldownMin: 24 * 60 })
  }
  // Alertes aux admins : démarrage, ou retour après une coupure d'au moins 10 min
  if (firstOpen) queueAlert('start', `✅ L'Imposteur v${appVersion()} démarré et connecté.`, { cooldownMin: 0 })
  else if (downMin >= 10) queueAlert('back', `✅ Bot reconnecté après ${downMin} min de coupure.`, { cooldownMin: 0 })
  flushAlerts().catch(() => {})
  if (!resumed) {
    resumed = true
    Promise.all([resumeGames(), ...listGames().filter((d) => d.available && d.resume).map((d) => d.resume())])
      .then(([n]) => n && console.log(`♻️ ${n} partie(s) reprise(s) après redémarrage`))
      .catch((e) => console.error('[imposteur] reprise des parties :', e))
  }
}

const buildBot = (mine) => {
  const bot = new Bot(config.telegram.token)
  const transport = createTransport(bot)
  setTransport(transport)

  // Surveille l'état du réseau : un sondage réussi = connecté ; une panne réseau = déconnecté (les parties se mettent alors en pause)
  bot.api.config.use(async (prev, method, payload, signal) => {
    try {
      const r = await prev(method, payload, signal)
      if (method === 'getUpdates' && mine === generation && !isConnected() && lastInfo) onOpen(lastInfo)
      return r
    } catch (e) {
      if (e instanceof HttpError && method === 'getUpdates' && mine === generation) setConnected(false)
      throw e
    }
  })

  bot.on('message', (ctx) => {
    const m = ctx.message
    const key = m.chat ? chatJid(m.chat) : 'x'
    safe('message', serial(key, () => onMessage(m)))
  })
  // Les boutons répondent tout de suite (Telegram abandonne une réponse tardive) : ils ne passent pas par la file de la discussion
  bot.on('callback_query:data', (ctx) => safe('bouton', onCallback(ctx.callbackQuery)))
  bot.on('my_chat_member', (ctx) => safe('membre', onMyChatMember(ctx.myChatMember)))
  bot.catch((err) => console.error('[imposteur] erreur :', err.error?.message || err))
  return bot
}

// Boucle de connexion : si Telegram est injoignable ou si une autre instance du même bot tourne (erreur 409, fréquente pendant
// une mise à jour où l'ancien conteneur s'arrête), on réessaie au lieu de rester déconnecté.
const supervise = async () => {
  let attempts = 0
  for (;;) {
    const mine = ++generation
    const bot = buildBot(mine)
    current = bot
    try {
      await bot.start({
        allowed_updates: ['message', 'callback_query', 'my_chat_member'],
        onStart: (me) => {
          attempts = 0
          lastInfo = me
          setBotUsername(me.username)
          bot.api.setMyCommands(commandMenu()).catch((e) => console.warn('[imposteur] menu des commandes non enregistré :', e.message))
          if (mine === generation) onOpen(me)
        },
      })
      return // arrêt demandé (stopConnection)
    } catch (e) {
      if (e?.error_code === 401) fatal('Jeton Telegram refusé (401) : vérifie TELEGRAM_BOT_TOKEN dans .env (jeton donné par @BotFather).')
      setConnected(false)
      attempts++
      const wait = e?.error_code === 409 ? 15_000 : Math.min(60_000, 3_000 * attempts)
      console.warn(`⚠️ ${e?.error_code === 409 ? 'Une autre instance de ce bot utilise déjà le même jeton (409)' : `Connexion à Telegram interrompue (${e?.description || e?.message})`} — nouvel essai dans ${Math.round(wait / 1000)} s (essai ${attempts})`)
      await sleep(wait)
    }
  }
}

export const startConnection = async () => {
  if (!config.telegram.token) fatal('TELEGRAM_BOT_TOKEN manquant : crée un bot avec @BotFather, puis mets son jeton dans le fichier .env.')
  supervise().catch((e) => fatal(`Connexion impossible : ${e.message}`))
}

export const stopConnection = async () => {
  generation++
  try {
    await current?.stop()
  } catch {}
}
