# Mise en place Telegram (10 minutes)

## 1. Créer le bot
1. Dans Telegram, ouvre **@BotFather** → `/newbot` → choisis un nom puis un identifiant finissant par `bot`.
2. BotFather te donne un **jeton** (`123456:ABC…`). Mets-le dans `.env` : `TELEGRAM_BOT_TOKEN=…`. C'est un secret : ne le publie jamais (git, capture d'écran, groupe).
3. **Indispensable** : @BotFather → `/mybots` → ton bot → *Bot Settings* → *Group Privacy* → **Turn off**. Sans cela, le bot ne voit pas les indices tapés dans le groupe.
4. Facultatif : `/setjoingroups` (qui peut ajouter le bot), `/setuserpic` (photo).

## 2. L'ajouter au groupe
Ajoute le bot au groupe (si tu as changé la confidentialité après coup, retire-le puis remets-le). Il n'a pas besoin d'être administrateur.
Pour que les messages fusionnés et les boutons restent propres, laisse les membres écrire librement.

## 3. Identifiants (`.env`)
- Dans le groupe, tape `/id` : le bot donne **ton identifiant** et **celui du groupe** (nombre négatif).
- `ADMIN_IDS=ton_id` : ajout de mots, remise à zéro des scores, alertes privées. Chaque admin écrit une fois `/start` au bot en privé (sinon Telegram interdit au bot de lui écrire).
- `ALLOWED_GROUPS=-100…` (facultatif) : le bot ignore tous les autres groupes.

## 4. Lancer
`docker compose up -d --build` puis `docker compose logs -f` : attends « ✅ Bot connecté ». Dans le groupe : `/imposteur`.

## 5. Jouer
- **Une fois, avant la première partie** : chaque joueur ouvre le bot (lien dans le message du groupe, ou recherche son nom) et appuie sur **Démarrer**. Sans cela Telegram interdit au bot de lui écrire en privé.
- Les joueurs tapent `/join`, le lanceur `/go`. Chacun reçoit son rôle en message privé (`/role` le renvoie).
- Si le bot ne peut pas écrire à quelqu'un, le groupe le dit et affiche un bouton **« 👁️ Voir mon rôle »** de secours : le rôle s'affiche pour lui seul.
- Pendant les indices, on écrit un mot dans le groupe quand c'est son tour. Au vote, on **mentionne (@)** son suspect : un seul @ par message, le dernier vote compte.

## Limites à connaître
- Telegram accepte ~20 messages par minute et par groupe : le bot s'en tient à 18 (`GROUP_MSGS_PER_MIN`) et peut donc être un peu plus lent avec 15 joueurs.
- Mentions : une personne sans pseudo est mentionnée par son nom ; si le bot ne connaît pas encore un `@pseudo`, il l'apprend dès que la personne écrit dans le groupe (ou utilise la réponse à son message).
- Le bot ne peut pas lister ses groupes : il retient ceux où il a été ajouté ou où quelqu'un a écrit depuis son démarrage.
- Un groupe converti en supergroupe change d'identifiant : mets à jour `ALLOWED_GROUPS` si tu l'utilises.
- Vérifie la mise en place avec `/id` puis une partie à 3 joueurs.
