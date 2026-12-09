// Rendu SVG → JPEG (sharp), et envoi d’une image avec repli texte.
// Les SVG eux-mêmes sont construits avec la charte (theme.js + kit.js).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { say, sayImage, deleteMsg } from '../telegram/messenger.js'
import { config } from '../config.js'
import { makeLimiter } from '../core/limiter.js'
import * as health from './health.js'

// Polices embarquées (dossier fonts/) : DejaVu Sans + GNU Unifont en secours, pour que n’importe quel pseudo
// (alphabets rares, symboles, emojis…) s’affiche, quelles que soient les polices installées sur le serveur.
// On crée une configuration fontconfig privée qui ajoute ce dossier aux polices du système.
const FONT_DIR = fileURLToPath(new URL('../../fonts/', import.meta.url))
const setupFonts = () => {
  if (process.env.FONTCONFIG_FILE || !fs.existsSync(FONT_DIR)) return
  try {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'imposteur-fonts-')) // dossier privé (droits 700), pas de nom prévisible dans /tmp
    const conf = path.join(work, 'fonts.conf')
    fs.writeFileSync(
      conf,
      `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n` +
        `  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>\n` +
        `  <dir>${FONT_DIR}</dir>\n` +
        `  <cachedir>${path.join(work, 'cache')}</cachedir>\n</fontconfig>\n`
    )
    process.env.FONTCONFIG_FILE = conf
  } catch (e) {
    console.warn('[imposteur] polices embarquées non activées :', e.message)
  }
}
setupFonts() // avant le chargement de sharp

let sharp = null
try {
  sharp = (await import('sharp')).default
} catch (e) {
  console.warn('[imposteur] sharp indisponible :', e.message)
}

export const canRender = () => !!sharp

// Au plus `render.concurrency` rendus en même temps : plusieurs groupes qui jouent ensemble ne font pas exploser la mémoire
const renders = makeLimiter(config.render.concurrency)
export const renderStats = renders.stats
export const renderIdle = renders.idle
if (sharp && typeof sharp.cache === 'function') sharp.cache({ memory: 32, files: 0, items: 20 })

// Chaque rendu est suivi par render/health.js : en cas de pannes ou de surcharge, le bot passe seul en cartes texte
// (les appelants ont tous un repli texte et traitent l'erreur « mode dégradé » comme n'importe quel échec d'image).
export const svgToJpeg = async (svg) => {
  if (!sharp) throw new Error('le module « sharp » n’est pas installé')
  if (!health.allow({ waiting: renders.stats().waiting })) throw Object.assign(new Error('mode dégradé : cartes texte'), { degraded: true })
  const t0 = Date.now()
  try {
    const out = await renders.run(() => sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer())
    health.report(true, Date.now() - t0)
    return out
  } catch (e) {
    health.report(false, Date.now() - t0, { error: e.message })
    throw e
  }
}

// Envoie une carte en image dans une conversation (privée en général) ; repli en texte si l'image est impossible.
// Retourne le message envoyé (pour l'effacer plus tard : `destruct` secondes), ou null si rien n'a pu partir (le joueur n'a pas démarré le bot).
export const sendCard = async (chat, { svg, caption, fallback, destruct = 0 }) => {
  let sent = null
  if (canRender()) {
    try {
      sent = await sayImage(chat, await svgToJpeg(typeof svg === 'function' ? svg() : svg), caption)
    } catch (e) {
      if (!e.degraded) console.warn('[bot] carte en image impossible, repli en texte :', e.message)
    }
  }
  if (!sent) sent = await say(chat, fallback ?? caption)
  if (sent && destruct > 0) setTimeout(() => deleteMsg(chat, sent).catch(() => {}), destruct * 1000).unref?.()
  return sent
}

// Envoie une image avec légende. Si l’image est impossible (sharp absent, erreur de rendu, envoi refusé),
// envoie `fallback` (le contenu complet en texte) à la place. Retourne { image } : true si l’image est partie. `svg` est un SVG ou une fonction qui le construit.
export const sayVisual = async (chat, { svg, caption, fallback, mentions = [], fallbackMentions = mentions }) => {
  if (canRender()) {
    try {
      const image = await svgToJpeg(typeof svg === 'function' ? svg() : svg)
      const sent = await sayImage(chat, image, caption, mentions)
      if (sent) return { image: true, ok: true }
    } catch (e) {
      if (!e.degraded) console.warn('[imposteur] image impossible, repli en texte :', e.message)
    }
  }
  const sent = await say(chat, fallback ?? caption, fallbackMentions)
  return { image: false, ok: Boolean(sent) }
}
