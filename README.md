# 🎲 Bot Telegram — Jeux de groupe

Un seul bot, plusieurs jeux (voir `docs/ARCHITECTURE.md`) : **🕵️ L'Imposteur** (disponible) et **🐺 Loup-Garou** (disponible). `/jeux` liste les jeux ; une seule partie à la fois par groupe.

L'Imposteur : jeu
pour groupes Telegram : un mot secret, des indices, un débat, un vote. Chaque joueur reçoit son rôle **en message privé** du bot, et on vote en **mentionnant (@)** le suspect dans le groupe.

Mise en place complète, pas à pas (BotFather, groupe, identifiants) : **`docs/TELEGRAM.md`**.

## Démarrage rapide avec Docker (recommandé)

```bash
cp .env.example .env && nano .env      # TELEGRAM_BOT_TOKEN, ADMIN_IDS, STATE_KEY…
docker compose build
docker compose up -d
docker compose logs -f                 # attends « ✅ Bot connecté : @ton_bot »
```

Pas de QR code, pas de session à conserver : le bot se connecte avec son jeton. Seul le volume `data/` est précieux (scores, parties en cours).

| Commande | Effet |
|---|---|
| `docker compose logs -f` | journaux en direct |
| `docker compose ps` | état (`healthy` = connecté à Telegram) |
| `docker compose restart` | redémarrer (les parties en cours reprennent) |
| `docker compose down` | arrêter |

## Sans Docker (Node 22.13+ et pm2)

```bash
npm ci
cp .env.example .env && nano .env
npm run dev          # au premier plan ; Ctrl+C pour arrêter
npm start            # en arrière-plan avec pm2 (npm run logs, npm run restart)
```

## Ce qu'il faut savoir

- **Une seule instance** par jeton de bot (sinon Telegram répond « 409 » et les deux se gênent) : ne lance jamais Docker, pm2 et `npm run dev` ensemble.
- **Mode confidentialité des groupes** : dans @BotFather → *Bot Settings → Group Privacy → Turn off*, puis retire et remets le bot dans le groupe.
  Sans cela le bot ne voit pas les indices tapés par les joueurs (le bot le détecte et prévient les admins).
- **Chaque joueur doit écrire `/start` au bot une fois** (bouton « Démarrer » dans sa conversation avec lui) : Telegram interdit à un bot d'écrire le premier. Sinon, le groupe le signale et propose un bouton « 👁️ Voir mon rôle » de secours (fenêtre visible par lui seul) ; `/role` renvoie le rôle en privé. Les admins font de même pour recevoir les alertes.
- **Cadence** : Telegram limite à ~20 messages par minute et par groupe. Le bot s'impose 18 par minute et par groupe (`GROUP_MSGS_PER_MIN`),
  fusionne les messages et modifie un message plutôt que d'en envoyer un nouveau (compteur de votes). Une partie à 15 joueurs reste fluide ; beaucoup de groupes simultanés ralentissent chacun un peu.
- **Alertes** : les identifiants de `ADMIN_IDS` reçoivent un message privé au démarrage, au retour après une coupure, ou si quelque chose ne va pas.
- **Secret** : le jeton (`TELEGRAM_BOT_TOKEN`) donne le contrôle du bot. Il reste dans `.env` (jamais dans git ni dans une archive). Compromis ? @BotFather → `/revoke`.

## Équité : l'hébergeur peut-il voir les rôles ?

Le rôle part en message privé (jamais dans le groupe) et le mot secret est chiffré en base (AES-256-GCM, `STATE_KEY`). Celui qui héberge le bot peut en théorie lire la mémoire du processus : joue avec un hébergeur de confiance.

## Déroulement (6 phases avec décomptes)

1. **Salle d'attente** : rappels à 60 s, 30 s, 10 s ; démarrage immédiat si la salle est pleine.
2. **Distribution** : chaque joueur reçoit son rôle en **message privé** du bot ; le groupe signale ceux à qui le bot ne peut pas écrire et leur donne un bouton « Voir mon rôle » de secours.
3. **Indices** : ordre de passage annoncé, « C'est à @x » + « Ensuite : @y », décompte (20 / 10 / 5 s),
   chaque indice est annoncé aussitôt, les oublis sont signalés, récap à la fin de chaque tour.
   Règles : **un seul mot** (une phrase est refusée : « L'indice en un mot pas de phrase ! »), **pas son propre mot secret**,
   **pas l'indice déjà donné par un autre joueur**. Un indice refusé ne fait pas perdre de temps : le décompte continue.
4. **Débat** : **tableau des indices en image** (un joueur par ligne, un tour par colonne, éliminés barrés), rappels de temps.
5. **Vote** : on vote en **mentionnant (@)** le suspect, un seul @ par message (répondre à un message ne vote pas ; pas de vote pour soi ; le dernier vote compte) ; le compteur « n/m votes » se met à jour dans le message de vote, fin anticipée quand tout le monde a voté, dépouillement détaillé.
6. **Verdict** : dernière chance de l'imposteur avec décompte, révélation des mots, **points de la partie**, **classement de la session** et récap des indices.

### Format de la partie (choix du lanceur)

À l'ouverture, le bot pose la question dans le groupe ; le **lanceur** répond par un chiffre (ou `/imposteur format 1|2`) :

1. **Un seul imposteur** : un seul vote, la partie est jouée.
2. **Plusieurs imposteurs / manches** : à chaque manche (indices → débat → vote) le joueur le plus accusé est **éliminé** et son rôle révélé,
   jusqu'à ce qu'il reste **3 joueurs**. Dès **8 joueurs**, il y a **2 imposteurs**. Les civils gagnent s'ils démasquent tous les imposteurs
   (le dernier démasqué a sa dernière chance de deviner le mot) ; les imposteurs gagnent s'il reste 3 joueurs avec au moins un imposteur.
   Il faut au moins 4 joueurs, sinon on joue en un seul vote. Une égalité n'élimine personne : on passe à la manche suivante.

### Points

| Événement | Points |
|---|---|
| Un civil vote pour un imposteur (à chaque vote) | +1 |
| Victoire des civils (chaque civil) | +2 |
| Imposteur gagnant (chaque imposteur encore en jeu) | +3 |
| Imposteur démasqué qui devine le mot | +2 en plus |

Le bot affiche les points de chaque manche (format 2) et, à la fin, les points de la partie et le total de chaque participant.
Les scores sont **hebdomadaires** (voir v1.11) : `/top` = la semaine, `/top global` = depuis le début ; `/stats [@joueur]` = la semaine, `/stats global` = depuis le début.
Les barèmes sont dans `src/config.js` (`scoring`).

### Identité visuelle (une seule charte)
Toutes les images (cartes de rôle, tableau des indices, règles de `/regles`, graphique du dépouillement, bilan de fin de partie, `/imposteur etat`) sont dessinées avec `src/render/theme.js` (palette, police, largeur) et `src/render/kit.js` (titres, lignes, pastilles, barres, signature). Pour changer l'apparence de tout le jeu, modifier `theme.js`. Chaque image a un repli texte si `sharp` est absent ou si le rendu échoue (`sayVisual`).

### Pseudos et polices embarquées
Le dossier `fonts/` contient DejaVu Sans (police de la charte) et GNU Unifont (secours pour presque tout Unicode) : les pseudos en alphabets rares, en lettres décoratives, en emojis ou en CJK s'affichent même sur un serveur sans ces polices. Au démarrage, `render/svg.js` crée une configuration fontconfig privée qui ajoute ce dossier. `cleanName` (game/players.js) normalise les lettres décoratives (𝐃𝐄𝐍𝐄𝐌 → DENEM) et retire invisibles et accents empilés ; un pseudo vide devient son numéro.

### Vocabulaire singulier / pluriel
Les messages qui parlent de l'imposteur passent par `src/game/wording.js` (`ie`, `pl`, `count`, `voteQuestion`…) : avec 2 imposteurs on lit « les imposteurs », « Il reste encore *1 imposteur* », etc.

### Persistance et reprise après plantage

Tout est enregistré dans une base **SQLite** (`data/imposteur.db`) : scores et statistiques, réglages par groupe, et **l'état de la partie en cours**
à chaque changement de phase. Si le bot plante ou redémarre, il **reprend la partie** là où elle s'était arrêtée (avec le temps restant)
et le prévient dans le groupe ; une partie interrompue depuis plus de 2 h est abandonnée.

### Packs de mots (hors du code)

Les mots sont dans des fichiers JSON : `packs/*.json` (fournis : `base`, `foot`, `musique`, `anime`, `jeuxvideo`, `yaounde`, `douala`) et `data/packs/*.json` (tes ajouts).
Chaque pack contient des catégories de **paires de mots proches** :

```json
{ "name": "Foot ⚽", "description": "…", "categories": { "⚽ Joueurs": [["Messi", "Ronaldo"], ["Eto'o", "Drogba"]] } }
```

Dépose simplement un nouveau fichier `.json` dans `data/packs/` (ou `packs/`) et redémarre : le pack apparaît. Un fichier de `data/packs/` portant le même nom
qu'un pack fourni est **fusionné** avec lui. Un fichier invalide est ignoré (avec un avertissement dans les logs).
Le lanceur choisit les packs avec `/imposteur packs foot musique` (ou `tous`) ; le choix est mémorisé par groupe.

### Commandes admin

Réservées aux identifiants listés dans `ADMIN_IDS` (`.env`).

| Commande | Effet |
|---|---|
| `/imposteur ajouter [pack :] catégorie : mot1 / mot2` | ajoute une paire de mots (pack `perso` par défaut) |
| `/imposteur reset` puis `reset confirmer` | efface les **scores** du groupe (`reset tout confirmer` : tous les groupes) ; les mots ne sont jamais touchés |

`/imposteur etat` affiche à tout moment la phase, le temps restant et qui doit parler / voter.

## Commandes du jeu (dans un groupe)

| Commande | Effet |
|---|---|
| `/imposteur` | ouvre une partie (mode classique) |
| `/imposteur proche` | ouvre une partie en mode « mot proche » |
| `/imposteur mode classique\|proche` | change le mode avant le lancement (lanceur) |
| `/imposteur join` | rejoindre |
| `/imposteur go` | lancer (lanceur) |
| `/role` (ou `/mot`) | te renvoie ton rôle en privé |
| `/imposteur etat` | phase en cours, temps restant, joueurs |
| `/id` | affiche ton identifiant et celui du groupe (pour `.env`) |
| `/imposteur vote` | passer au vote (lanceur) |
| `/imposteur stop` | annuler (lanceur) |
| `/imposteur format 1\|2` | choisit le format (lanceur) : un seul vote, ou plusieurs manches |
| `/imposteur packs [id…\|tous]` | voir ou choisir les packs de mots |
| `/top` · `/top global` | classement de la semaine · depuis le début |
| `/stats [@joueur]` · `/stats global` | statistiques de la semaine · depuis le début |
| `/defis` | les trois défis de la semaine et ta progression |
| `/records` | le panthéon du groupe (records à vie) |
| `/saison` | classement de la saison en cours (4 semaines) |
| `/pari @joueur` · `/pari civils` · `/pari imposteur` | spectateur (qui ne joue pas) : parie sur l'imposteur, et/ou sur le camp gagnant, jusqu'au vote ; `/voyants` (`global`) : classement de ceux qui devinent le plus souvent |
| `/versus @joueur` · `/versus @a @b` | carte de duel (toi contre lui, ou deux joueurs) ; ajoute `semaine` pour les stats de la semaine |
| `/revanche` | relance une partie avec les mêmes joueurs (réservé à ceux de la dernière partie) |
| `/imposteur ajouter …` / `reset` | admin : ajouter des mots / effacer les scores |
| `/aide` | liste des commandes (texte) |
| `/regles` | carte des règles du jeu (image) |

Raccourcis : `/defis` `/join` `/go` `/role` `/etat` `/vote` `/stop` `/top` `/stats` `/id` `/aide` `/mode` `/format` `/packs`. Le menu des commandes de Telegram est rempli automatiquement.

Les réglages du jeu (durées, nombre de joueurs, barème des points, règles des manches) sont dans `src/config.js`.

## Architecture du code

`index.js` ne fait que démarrer le bot ; tout le code vit dans `src/`.

```
index.js                 point d'entrée (vérifie Node, ouvre la base, charge les packs, lance la connexion)
packs/*.json             packs de mots fournis
src/
├── config.js            .env + réglages (durées, joueurs, manches, barème des points, admins)
├── core/                utilitaires purs, anti-spam, droits admin
├── content/packs.js     chargement des packs JSON, ajout de mots
├── storage/             base SQLite : db.js (schéma, migrations), scores.js, games.js, settings.js
├── telegram/            tout ce qui touche à Telegram (grammY)
│   ├── connection.js      connexion (sondage long), reconnexion, reprise des parties
│   ├── messageHandler.js  message / bouton reçu → commande ou jeu
│   ├── messenger.js       say / sayImage / editMsg / deleteMsg / typing
│   ├── transport.js       appels à l'API (HTML, boutons, légendes, découpage)
│   ├── outbound.js        cadence d'envoi par discussion et globale, 429
│   ├── format.js          *gras* / _italique_ / @id → HTML Telegram
│   └── identity.js, names.js, groups.js
├── render/              images, toutes sur la même charte : theme.js (couleurs, police), kit.js (briques SVG), svg.js (SVG → JPEG + envoi avec repli texte),
│                        card.js (cartes de rôle), board.js (tableau), rules.js (règles), voteChart.js (dépouillement), summary.js (bilan), statusCard.js (/etat)
├── game/                le jeu lui-même, sans dépendance directe à Telegram
│   ├── modes/             un fichier par mode (classique, proche) + registre
│   ├── phases/            un fichier par phase (lobby → … → verdict)
│   ├── store.js           parties en cours
│   ├── lifecycle.js       minuteries de phase, fin de partie
│   ├── persistence.js     sauvegarde / chargement de l'état d'une partie
│   ├── resume.js          reprise des parties interrompues
│   ├── scoring.js         points (grand livre de la partie)
│   └── round.js, words.js, players.js, recap.js, phases-meta.js
└── commands/            une commande = un fichier + registre (index.js) + routeur
test/                    tests automatisés (faux Telegram, horloge virtuelle, base en mémoire)
```

Le déroulé d'une partie est : `lobby → distribution → clues → discussion → vote → verdict`.
Chaque phase démarre la suivante ; elle peut aussi écouter les messages du groupe (voir `game/phases/index.js`).

### Ajouter un mode de jeu
1. Copie `src/game/modes/classique.js` en `monmode.js` et adapte `id`, `aliases`, `label`, `secretFor`, `card`, `roleText`, `reveal`.
2. Ajoute-le à la liste `MODES` de `src/game/modes/index.js`.

Il est aussitôt disponible avec `/imposteur <alias>` et `/imposteur mode <alias>`, et apparaît dans l'aide s'il définit `helpLine`.

### Ajouter une commande
1. Copie un fichier de `src/commands/` (par ex. `top.js`) : `name`, `aliases`, `shortcut`, `groupOnly`, `run(ctx)`.
2. Ajoute-la à la liste `COMMANDS` de `src/commands/index.js`.

### Ajouter ou modifier une phase
Crée un fichier dans `src/game/phases/` (modèle : `discussion.js`), puis fais pointer la phase précédente vers lui.
Si la phase écoute les messages du groupe, déclare son gestionnaire dans `TEXT_HANDLERS` de `src/game/phases/index.js`.

### Autres points d'extension
- **Changer le barème, une durée ou une limite** : `src/config.js`.
- **Changer le schéma de la base** : ajoute une migration à la liste de `src/storage/db.js` (versionnée automatiquement).
- **Ajouter des mots** : un fichier JSON dans `packs/` ou `data/packs/`, ou la commande admin `ajouter`.

### Lisibilité des images
Les images sont pensées pour un écran de téléphone (affichées ~2,4 fois plus petites que leur largeur de 900 px) : aucun texte sous 22 px, titres 48 px, valeurs clés 28–34 px, contrastes élevés, couleurs sémantiques (rouge = imposteur/danger, vert = civils, or = indices/points, bleu = information). Le bilan ne détaille que les joueurs qui ont marqué ; les autres tiennent sur une ligne.

### Carte de profil (`/imposteur stats [@joueur]`)
Image à la charte (`render/profile.js`) : rang dans le groupe, parties / victoires / points, bilan en imposteur et en civil, série de victoires en cours et meilleure série, forme des 10 dernières parties. Tout est calculé depuis la table `results` (`playerStats`), sans changement de base. Texte complet si l'image est impossible. Alias : `/imposteur profil`.

### Nombre d'imposteurs
Format 1 : toujours 1. Format 2 : 1 imposteur, 2 dès 8 joueurs, 3 dès 12 (`config.rounds.twoImpostersFrom` / `threeImpostersFrom`).

### Aléatoire (`core/random.js`, `game/fairness.js`, `game/words.js`)
- **Source** : aléa cryptographique (`crypto.randomInt`), plus de `Math.random`. Les tests injectent une source déterministe (`setRandomSource`).
- **Imposteurs** : tirage pondéré selon l'historique en base (donc persistant). Poids selon le nombre de parties *jouées par ce joueur* depuis son dernier rôle d'imposteur : 0,4 (à sa dernière partie), 0,7, 1, 1,25, 1,5, 1,7, 1,8. Un joueur sans historique (nouveau venu) reste neutre (poids 1). Poids bornés : rapport max 4,5, personne n'est exclu ni assuré. Barème dans `fairness.js` (`WEIGHTS`).
- **Mots** : mémoire persistante des paires jouées (pas de répétition avant épuisement, même après redémarrage) ; on tire d'abord une catégorie (hors les 3 dernières), puis une paire ; mots vus dans les dernières parties évités ; mot des civils / de l'imposteur tiré à pile ou face.
- **Ordre de parole** : mélange complet, avec un premier orateur toujours différent de la partie précédente. L'envoi des cartes privées se fait aussi dans un ordre aléatoire.

### Classement en image (`/imposteur top`)
Podium à la charte (`render/ranking.js`) : 1er au centre sur la marche la plus haute, 2e à gauche, 3e à droite, puis les rangs suivants en liste (10 au plus) et le bloc « Session en cours » (5 au plus). Fonctionne dès 1 joueur classé. Texte complet avec @mentions si l'image est impossible.
## Tests

```bash
npm test
```

La suite (`test/`) fait tourner le vrai code du bot contre un **faux Telegram** (grammY remplacé par un stub) et une **horloge virtuelle** : une partie
entière de plusieurs minutes s'exécute en quelques secondes, sans réseau. `test/telegram.test.mjs` teste séparément la vraie passerelle
(HTML, boutons, légendes, découpage, 429), la cadence d'envoi, les rôles en privé et le vote par mention. Définis `TEST_VERBOSE=1` pour voir les logs.
`npm run loadtest` simule plusieurs groupes en même temps avec un vrai rendu d'images.

## Historique

- **v4.2.0** : Loup-Garou **tout en image** (cartes de Wolf portées sur Telegram, texte en secours) ; **joueurs joignables** vérifiés dès l'inscription ; **lanceur `/jeux` à boutons** ; **prestige et classement généraux communs** à tous les jeux. Aucune migration.
- **v4.1.0** : cartes de rôle **en image** en privé (les deux jeux) ; Loup-Garou : **surnoms**, **titres**, bête noire/cible, **revanche** (`/loup revanche`), **paris des spectateurs** (`/loup parier @x`, `/loup voyants`). Migration 11 de la base (automatique).
- **v4.0.0 — Loup-Garou** : portage de Wolf sur le socle. Rôles et actions de nuit **par boutons en privé**, vote du jour **par @mention** (ou `/loup vote 3`), maire, chasseur public, nécromancien et mentaliste, groupe fermé la nuit et messages des morts supprimés (bot admin), **Meute** et **Morts** = groupes créés à la main, reliés avec `/loup meute <id>` / `/loup morts <id>`, reprise après redémarrage. **XP globale** : un seul niveau pour tous les jeux, `/general` (classement tous jeux), `/loup top`, `/loup stats`. Non repris de Wolf : cartes d’annonce en images, versus, records, rivalités mises en scène.
- **v3.2.0 — socle « jeux »** : registre des jeux, `/jeux`, une partie à la fois par groupe, raccourcis qui visent la partie en cours ; L'Imposteur est branché dessus, Loup-Garou annoncé « bientôt ».
- **v3.1.0** : retour aux rôles en message privé et au vote par @mention (les boutons seuls étaient souvent manqués).
- **v3.0.0 — passage à Telegram** : plus de WhatsApp (ni QR code, ni numéro, ni risque de bannissement du numéro). Rôles en message privé (bouton de secours), vote par @mention,
  cadence d'envoi adaptée aux limites de Telegram, identifiants Telegram (`ADMIN_IDS`, `ALLOWED_GROUPS`, `/id`). Les anciens scores (liés à des numéros WhatsApp) ne sont pas repris.
- **v1.0 à v2.6** : versions WhatsApp (saisons, niveaux, prestige, paris, duels, défis, packs de mots, reprise après plantage…). Les fonctionnalités de jeu sont conservées.
