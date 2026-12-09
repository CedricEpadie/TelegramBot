import { config } from '../../config.js'
export const P = config.prefix // préfixe des commandes (« / »)

// Réglages du Loup-Garou (variables d'environnement facultatives, valeurs par défaut jouables)
const flag = (name, def = true) => (process.env[name] ?? String(def)).toLowerCase() !== 'false'
const posInt = (name, def, min = 1) => Math.max(min, Math.floor(Number(process.env[name])) || def)

export const VOYANTE_REVEAL_NAME = flag('VOYANTE_REVEAL_NAME', false) // annoncer aussi le NOM du joueur sondé
export const REVEAL_ROLES = flag('REVEAL_ROLES') // révéler le rôle des morts
export const DEAD_SILENCE = flag('DEAD_SILENCE') ? 'delete' : 'off' // supprimer les messages des morts (le bot doit être admin)
export const LOCK_NIGHT = flag('LOCK_NIGHT') // fermer le groupe la nuit (le bot doit être admin)

export const MIN_PLAYERS = Math.max(6, Number(process.env.LOUP_MIN_PLAYERS) || 6) // 6 minimum pour que tous les rôles existent
export const MAX_PLAYERS = 20
export const LOBBY_SECONDS = 120
export const READ_SECONDS = 25
export const NIGHT_STEP_SECONDS = 40
export const NIGHT_WOLF_SECONDS = 60
export const NIGHT_MIN_STEP = 12 // durée minimale d'une étape (on ne devine pas qui est vivant au temps de réponse)
export const HUNTER_SECONDS = 30
export const DAY_SECONDS = 120
export const VOTE_SECONDS = 60
export const SELF_DESTRUCT = Number(process.env.ROLE_SELF_DESTRUCT ?? 90) || 0 // la carte privée s'efface après N s (0 = jamais)

export const MAYOR = flag('MAYOR')
export const MAYOR_ELECTION_SECONDS = 60
export const MAYOR_TIE_SECONDS = 30
export const MAYOR_SUCCESSION_SECONDS = 25

export const RESUME_MAX_MINUTES = posInt('RESUME_MAX_MINUTES', 120)

// Groupes « Meute » et « Morts » : créés à la main (Telegram interdit aux bots d'en créer), reliés au groupe de jeu avec /loup meute et /loup morts
export const NECROMANCER = flag('NECROMANCER')
export const MENTALIST = flag('MENTALIST')
export const NECRO_MIN_PLAYERS = 8
export const MENTALIST_MIN_PLAYERS = 10
export const NIGHT_NECRO_SECONDS = 90
export const MENTALIST_EXTRA_SECONDS = 30

const rotation = Number.parseFloat(process.env.ROLE_ROTATION)
export const ROLE_ROTATION = Number.isFinite(rotation) ? Math.min(1, Math.max(0, rotation)) : 0.8
export const COMPOSITION_RANDOM = flag('COMPOSITION_RANDOM')

// XP gagnée à chaque partie : participation + victoire (+ bonus loup) + survie + mandat de maire (s'ajoute à celle de L'Imposteur)
export const XP = { game: 20, win: 25, wolfWin: 10, survive: 5, mayor: 5 }

// Surnoms : calculés sur les STYLE_WINDOW_GAMES dernières parties d'un joueur, à partir de STYLE_MIN_GAMES parties
export const STYLE_WINDOW_GAMES = posInt('STYLE_WINDOW_GAMES', 10, 3)
export const STYLE_MIN_GAMES = posInt('STYLE_MIN_GAMES', 4, 2)

// Revanche : relance avec les mêmes joueurs si la dernière partie date de moins de REVANCHE_MAX_MINUTES
export const REVANCHE_MAX_MINUTES = posInt('REVANCHE_MAX_MINUTES', 120)
export const REVANCHE_LOBBY_SECONDS = posInt('REVANCHE_LOBBY_SECONDS', 45, 5)
