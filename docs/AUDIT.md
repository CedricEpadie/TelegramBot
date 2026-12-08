# Audit de sécurité et de qualité (v2.5.1)

Périmètre : code (`src/`, `scripts/`, `index.js`), dépendances, Docker, workflow GitHub, configuration. Méthode : revue manuelle
des points sensibles, `npm audit`, analyse statique ESLint, tests, rendu réel avec les nouvelles dépendances.

## Corrigé dans cette version

| Gravité | Constat | Correction |
|---|---|---|
| Haute | `sharp` 0.33.5 : failles connues dans libvips, libheif et **librsvg** (utilisé pour toutes les cartes) | Mise à jour vers 0.35.6 ; rendu identique vérifié (cartes, test de charge) |
| Moyenne | `pm2` (et ses dépendances `js-yaml`, `basic-ftp`, `proxy-agent`… : 7 vulnérabilités) installé dans l'image de production sans y servir | `pm2` passe en `devDependencies` : l'image Docker (`--omit=dev`) a **0 vulnérabilité** |
| Moyenne | Un inconnu peut ajouter le bot dans n'importe quel groupe, qui peut alors le solliciter | `ALLOWED_GROUPS` (optionnel) : groupes non listés ignorés, sans annonce |
| Moyenne | Messages sans limite de taille | Tronqués à 1 000 caractères avant tout traitement |
| Faible | Pseudos sans limite de longueur (base, messages, cartes) | Bornés à 40 caractères |
| Faible | Fichier fontconfig dans `/tmp` avec un nom prévisible | Dossier privé créé avec `mkdtemp` |
| Faible | Table des délais anti-spam sans nettoyage (fuite mémoire lente) | Nettoyage au-delà de 2 000 entrées |
| Faible | `uncaughtException` journalisée mais ignorée : un bot instable continuait indéfiniment | Plus de 5 en une minute : arrêt, redémarrage propre par Docker (parties reprises) |
| Faible | `npm rebuild sharp \|\| true` masquait les erreurs d'installation | Supprimé : une installation ratée arrête la construction |
| Faible | Conteneur sans durcissement | `no-new-privileges` et `cap_drop: ALL` |
| Faible | Aucun contrôle de l'identité du serveur lors du déploiement SSH | Paramètre `fingerprint` (secret optionnel `SSH_FINGERPRINT`) |
| Qualité | 9 imports inutilisés, aucune analyse statique | ESLint (`npm run lint`, 0 avertissement), exécuté dans le workflow avant les tests |

## Vérifié, sans problème

- **SQL** : requêtes paramétrées. Deux interpolations (`PRAGMA user_version`, `VACUUM INTO`) n'utilisent que des valeurs internes.
- **Exécution de code** : aucun `eval`, `new Function`, ni `child_process` dans le bot.
- **Fichiers** : nom de pack normalisé (pas de `../`), `restore` limité à `basename`, écritures atomiques.
- **Images** : tout texte venant d'un joueur est nettoyé puis échappé avant d'entrer dans un SVG (test d'injection).
- **Chiffrement** : AES-256-GCM, IV aléatoire par écriture, étiquette d'authentification vérifiée, clé en fichier `600`.
- **Droits** : commandes sensibles (`ajouter`, `reset`, `backup`) réservées aux admins ; `stop` réservé au lanceur.
- **Secrets** : aucun secret dans le dépôt ; `.env`, `data/` exclus de git, de Docker et des archives.
- **Docker** : utilisateur non-root, `tini`, sonde de santé, rotation des journaux, limite mémoire.
- **Workflow** : permissions minimales ; les `pull_request` n'ont accès à aucun secret ; le déploiement ne part que d'un push sur `master`.

## Restant (recommandations, non appliquées)

1. **`STATE_KEY`** : elle est dérivée par SHA-256 sans coût de dérivation. Utilise 64 caractères aléatoires (`openssl rand -hex 32`), pas une phrase.
2. **Chaîne d'approvisionnement** : l'image `node:22-bookworm-slim` et les actions GitHub (dont `appleboy/ssh-action`, qui manipule la clé SSH) sont référencées par étiquette, pas par empreinte/SHA. Les épingler est plus sûr (empreintes à relever sur le moment ; non vérifiables hors ligne).
3. **Données personnelles** : la base contient identifiants Telegram et pseudos ; les sauvegardes locales ne sont pas chiffrées. Sans `STATE_KEY`, la clé `.state-key` est dans le même volume que les sauvegardes.
4. **Système de fichiers du conteneur en lecture seule** (`read_only: true` + `tmpfs`) non activé : non testable sans Docker ici.
5. **Jeton Telegram** : il donne le contrôle du bot ; il ne vit que dans `.env` / les secrets du serveur. Révocation : @BotFather → `/revoke`.
6. **Limite de débit** : les délais par commande ne couvrent que les commandes qui fabriquent une image ; le reste est léger mais non limité.
7. **Tests** : la couche de connexion grammY (sondage long, reconnexion) n'est pas testée automatiquement (simulée).
