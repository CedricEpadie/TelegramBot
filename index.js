// 🕵️ L’IMPOSTEUR — bot Telegram autonome (grammY), préfixe « / »
//
// Point d’entrée : tout le code vit dans src/ (voir « Architecture du code » dans le README).

// La base SQLite intégrée à Node (node:sqlite) demande Node ≥ 22.13 : on vérifie avant de charger le reste
const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`❌ Node ${process.versions.node} détecté : ce bot demande Node 22.13 ou plus (base SQLite intégrée).`)
  process.exit(1)
}

const { config } = await import('./src/config.js') // en premier : charge le fichier .env
const { checkCardRendering } = await import('./src/render/card.js')
const { getDb } = await import('./src/storage/db.js')
const { loadPacks, getPacks } = await import('./src/content/packs.js')
const { startBackups } = await import('./src/storage/backup.js')
const { startHeartbeat } = await import('./src/core/heartbeat.js')
const { startSeasons } = await import('./src/game/seasons.js')
const { startUpdates } = await import('./src/game/updates.js')
const { closeDb } = await import('./src/storage/db.js')
const { startConnection, stopConnection } = await import('./src/telegram/connection.js')
const { watchConnection, prepareShutdown } = await import('./src/game/resume.js')

// Arrêt propre (docker stop, pm2 stop) : les parties sont déjà sauvegardées à chaque phase ; on ferme la base proprement
for (const sig of ['SIGTERM', 'SIGINT']) {
  let stopping = false
  process.on(sig, async () => {
    if (stopping) return
    stopping = true
    console.log(`${sig} reçu : arrêt du bot`)
    // Parties en cours : on les gèle (temps restant enregistré) et on prévient les groupes avant de couper
    try {
      const n = await prepareShutdown()
      if (n) console.log(`⏸️ ${n} partie(s) gelée(s) pour la mise à jour : elles reprendront au redémarrage`)
    } catch (e) {
      console.error('[imposteur] préparation de l’arrêt :', e.message)
    }
    try {
      await stopConnection()
    } catch {}
    try {
      closeDb()
    } catch {}
    process.exit(0)
  })
}

process.on('unhandledRejection', (e) => console.error('unhandledRejection :', e))
// Une exception non rattrapée laisse le programme dans un état incertain : on la journalise, mais si elles s'enchaînent (plus de 5 en
// une minute) on s'arrête et Docker / pm2 redémarre le bot proprement ; les parties en cours sont reprises (V2.0).
const crashes = []
process.on('uncaughtException', (e) => {
  console.error('uncaughtException :', e)
  const now = Date.now()
  crashes.push(now)
  while (crashes.length && now - crashes[0] > 60_000) crashes.shift()
  if (crashes.length > 5) {
    console.error('❌ Trop d’exceptions non rattrapées en une minute : arrêt pour redémarrage propre.')
    process.exit(1)
  }
})

// Base de données (scores, parties en cours) et packs de mots
try {
  getDb()
} catch (e) {
  console.error(`❌ Impossible d’ouvrir la base de données (${config.data.dbPath}) : ${e.message}`)
  process.exit(1)
}
loadPacks()
try {
  ;(await import('./src/core/maintenance.js')).clearLock() // le redémarrage met fin à la maintenance annoncée par le déploiement
} catch {}
startBackups()
startHeartbeat()
startSeasons()
startUpdates()
watchConnection()
console.log(`📦 ${getPacks().length} pack(s) de mots : ${getPacks().map((p) => p.id).join(', ')}`)

// Vérifie au démarrage que les images (polices, sharp) peuvent être générées ; sinon le bot répond en texte (mode dégradé)
try {
  await checkCardRendering()
} catch (e) {
  console.warn(
    `⚠️ Génération d'images impossible (${e.message}) : les cartes seront remplacées par du texte.\n` +
      `   Installe les dépendances (npm ci) et des polices (ex. : sudo apt install fonts-dejavu-core).`
  )
}

startConnection().catch((e) => {
  console.error('Démarrage impossible :', e)
  process.exit(1)
})
