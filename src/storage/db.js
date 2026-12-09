// Base SQLite (module intégré à Node : node:sqlite, Node ≥ 22.13).
// Ouverte au premier usage ; le schéma est créé / mis à jour automatiquement.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { config } from '../config.js'

// Chaque entrée = une migration (numéro de version = position + 1)
const MIGRATIONS = [
  `
  CREATE TABLE games (            -- parties en cours (reprise après plantage)
    key     TEXT PRIMARY KEY,     -- jid du groupe
    state   TEXT NOT NULL,        -- JSON
    updated INTEGER NOT NULL
  );
  CREATE TABLE results (          -- une ligne par joueur et par partie terminée
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id   TEXT NOT NULL,
    group_jid TEXT NOT NULL,
    num       TEXT NOT NULL,
    jid       TEXT NOT NULL,
    name      TEXT,
    role      TEXT NOT NULL,      -- 'civil' | 'imposteur'
    won       INTEGER NOT NULL,   -- 1 si son camp a gagné
    points    INTEGER NOT NULL,
    ts        INTEGER NOT NULL
  );
  CREATE INDEX idx_results_group ON results (group_jid, ts);
  CREATE INDEX idx_results_num ON results (num);
  CREATE TABLE settings (         -- réglages par groupe (packs actifs, début de session…)
    group_jid TEXT NOT NULL,
    key       TEXT NOT NULL,
    value     TEXT NOT NULL,
    PRIMARY KEY (group_jid, key)
  );
  `,
  `
  -- v1.10 : comportement de chaque joueur dans la partie (surnoms et titres)
  ALTER TABLE results ADD COLUMN votes    INTEGER NOT NULL DEFAULT 0;  -- votes émis
  ALTER TABLE results ADD COLUMN right    INTEGER NOT NULL DEFAULT 0;  -- votes justes (civil → imposteur)
  ALTER TABLE results ADD COLUMN wrong    INTEGER NOT NULL DEFAULT 0;  -- votes injustes (civil → civil)
  ALTER TABLE results ADD COLUMN received INTEGER NOT NULL DEFAULT 0;  -- votes reçus (accusations subies)
  ALTER TABLE results ADD COLUMN abstain  INTEGER NOT NULL DEFAULT 0;  -- votes manqués
  ALTER TABLE results ADD COLUMN talk     INTEGER NOT NULL DEFAULT 0;  -- messages pendant le débat et le vote
  ALTER TABLE results ADD COLUMN clues    INTEGER NOT NULL DEFAULT 0;  -- indices donnés
  ALTER TABLE results ADD COLUMN missed   INTEGER NOT NULL DEFAULT 0;  -- indices manqués (temps écoulé)
  ALTER TABLE results ADD COLUMN stolen   INTEGER NOT NULL DEFAULT 0;  -- victoires volées en devinant le mot
  `,
  `
  -- v1.11 : style de jeu plus fin (surnoms) — longueur et rapidité des indices, alignement sur le groupe, sorties de partie
  ALTER TABLE results ADD COLUMN clen    INTEGER NOT NULL DEFAULT 0;  -- total de lettres des indices donnés
  ALTER TABLE results ADD COLUMN fast    INTEGER NOT NULL DEFAULT 0;  -- indices donnés en moins de 10 s
  ALTER TABLE results ADD COLUMN herd    INTEGER NOT NULL DEFAULT 0;  -- votes pour le joueur finalement désigné par le groupe
  ALTER TABLE results ADD COLUMN fell    INTEGER NOT NULL DEFAULT 0;  -- éliminé par un vote alors qu'il était civil
  ALTER TABLE results ADD COLUMN caught  INTEGER NOT NULL DEFAULT 0;  -- démasqué (éliminé par un vote) alors qu'il était imposteur
  ALTER TABLE results ADD COLUMN ejected INTEGER NOT NULL DEFAULT 0;  -- éjecté pour silence
  -- Version du suivi : 0 = avant la v1.10 (rien de mesuré), 1 = v1.10, 2 = v1.11. Les surnoms ne comparent que ce qui a été mesuré.
  ALTER TABLE results ADD COLUMN tracking INTEGER NOT NULL DEFAULT 0;
  UPDATE results SET tracking = 1 WHERE clues + missed > 0;
  `,
  `
  -- v1.12 : équilibre des paires de mots (tous groupes confondus) : combien de parties, qui a gagné
  CREATE TABLE pair_stats (
    pair      TEXT PRIMARY KEY,   -- empreinte de la paire (voir game/words.js, pairHash)
    games     INTEGER NOT NULL DEFAULT 0,
    imp_wins  INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  -- v1.13 : qui vote contre qui (rivalités, duels /versus). Un vote par ligne ; les abstentions ne sont pas enregistrées.
  CREATE TABLE accusations (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    group_jid TEXT NOT NULL,
    game_id   TEXT NOT NULL,
    voter     TEXT NOT NULL,
    target    TEXT NOT NULL,
    ts        INTEGER NOT NULL
  );
  CREATE INDEX idx_accusations_group ON accusations (group_jid, voter, target);
  CREATE INDEX idx_accusations_game ON accusations (game_id);
  `,
  `
  -- v1.14 : paris des spectateurs (membres qui ne jouent pas) sur l'identité de l'imposteur. hit = 1 si le suspect était imposteur.
  CREATE TABLE bets (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    group_jid TEXT NOT NULL,
    game_id   TEXT NOT NULL,
    num       TEXT NOT NULL,
    jid       TEXT NOT NULL,
    target    TEXT NOT NULL,
    hit       INTEGER NOT NULL,
    ts        INTEGER NOT NULL
  );
  CREATE INDEX idx_bets_group ON bets (group_jid, ts);
  `,
  `
  -- v1.15 : paris sur le camp gagnant (kind = 'camp', target = 'civils' | 'imposteur') en plus des paris sur un suspect (kind = 'imposteur')
  ALTER TABLE bets ADD COLUMN kind TEXT NOT NULL DEFAULT 'imposteur';
  `,
  `
  -- v2.1 : pack de mots de chaque partie (NULL pour les parties d'avant : elles ne comptent pas dans les spécialités)
  ALTER TABLE results ADD COLUMN pack TEXT;
  `,
  `
  -- v2.5.2 : une partie ne peut être enregistrée qu'une fois par joueur (un éventuel doublon ne compterait pas deux fois)
  DELETE FROM results WHERE id NOT IN (SELECT MIN(id) FROM results GROUP BY group_jid, game_id, num);
  CREATE UNIQUE INDEX idx_results_game_player ON results (group_jid, game_id, num);
  `,
  `
  -- v3.3 : Loup-Garou (statistiques, mémoire des rôles, parties en cours)
  CREATE TABLE loup_results (     -- une ligne par joueur et par partie terminée
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id   TEXT NOT NULL,
    group_jid TEXT NOT NULL,
    num       TEXT NOT NULL,
    jid       TEXT NOT NULL,
    name      TEXT,
    role      TEXT NOT NULL,
    won       INTEGER NOT NULL,
    survived  INTEGER NOT NULL,
    mayor     INTEGER NOT NULL,
    xp        INTEGER NOT NULL,   -- XP gagnée (s'ajoute à celle des autres jeux)
    nights    INTEGER NOT NULL,
    players   INTEGER NOT NULL,
    ts        INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX idx_loup_results_game_player ON loup_results (group_jid, game_id, num);
  CREATE INDEX idx_loup_results_group ON loup_results (group_jid, ts);
  CREATE TABLE loup_role_history (
    id   INTEGER PRIMARY KEY AUTOINCREMENT,
    chat TEXT NOT NULL,
    num  TEXT NOT NULL,
    role TEXT NOT NULL
  );
  CREATE INDEX idx_loup_role_history ON loup_role_history (chat, num, id);
  CREATE TABLE loup_saves (
    key      TEXT PRIMARY KEY,
    saved_at INTEGER NOT NULL,
    data     TEXT NOT NULL
  );
  `,
  `
  -- v4.1 : Loup-Garou (surnoms, titres, revanche, paris des spectateurs)
  ALTER TABLE loup_results ADD COLUMN death_kind  TEXT;      -- 'vote' | 'night' | 'hunter' | 'witch'… (null : en vie)
  ALTER TABLE loup_results ADD COLUMN death_night INTEGER;
  ALTER TABLE loup_results ADD COLUMN messages    INTEGER;   -- messages écrits pendant les débats
  CREATE TABLE loup_votes (        -- votes du village (dernier vote de chacun, par jour)
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id     TEXT NOT NULL,
    group_jid   TEXT NOT NULL,
    night       INTEGER NOT NULL,
    voter       TEXT NOT NULL,
    target      TEXT NOT NULL,
    voter_role  TEXT,
    target_role TEXT,
    ts          INTEGER NOT NULL
  );
  CREATE INDEX idx_loup_votes_group ON loup_votes (group_jid, voter);
  CREATE INDEX idx_loup_votes_target ON loup_votes (group_jid, target);
  CREATE TABLE loup_bets (         -- paris des spectateurs : « ce joueur est un loup »
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id     TEXT NOT NULL,
    group_jid   TEXT NOT NULL,
    num         TEXT NOT NULL,
    jid         TEXT NOT NULL,
    name        TEXT,
    target      TEXT NOT NULL,
    target_role TEXT,
    correct     INTEGER NOT NULL,
    ts          INTEGER NOT NULL
  );
  CREATE INDEX idx_loup_bets_group ON loup_bets (group_jid, ts);
  CREATE TABLE loup_roster (       -- dernière composition du groupe : sert à la revanche
    group_jid TEXT PRIMARY KEY,
    at        INTEGER NOT NULL,
    starter   TEXT,
    players   TEXT NOT NULL,
    wolves    TEXT NOT NULL
  );
  `,
]

let db = null

export const getDb = () => {
  if (db) return db
  const file = config.data.dbPath
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
  const current = db.prepare('PRAGMA user_version').get().user_version
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[v])
      db.exec(`PRAGMA user_version = ${v + 1}`)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return db
}

export const closeDb = () => {
  db?.close()
  db = null
}
