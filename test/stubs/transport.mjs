// Faux transport Telegram : enregistre tout ce que le bot envoie ({ jid, content }) et les réponses aux boutons.
// (La vraie passerelle, src/telegram/transport.js, est testée à part dans telegram.test.mjs.)
let n = 0
export const createTransport = () => {
  const sock = {
    sent: [],
    answers: [], // réponses aux appuis de boutons : { id, text, alert }
    failFor: new Set(),
    async sendMessage(jid, content) {
      if (sock.failFor.has(jid)) throw Object.assign(new Error('not-acceptable ' + jid), jid.endsWith('@u.tg') ? { error_code: 403, description: 'Forbidden: bot was blocked by the user' } : {})
      globalThis.__onSend?.(jid, content) // (outils de contrôle visuel : accès aux images brutes)
      const rec = { jid, content: JSON.parse(JSON.stringify(content, (k, v) => (v && v.type === 'Buffer' ? Buffer.from(v.data).toString() : v))) }
      sock.sent.push(rec)
      return { key: { id: ++n, remoteJid: jid, fromMe: true }, messageTimestamp: 1700000000 }
    },
    async typing() {},
    async answerCallback(id, text = '', alert = false) {
      sock.answers.push({ id, text, alert })
    },
    async setCommands() {},
  }
  globalThis.__sock = sock
  return sock
}
