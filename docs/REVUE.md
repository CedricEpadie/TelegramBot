# Revue de code (v2.5.2)

Revue de lecture du cœur du bot (fin de partie, scores, connexion, cycle de vie), après l'audit de sécurité (`docs/AUDIT.md`).

## Corrigé

| Gravité | Constat | Correction |
|---|---|---|
| Moyenne | `results` sans contrainte d'unicité : enregistrer deux fois la même partie (reprise, double déclenchement) doublait les points | Index unique `(group_jid, game_id, num)` (migration 9, doublons existants fusionnés) et `INSERT OR IGNORE` |
| Moyenne | Fin de partie : une seule annonce qui plante (défi, titre, style…) faisait disparaître **toutes** les autres | Chaque annonce est isolée (`safely`) : les autres, le bilan et les totaux restent |
| Moyenne | Connexion : si le démarrage d'une reconnexion échouait (réseau, fichiers de session), plus aucune nouvelle tentative : bot déconnecté jusqu'au redémarrage | Nouvel essai automatique, délai croissant (5 s à 60 s) |
| Faible | `seerJids` : variable globale partagée entre toutes les parties, protégée seulement par l'absence d'`await` | `resolveBets` renvoie `{ lines, jids }` : plus d'état partagé |
| Faible | `/groupe` recalculait toutes les statistiques du groupe pour chaque joueur (1 + N lectures complètes) | Un seul calcul, réutilisé |
| Faible | `recordGame` : horodatages de session écrits hors transaction | Dans la même transaction que les lignes |
| Faible | `resetScores` : deux listes de réglages recopiées (une version groupe, une version globale), déjà source d'oubli | Une seule liste, une seule transaction (tout ou rien) |

## Points forts constatés

- Découpage clair par phase (`game/phases/*`), minuteries centralisées (`lifecycle.js`) avec garde sur la phase, reprise après redémarrage.
- Ordre sûr à la fin de partie : la partie est retirée de la sauvegarde avant l'écriture des scores, donc une reprise ne la rejoue pas.
- Gestion d'erreur systématique autour des envois, des rendus et de chaque message reçu ; mode dégradé des images.
- Tests rapides, indépendants (chacun dans son processus, horloge virtuelle), couvrant les cas limites de chaque version.

## Restant (à surveiller, non bloquant)

1. **Coût des statistiques** : `groupStats` relit tout l'historique du groupe à chaque appel (deux fois par fin de partie, une fois par `/stats`, `/top`…). Sans effet jusqu'à plusieurs milliers de parties par groupe ; au-delà, mettre en cache par groupe (invalidé à chaque `recordGame`).
2. **Fonctions longues** : `profileSvg` (158 lignes) et `startConnection` (93) gagneraient à être découpées en sections.
3. **Texte** : les messages du bot sont écrits dans le code (français) ; une traduction demanderait de les extraire.
