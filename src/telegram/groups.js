// Groupes où le bot est présent : ceux où il a été vu ou ajouté (voir markChat), plus ceux qui ont déjà joué, moins les groupes
// non autorisés (ALLOWED_GROUPS). Sert aux annonces (mises à jour, saisons, semaines).
import { isGroupAllowed } from '../core/allowed.js'
import { presentChats } from '../storage/settings.js'
import { knownGroups } from '../storage/scores.js'

export const participatingGroups = async () => {
  try {
    return [...new Set([...presentChats(), ...knownGroups()])].filter((j) => j.endsWith('@g.tg') && isGroupAllowed(j))
  } catch (e) {
    console.warn('[imposteur] liste des groupes indisponible :', e.message)
    return []
  }
}
