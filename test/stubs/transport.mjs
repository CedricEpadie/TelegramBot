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
    // Opérations de groupe : tout est consigné dans `ops` ; `rights` et `members` se règlent dans les tests
    ops: [],
    rights: { admin: true, canDelete: true, canRestrict: true, canInvite: true },
    members: new Set(),
    statuses: new Map(), // « jid|utilisateur » → statut (administrator…)
    permissions: { can_send_messages: true, can_send_photos: true, can_send_polls: false },
    admin: {
      async canDm(jid) {
        return !sock.failFor.has(jid)
      },
      async getPermissions() {
        return { ...sock.permissions }
      },
      async setPermissions(jid, permissions) {
        sock.ops.push(['setPermissions', jid, permissions])
        if (!sock.rights) throw new Error('Forbidden: not enough rights')
      },
      async botRights() {
        return sock.rights
      },
      async kick(jid, user) {
        sock.ops.push(['kick', jid, user])
        sock.members.delete(`${jid}|${user}`)
      },
      async inviteLink(jid, name) {
        sock.ops.push(['inviteLink', jid, name])
        if (!sock.rights?.canInvite) throw new Error('Forbidden')
        return `https://t.me/+${Math.abs(Number(jid.split('@')[0]))}x${sock.ops.length}`
      },
      async memberStatus(jid, user) {
        return sock.statuses?.get(`${jid}|${user}`) ?? (sock.members.has(`${jid}|${user}`) ? 'member' : null)
      },
      async isMember(jid, user) {
        return sock.members.has(`${jid}|${user}`)
      },
    },
  }
  globalThis.__sock = sock
  return sock
}
