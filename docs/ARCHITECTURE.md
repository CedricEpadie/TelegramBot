# Architecture : un bot, plusieurs jeux

Le bot est une **plateforme de jeux** pour groupes Telegram. Les jeux se branchent sur un socle commun.

```
src/
├── telegram/    connexion, réception, envoi, cadence, mise en forme (commun à tous les jeux)
├── hub/         registre des jeux, commandes du bot (/jeux, /id, /start), menu Telegram
├── games/       un dossier par jeu : <id>/index.js déclare le jeu au registre
│   ├── imposteur/   (le code historique du jeu est encore dans src/game, src/commands, src/render… : il y sera rangé)
│   └── loup/        Loup-Garou (config, roles, night, day, deaths, sideGroups, saves, stats, commands, handlers…)
├── storage/, core/, render/   base SQLite, utilitaires, kit d'images (partagés)
```

## Règles du socle
- **Une seule partie à la fois par groupe**, tous jeux confondus (`otherActiveGame`). Ouvrir un jeu quand un autre tourne est refusé poliment.
- **`/<jeu> …`** (`/imposteur go`) vise ce jeu. **Les raccourcis** (`/go`, `/join`, `/stop`, `/top`…) visent la partie en cours du groupe ; sans partie, le **dernier jeu joué** (réglage `last_game`) ; sinon le premier jeu qui connaît ce raccourci.
- **`/jeux`** liste les jeux et la partie en cours ; **`/id`** et **`/start`** sont des commandes du bot (pas d'un jeu). `/start` laisse chaque jeu répondre (`onStart`, ex. renvoi du rôle).
- Le menu des commandes de Telegram est construit depuis le registre.

## Ajouter un jeu
1. Créer `src/games/<id>/index.js` qui appelle `registerGame({...})` (champs détaillés en tête de `src/hub/registry.js`) : `id`, `name`, `words`, `getGame(chat)`, `subcommands`, `shortcuts`, `open`, `isOpenWord`, `menu`.
2. L'importer dans `src/games/index.js`.
3. Respecter les règles : une partie par groupe (`getGame`), reprise après redémarrage (états sauvegardés par `storage/games.js`), envois via `telegram/messenger.js` (cadence et limites Telegram gérées pour tous).
4. Tester le contrat comme dans `test/hub.test.mjs` (un faux jeu y sert d'exemple).

## Profil des joueurs (réalisé)
Un **niveau / XP / prestige global** par joueur, alimenté par tous les jeux, et des **statistiques et classements par jeu**. Chaque jeu garde ses statistiques ; l'XP des jeux autres que L'Imposteur est exposée par `profiles(chat)` (registre) et s'ajoute au niveau via `xpOther` (`groupStats` → `levelOf`). `/general` : classement tous jeux. `groupStats` crée aussi un profil (sans historique d'Imposteur) pour tout joueur présent dans `profiles(chat)` d'un autre jeu : le prestige (`/prestige`, commande du socle), le classement général et le titre « Légende » valent donc pour les joueurs d'un seul jeu. Hooks de jeu : `roster(chat)` (inscrits d'une salle d'attente : `src/hub/reach.js` vérifie qu'ils ont démarré le bot et prévient le groupe), le lanceur `/jeux` (`src/hub/launcher.js`, boutons `j:<id>` → `open`), `prefix`/`onButton`, `onText`, `onPrivateText`, `playsIn`, `ignoresChat`, `resume`, `profiles` (voir `src/hub/registry.js`).

## Loup-Garou : choix d'adaptation à Telegram (réalisé en v4.0.0)
- Un bot Telegram ne peut pas créer de groupe : la **Meute** (loups) et le **groupe des Morts** (nécromancien) sont deux **groupes créés à la main**, où le bot est administrateur, et dont les joueurs sont invités par lien à chaque partie.
- **Actions de nuit** (garde, voyante, loups, sorcière) : **boutons dans la conversation privée** avec le bot.
- Le bot doit être **administrateur** du groupe de jeu pour fermer le groupe la nuit (permissions) et supprimer les messages des morts.

## Images du Loup-Garou (v4.2.0)
`src/games/loup/cards/` : cartes SVG portées de WhatsApp (règles, rôles, composition, rôle, listes de choix, récap, podium, stats), rendues par `svgToJpeg` (`src/render/svg.js`). `assets/` : images des rôles et polices d'emoji. Envoi : `sendImage` / `sendPrivateImage` (`games/loup/io.js`) — image + légende courte, boutons sous l'image, **texte de secours** si le rendu est impossible. Une carte image se modifie par sa légende (`captionEdit` dans le transport).
