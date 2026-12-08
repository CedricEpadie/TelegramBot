// Réglages persistants par groupe (clé / valeur texte).
import { getDb } from './db.js'

export const getSetting = (group, key, fallback = null) => {
  const row = getDb().prepare('SELECT value FROM settings WHERE group_jid = ? AND key = ?').get(group, key)
  return row ? row.value : fallback
}

export const setSetting = (group, key, value) => {
  getDb()
    .prepare('INSERT INTO settings (group_jid, key, value) VALUES (?, ?, ?) ON CONFLICT (group_jid, key) DO UPDATE SET value = excluded.value')
    .run(group, key, String(value))
}

// Discussions où le bot est présent. Telegram ne permet pas de lister les groupes d'un bot : on retient chaque groupe où il a
// parlé ou été ajouté (réglage « chat_present »), et on l'oublie quand le bot en est retiré.
export const markChat = (jid, present) => {
  if (present) setSetting(jid, 'chat_present', '1')
  else getDb().prepare("DELETE FROM settings WHERE group_jid = ? AND key = 'chat_present'").run(jid)
}
export const presentChats = () =>
  getDb().prepare("SELECT group_jid AS g FROM settings WHERE key = 'chat_present'").all().map((r) => r.g)
