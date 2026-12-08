import { config } from '../config.js'

// Admin du bot : un identifiant Telegram listé dans ADMIN_IDS (.env) — la commande /id donne le sien
export const isAdmin = (me) => !!me.fromMe || config.admins.some((n) => me.ids.has(n))
