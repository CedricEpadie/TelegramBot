// Configuration centrale : variables d’environnement (.env) + réglages du jeu.
// Ce module doit être importé en premier : il charge le fichier .env avant toute lecture de process.env.

try {
  // SKIP_ENV_FILE=1 (tests) : n'utilise pas le .env de la machine, pour des tests identiques partout
  if (process.env.SKIP_ENV_FILE !== '1') process.loadEnvFile('.env') // Node ≥ 20.12 ; sans fichier .env, on utilise les variables d’environnement de l’hébergeur
} catch {}

const env = process.env

export const config = {
  // Préfixe des commandes
  prefix: env.PREFIX || '/',
  // Telegram : jeton fourni par @BotFather. Rien d'autre à lier : pas de QR code, pas de session à conserver.
  telegram: {
    token: (env.TELEGRAM_BOT_TOKEN || '').trim(),
    // Cadence d'envoi : Telegram limite un groupe à ~20 messages par minute et le bot à ~30 par seconde. Dépasser fait répondre
    // « 429 Too Many Requests » ; le bot reste donc sous ces plafonds de lui-même (voir docs/TELEGRAM.md).
    groupPerMinute: Number(env.GROUP_MSGS_PER_MIN ?? 18) <= 0 ? Infinity : Math.min(20, Number(env.GROUP_MSGS_PER_MIN ?? 18) || 18), // 0 = sans limite (tests)
    chatGapMs: Math.max(0, Number(env.SEND_CHAT_GAP_MS ?? 1100) || 0), // écart minimal entre deux envois vers un même chat
    globalGapMs: Math.max(0, Number(env.SEND_GAP_MS ?? 40) || 0), // écart minimal entre deux envois, tous chats confondus
  },

  // Données persistantes : base SQLite (scores, parties en cours) et packs de mots ajoutés
  // → à placer sur un volume persistant en hébergement
  data: {
    dir: env.DATA_DIR || './data',
    dbPath: env.DB_PATH || `${env.DATA_DIR || './data'}/imposteur.db`, // « :memory: » pour les tests
    sessionGapHours: 6, // une « session » = parties du groupe séparées de moins de 6 h
    resumeMaxAgeMinutes: 120, // une partie interrompue depuis plus longtemps n’est pas reprise
    // Sauvegarde automatique de la base dans <DATA_DIR>/backups : au plus une toutes les `everyHours` heures, `keep` copies conservées (0 = désactivé)
    backups: { keep: Number(env.BACKUP_KEEP ?? 7), everyHours: 24 },
  },

  // Anti-spam : délai (en secondes) entre deux usages d'une même commande par un même joueur (les admins en sont dispensés)
  cooldowns: { etat: 10, stats: 15, top: 20, defis: 15, records: 20, versus: 20, voyants: 20, saison: 20, prestige: 10, groupe: 30 },

  // Thème de fête des images : auto (Halloween, Noël, Nouvel An, Saint-Valentin, Pâques, fête de l'Unité, Ramadan, Aïd, Tabaski selon la date),
  // ou halloween / noel / nouvelan / valentin / paques / cameroun / ramadan / aid / tabaski / none pour forcer
  theme: (env.THEME || 'auto').toLowerCase(),

  // Rendu des images : nombre maximum de rendus simultanés (les autres attendent leur tour ; limite la mémoire)
  // Pause automatique des parties quand la connexion à Telegram est coupée plus de PAUSE_AFTER_S secondes
  pause: { afterSeconds: Math.max(1, Number(env.PAUSE_AFTER_S ?? 10) || 10) },

  // Saisons : SEASON_WEEKS semaines (4 par défaut), à partir du lundi SEASON_ANCHOR (la saison 1 commence ce jour-là)
  seasons: {
    anchor: env.SEASON_ANCHOR || '2026-11-09',
    weeks: Math.max(1, Math.min(13, Number(env.SEASON_WEEKS ?? 4) || 4)),
  },

  // Groupes autorisés (identifiants de discussion Telegram, négatifs, séparés par des virgules — tape /id dans le groupe ; vide = tous)
  allowedGroups: String(env.ALLOWED_GROUPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.includes('@') ? s : `${s}@g.tg`)),

  // Résumé des nouveautés publié une fois par groupe après chaque mise à jour (ANNOUNCE_UPDATES=0 pour désactiver)
  announceUpdates: !['0', 'false', 'non', 'no'].includes(String(env.ANNOUNCE_UPDATES ?? '1').toLowerCase()),

  // Mode dégradé automatique : rendu « lent » au-delà de RENDER_SLOW_MS ; « surcharge » au-delà de RENDER_MAX_QUEUE images en attente ; nouvel essai toutes les RENDER_PROBE_MIN minutes
  render: {
    concurrency: Math.max(1, Number(env.RENDER_CONCURRENCY ?? 2) || 2),
    slowMs: Math.max(1000, Number(env.RENDER_SLOW_MS ?? 20000) || 20000),
    maxQueue: Math.max(2, Number(env.RENDER_MAX_QUEUE ?? 30) || 30),
    probeMin: Math.max(1, Number(env.RENDER_PROBE_MIN ?? 5) || 5),
  },

  // Identifiants Telegram autorisés à utiliser les commandes admin (ajouter des mots, effacer les scores) — tape /id pour le connaître.
  admins: (env.ADMIN_IDS || '').split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean),

  // Format « plusieurs manches » (choix 2 du lanceur) : le groupe élimine un suspect par manche
  rounds: {
    minPlayers: 4, // en dessous, la partie reste à un seul vote
    stopAt: 3, // la partie s’arrête (victoire des imposteurs) quand il reste ce nombre de joueurs
    twoImpostersFrom: 8, // 2 imposteurs à partir de ce nombre de joueurs (format « plusieurs manches »)
    threeImpostersFrom: 12, // 3 imposteurs à partir de ce nombre de joueurs
    maxManches: 8, // garde-fou (égalités en boucle)
  },

  // Points (affichés à chaque manche et à la fin de la partie)
  scoring: {
    rightVote: 1, // un civil vote pour un imposteur
    civilsWin: 2, // chaque civil quand les civils gagnent
    imposterWin: 3, // chaque imposteur encore en jeu quand les imposteurs gagnent
    imposterGuess: 2, // bonus : l’imposteur démasqué qui devine le mot
  },

  // Réglages du jeu (modifie à ta guise)
  game: {
    minPlayers: 3,
    maxPlayers: 15,
    lobbySeconds: 90, // temps pour rejoindre avant le lancement automatique
    readSeconds: 20, // temps pour lire son rôle avant les indices
    clueRounds: 2, // nombre de tours d’indices
    clueSeconds: 40, // temps pour donner son indice
    discussSeconds: Math.max(15, Number(env.DISCUSS_SECONDS ?? 90) || 90), // discussion libre avant le vote (90 s par défaut)
    voteSeconds: Math.max(15, Number(env.VOTE_SECONDS ?? 60) || 60), // temps pour voter (60 s par défaut)
    guessSeconds: 30, // dernière chance de l’imposteur démasqué
  },
}
