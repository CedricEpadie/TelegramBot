// 📖 Textes d'aide : règles, rôles, liste des commandes
import { P, MIN_PLAYERS, MAX_PLAYERS, COMPOSITION_RANDOM, VOYANTE_REVEAL_NAME, MAYOR, NECROMANCER, MENTALIST, NECRO_MIN_PLAYERS, MENTALIST_MIN_PLAYERS } from './config.js'
import { ROLES, ROLE_ORDER, compoText } from './roles.js'

export const RULES = () =>
  `📖 *RÈGLES DU LOUP-GAROU*\n\n` +
  `🏡 *Village* : démasquer et éliminer tous les loups.\n🐺 *Loups-Garous* : devenir aussi nombreux que les autres joueurs.\n\n` +
  `🌙 *La nuit* (le groupe est fermé si je suis admin) : le Garde protège, la Voyante sonde, les Loups choisissent une victime, puis la Sorcière agit. Tout se passe par *boutons en message privé*.\n` +
  `☀️ *Le jour* : j'annonce les morts${''} (et leur rôle), le village débat puis vote *en mentionnant (@)* le suspect. Le plus voté est éliminé (${MAYOR ? 'égalité = le maire tranche' : 'égalité = personne'}).\n` +
  (MAYOR ? `👑 *Le maire* est élu au jour 1 : sa voix compte double, il tranche les égalités et désigne son successeur s'il meurt.\n` : '') +
  `\n🛡️ Le Garde ne peut pas protéger deux nuits de suite la même personne.\n` +
  `🧙‍♀️ La Sorcière a 1 potion de vie et 1 potion de mort, une seule potion par nuit.\n` +
  `🏹 Le Chasseur emporte un joueur dans sa mort : il désigne sa cible *dans le groupe* (numéro ou @).\n` +
  `🔮 La Voyante est bavarde : le rôle qu'elle découvre est annoncé à tous${VOYANTE_REVEAL_NAME ? ' avec le nom du joueur' : ' (sans le nom du joueur)'}.\n` +
  (NECROMANCER ? `👻 Le Nécromancien (dès ${NECRO_MIN_PLAYERS} joueurs) interroge les morts dans le groupe des morts.\n` : '') +
  (MENTALIST ? `🎩 Le Mentaliste (dès ${MENTALIST_MIN_PLAYERS} joueurs) reçoit des prémonitions vagues pendant le vote.\n` : '') +
  `💀 Les morts ne parlent plus dans le groupe : leurs messages sont supprimés (je dois être admin).\n\n` +
  `👥 ${MIN_PLAYERS} à ${MAX_PLAYERS} joueurs • *${P}loup roles* pour la composition.`

export const ROLES_TEXT = () => {
  const lines = ROLE_ORDER.map((r) => `${ROLES[r].emoji} *${ROLES[r].label}* — ${ROLES[r].short}`).join('\n')
  const table = []
  for (let n = MIN_PLAYERS; n <= Math.min(MAX_PLAYERS, MIN_PLAYERS + 6); n++) table.push(`• ${n} joueurs : ${compoText(n)}`)
  return `🎭 *RÔLES DISPONIBLES*\n\n${lines}\n\n📊 *Composition type*\n${table.join('\n')}\n• …au-delà : 1 loup de plus tous les 3 joueurs${COMPOSITION_RANDOM ? '\n\n🎲 Chaque partie est tirée au sort : ±1 loup dès 10 joueurs, un rôle peut manquer ou être remplacé par un invité.' : ''}`
}

export const HELP = () =>
  `🐺 *LOUP-GAROU — commandes*\n\n` +
  `*${P}loup* — ouvrir une partie\n*${P}loup join* — rejoindre • *quitter* — sortir de la salle\n*${P}loup go* — lancer (lanceur)\n*${P}loup stop* — annuler (lanceur)\n` +
  `*${P}loup role* — renvoyer mon rôle en privé\n*${P}loup roles* — rôles et composition\n*${P}loup regles* — règles\n` +
  `*${P}loup etat* — état de la partie • *vivants* — joueurs en vie\n*${P}loup vote 3* — voter par numéro (sinon : mentionne @ le suspect) ; *vote moi* à l'élection du maire\n` +
  `*${P}loup passer* — passer le débat (lanceur)\n*${P}loup top* — classement (*top semaine*, *top loup*, *top villageois*)\n*${P}loup stats* — mes statistiques (ou *stats @x*)\n` +
  `*${P}loup revanche* — rejouer avec les mêmes joueurs (d'autres loups)\n*${P}loup parier @x* — spectateur : désigne un loup • *${P}loup voyants* — le classement des voyants\n*${P}general* — classement général, tous jeux confondus\n\n` +
  `🔗 *Groupes annexes (facultatif)* : crée à la main un groupe « Meute » et un groupe « Morts », ajoute-moi comme *administrateur* (inviter + bannir), puis tape dans chacun *${P}loup meute <id du groupe de jeu>* ou *${P}loup morts <id>* (l'id : *${P}id* dans le groupe de jeu).`
