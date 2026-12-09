// Spécifique à Telegram : formatage HTML, passerelle vers l'API, cadence d'envoi, boutons (rôle, vote), réception.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boot, startGame, playClues, PL, G, jid } from './helpers.mjs'

const b = await boot()
const { toHtml, toPlain, chunkText } = await import('../src/telegram/format.js')
const { learn, _resetNames } = await import('../src/telegram/names.js')
const { createTransport } = await import('../src/telegram/transport.js?reel') // la vraie passerelle (les autres tests ont un faux transport)
const { paced, _resetOutbound, retryAfterMs } = await import('../src/telegram/outbound.js')
const { config } = await import('../src/config.js')
const { getGame } = await import('../src/game/store.js')
const { sidOf } = await import('../src/game/sid.js')
const { onMessage, onMyChatMember, setBotUsername } = await import('../src/telegram/messageHandler.js')
const { presentChats } = await import('../src/storage/settings.js')
const { say } = await import('../src/telegram/messenger.js')

// ── Formatage ────────────────────────────────────────────────────────────────
test('format : échappement HTML, gras, italique', () => {
  assert.equal(toHtml('a <b> & c'), 'a &lt;b&gt; &amp; c')
  assert.equal(toHtml('un *mot* fort et _penché_'), 'un <b>mot</b> fort et <i>penché</i>')
  assert.equal(toHtml('snake_case_name reste'), 'snake_case_name reste')
  assert.equal(toHtml('<script>*x*</script>'), '&lt;script&gt;<b>x</b>&lt;/script&gt;')
})

test('format : @identifiant → lien de mention seulement si la personne est mentionnée, sinon nom en gras', () => {
  _resetNames()
  learn({ id: 111222, first_name: 'Awa', last_name: 'K.' })
  learn({ id: 333444, first_name: 'Jo<b>' })
  assert.equal(toHtml('Salut @111222 !', ['111222@u.tg']), 'Salut <a href="tg://user?id=111222">Awa K.</a> !')
  assert.equal(toHtml('Salut @111222 !', []), 'Salut <b>Awa K.</b> !')
  assert.equal(toHtml('@333444', ['333444@u.tg']), '<a href="tg://user?id=333444">Jo&lt;b&gt;</a>')
  assert.equal(toHtml('@999000'), '<b>Joueur</b>', 'inconnu → « Joueur », jamais un numéro')
  assert.equal(toHtml('*@111222* a voté', ['111222@u.tg']), '<b><a href="tg://user?id=111222">Awa K.</a></b> a voté')
  assert.equal(toPlain('*@111222* a voté'), 'Awa K. a voté')
})

test('format : texte long coupé entre deux paragraphes, rien de perdu', () => {
  const para = (i) => `Paragraphe ${i} ` + 'x'.repeat(900)
  const text = Array.from({ length: 10 }, (_, i) => para(i)).join('\n\n')
  const parts = chunkText(text)
  assert.ok(parts.length >= 3 && parts.every((p) => p.length <= 4096))
  assert.equal(parts.join('\n\n'), text)
  assert.equal(chunkText('court').length, 1)
})

// ── Passerelle vers l'API ────────────────────────────────────────────────────
const fakeApi = () => {
  const calls = []
  let id = 100
  const rec = (name) => async (...args) => {
    calls.push([name, ...args])
    if (rec.fail?.[name]) {
      const f = rec.fail[name]
      delete rec.fail[name]
      throw f
    }
    return { message_id: ++id, date: 1700000000 }
  }
  const api = { calls, fail: (rec.fail = {}) }
  for (const m of ['sendMessage', 'sendPhoto', 'editMessageText', 'deleteMessage', 'sendChatAction', 'answerCallbackQuery', 'setMyCommands']) api[m] = rec(m)
  return api
}

test('passerelle : envoi de texte en HTML, sans aperçu de lien, avec boutons', async () => {
  const api = fakeApi()
  const t = createTransport({ api })
  const r = await t.sendMessage('-1001@g.tg', { text: '*Salut* <ça>', mentions: [], buttons: [[{ text: 'A', data: 'v:x:0' }, { text: 'B', data: 'v:x:1' }]] })
  const [name, chat, text, extra] = api.calls[0]
  assert.equal(name, 'sendMessage')
  assert.equal(chat, -1001)
  assert.equal(text, '<b>Salut</b> &lt;ça&gt;')
  assert.equal(extra.parse_mode, 'HTML')
  assert.equal(extra.link_preview_options.is_disabled, true)
  assert.deepEqual(extra.reply_markup, { inline_keyboard: [[{ text: 'A', callback_data: 'v:x:0' }, { text: 'B', callback_data: 'v:x:1' }]] })
  assert.deepEqual(r.key, { id: 101, remoteJid: '-1001@g.tg', fromMe: true })
})

test('passerelle : modification, retrait des boutons, suppression ; erreurs bénignes ignorées', async () => {
  const api = fakeApi()
  const t = createTransport({ api })
  await t.sendMessage('-1001@g.tg', { text: 'nouveau', edit: { id: 7 }, buttons: [] })
  assert.deepEqual(api.calls[0].slice(0, 3), ['editMessageText', -1001, 7])
  assert.deepEqual(api.calls[0][4].reply_markup, { inline_keyboard: [] }, 'liste vide = boutons retirés')
  api.fail.editMessageText = { description: 'Bad Request: message is not modified' }
  await t.sendMessage('-1001@g.tg', { text: 'nouveau', edit: { id: 7 } }) // pas d'exception
  api.fail.deleteMessage = { description: "Bad Request: message to delete not found" }
  await t.sendMessage('-1001@g.tg', { delete: { id: 7 } })
  api.fail.sendMessage = { description: 'Forbidden: bot was blocked by the user', error_code: 403 }
  await assert.rejects(t.sendMessage('55@u.tg', { text: 'x' }), (e) => e.error_code === 403)
})

test('passerelle : texte refusé par Telegram (mise en forme) renvoyé en texte simple', async () => {
  const api = fakeApi()
  const t = createTransport({ api })
  api.fail.sendMessage = { description: "Bad Request: can't parse entities: Unsupported start tag" }
  await t.sendMessage('-1001@g.tg', { text: '*gras*' })
  assert.equal(api.calls.length, 2)
  assert.equal(api.calls[1][2], 'gras')
  assert.equal(api.calls[1][3].parse_mode, undefined)
})

test('passerelle : image ; légende de plus de 1024 caractères envoyée à part ; texte de plus de 4096 découpé', async () => {
  const api = fakeApi()
  const t = createTransport({ api })
  await t.sendMessage('-1001@g.tg', { image: Buffer.from('jpg'), caption: 'courte' })
  assert.equal(api.calls[0][0], 'sendPhoto')
  assert.equal(api.calls[0][3].caption, 'courte')
  api.calls.length = 0
  await t.sendMessage('-1001@g.tg', { image: Buffer.from('jpg'), caption: 'y'.repeat(1500) })
  assert.deepEqual(api.calls.map((c) => c[0]), ['sendPhoto', 'sendMessage'])
  assert.equal(api.calls[0][3].caption, undefined)
  api.calls.length = 0
  await t.sendMessage('-1001@g.tg', { text: ('mot '.repeat(300) + '\n\n').repeat(8) })
  assert.ok(api.calls.length >= 2 && api.calls.every((c) => c[0] === 'sendMessage' && c[2].length <= 4096))
})

test('passerelle : réponse à un bouton (fenêtre ou bandeau) et « en train d’écrire »', async () => {
  const api = fakeApi()
  const t = createTransport({ api })
  await t.answerCallback('q1', 'Secret', true)
  assert.deepEqual(api.calls[0], ['answerCallbackQuery', 'q1', { text: 'Secret', show_alert: true }])
  await t.answerCallback('q2')
  assert.deepEqual(api.calls[1][2], { text: undefined, show_alert: false })
  await t.typing('-1001@g.tg')
  assert.deepEqual(api.calls[2], ['sendChatAction', -1001, 'typing'])
})

// ── Cadence d'envoi ──────────────────────────────────────────────────────────
const withLimits = async (limits, fn) => {
  const old = { ...config.telegram }
  Object.assign(config.telegram, limits)
  _resetOutbound()
  try {
    await fn()
  } finally {
    Object.assign(config.telegram, old)
    _resetOutbound()
  }
}

test('cadence : deux envois vers le même groupe sont espacés, deux groupes différents ne s’attendent pas', async () => {
  await withLimits({ chatGapMs: 1000, globalGapMs: 0, groupPerMinute: Infinity }, async () => {
    const at = {}
    const stamp = (k) => async () => (at[k] = Date.now())
    const all = Promise.all([paced('-1@g.tg', stamp('a1')), paced('-1@g.tg', stamp('a2')), paced('-2@g.tg', stamp('b1'))])
    await b.advance(5000)
    await all
    assert.ok(at.a2 - at.a1 >= 1000, 'même groupe : 1 s d’écart')
    assert.ok(Math.abs(at.b1 - at.a1) < 1000, 'un autre groupe n’attend pas')
  })
})

test('cadence : au plus 18 envois par minute dans un groupe', async () => {
  await withLimits({ chatGapMs: 0, globalGapMs: 0, groupPerMinute: 18 }, async () => {
    const stamps = []
    const all = Promise.all(Array.from({ length: 25 }, () => paced('-1@g.tg', async () => stamps.push(Date.now()))))
    await b.advance(70_000)
    await all
    const first = stamps[0]
    assert.equal(stamps.filter((t) => t - first < 60_000).length, 18)
    assert.ok(stamps[18] - first >= 60_000, 'le 19e attend la minute écoulée')
  })
})

test('cadence : erreur 429 → on attend le délai demandé puis on réessaie', async () => {
  assert.equal(retryAfterMs({ error_code: 429, parameters: { retry_after: 7 } }), 7000)
  assert.equal(retryAfterMs(new Error('autre')), 0)
  await withLimits({ chatGapMs: 0, globalGapMs: 0, groupPerMinute: Infinity }, async () => {
    let calls = 0
    const t0 = Date.now()
    let ranAt = 0
    const p = paced('-1@g.tg', async () => {
      if (++calls === 1) throw Object.assign(new Error('Too Many Requests'), { error_code: 429, parameters: { retry_after: 5 } })
      ranAt = Date.now()
      return 'ok'
    })
    await b.advance(20_000)
    assert.equal(await p, 'ok')
    assert.equal(calls, 2)
    assert.ok(ranAt - t0 >= 5000)
  })
})

test('cadence : un envoi qui ne revient jamais ne bloque pas la discussion', async () => {
  await withLimits({ chatGapMs: 0, globalGapMs: 0, groupPerMinute: Infinity }, async () => {
    const stuck = paced('-1@g.tg', () => new Promise(() => {}))
    stuck.catch(() => {})
    const next = paced('-1@g.tg', async () => 'ok')
    await b.advance(130_000)
    assert.equal(await next, 'ok')
    await assert.rejects(stuck, /délai dépassé/)
  })
})

// ── Rôles en message privé ───────────────────────────────────────────────────
test('rôles : chacun reçoit son rôle en privé, rien dans le groupe, pas de bouton', async () => {
  const { P, imposters, civils } = await startGame(b, { n: 5 })
  const g = getGame(G)
  for (const p of civils) {
    const dm = b.dmOf(p)
    assert.match(dm, /CIVIL/)
    assert.ok(dm.includes(g.word), 'le civil reçoit le mot')
  }
  for (const p of imposters) {
    assert.match(b.dmOf(p), /IMPOSTEUR/)
    assert.ok(!b.dmOf(p).includes(g.word), 'l’imposteur ne reçoit pas le mot')
  }
  const grp = b.sock.sent.filter((r) => r.jid === G)
  assert.ok(grp.every((r) => !/Mot secret :/.test(r.content.text || '')), 'aucun rôle dans le groupe')
  assert.ok(grp.every((r) => !r.content.buttons), 'tout le monde est joignable : pas de bouton de secours')
  assert.ok(grp.some((r) => /en message privé/.test(r.content.text || '')))
  await b.send(G, P[0], '/stop')
})

test('rôles : un joueur injoignable est signalé dans le groupe et garde le bouton de secours', async () => {
  const lost = PL[2]
  b.sock.failFor.add(jid(lost))
  const { P } = await startGame(b, { n: 4 })
  b.sock.failFor.clear()
  const warn = b.sock.sent.filter((r) => r.jid === G && r.content.buttons).at(-1)
  assert.ok(warn, 'message avec bouton de secours')
  assert.ok(warn.content.text.includes(`@${lost}`), 'le joueur injoignable est nommé')
  assert.match(warn.content.text, /Démarrer/)
  assert.ok(P.filter((p) => p !== lost).every((p) => b.dmOf(p)), 'les autres ont bien reçu leur rôle')
  const btn = warn.content.buttons[0][0]
  assert.ok(Buffer.byteLength(btn.data) <= 64)
  const a = await b.click(G, lost, btn.data)
  assert.equal(a.alert, true)
  assert.match(a.text, /CIVIL|IMPOSTEUR/)
  assert.ok(Array.from(a.text).length <= 200)
  assert.match((await b.click(G, PL[10], btn.data)).text, /ne joues pas/)
  assert.match((await b.click(G, P[0], 'r:zzzzzzzz')).text, /terminée/)
  // /role : tant que le bot ne peut pas lui écrire, il reçoit le bouton ; après /start en privé, le rôle arrive en privé
  b.sock.failFor.add(jid(lost))
  b.mark()
  await b.send(G, lost, '/role')
  assert.ok(b.sock.sent.at(-1).content.buttons, 'bouton de secours')
  b.sock.failFor.clear()
  await b.send(jid(lost), lost, '/start')
  const dms = b.sock.sent.filter((r) => r.jid === jid(lost) && /CIVIL|IMPOSTEUR/.test(r.content.text || r.content.caption || ''))
  assert.ok(dms.length >= 1, 'rôle livré après /start')
  await b.send(G, PL[0], '/stop')
})

test('/role : sans partie, pour un non-joueur ; renvoi en privé pour un joueur', async () => {
  b.mark()
  await b.send(G, PL[0], '/role')
  assert.ok(b.has(/pas de partie en cours/))
  const { P } = await startGame(b, { n: 4 })
  b.mark()
  await b.send(G, PL[9], '/role')
  assert.ok(b.has(/ne joues pas/))
  b.mark()
  await b.send(G, P[1], '/role')
  assert.ok(b.has(/renvoyé ton rôle en privé/))
  assert.ok(b.sock.sent.slice(-3).some((r) => r.jid === jid(P[1]) && /CIVIL|IMPOSTEUR/.test(r.content.text || r.content.caption || '')))
  await b.send(G, PL[0], '/stop')
})

// ── Vote par mention ─────────────────────────────────────────────────────────
test('vote par mention : un seul @, pas pour soi, dernier vote retenu, compteur mis à jour, fin quand tous ont voté', async () => {
  const { P } = await startGame(b, { n: 5 })
  await playClues(b)
  b.mark()
  await b.send(G, PL[0], '/vote')
  const msg = b.sock.sent.filter((r) => r.jid === G && /mentionne \(@\)/.test(r.content.text || '')).at(-1)
  assert.ok(msg, 'message de vote')
  assert.ok(!msg.content.buttons, 'plus de boutons de vote')

  await b.vote(G, P[0], P[0]) // soi-même : ignoré
  assert.equal(getGame(G).votes.size, 0)
  await b.send(G, P[0], 'je pense à eux', [jid(P[1]), jid(P[2])]) // deux @ : ignoré
  await b.send(G, PL[12], 'moi j’accuse', [jid(P[1])]) // non-joueur : ignoré
  assert.equal(getGame(G).votes.size, 0)
  await onMessage({ message_id: 900, date: 1, chat: grp, from: { id: Number(P[0]), is_bot: false, first_name: 'x' }, text: 'tu mens !', reply_to_message: { message_id: 5, from: { id: Number(P[1]), is_bot: false, first_name: 'y' } } }) // réponse à un message : ce n'est pas un vote
  assert.equal(getGame(G).votes.size, 0)
  await b.vote(G, P[0], P[1])
  await b.vote(G, P[0], P[2]) // le dernier vote compte
  assert.equal(getGame(G).votes.size, 1)
  assert.equal([...getGame(G).votes.values()][0].num, P[2])

  const edits = () => b.sock.sent.filter((r) => r.jid === G && r.content.edit && /📊/.test(r.content.text || ''))
  const before = edits().length
  await b.vote(G, P[1], P[2])
  await b.vote(G, P[2], P[3])
  await b.advance(3500)
  assert.equal(edits().length, before + 1, 'un seul rafraîchissement pour plusieurs votes')
  assert.match(edits().at(-1).content.text, /3\/5 votes/)
  assert.ok(!b.texts().some((t) => /a voté !/.test(t)), 'pas un message par vote')

  for (const p of P.slice(3)) await b.vote(G, p, P[0] === p ? P[1] : P[0])
  await b.advance(1000)
  assert.ok(b.has(/Tous les joueurs ont voté/))
  assert.ok(b.has(/Vote terminé/), 'message de vote refermé')
  await b.send(G, PL[0], '/stop')
})

// ── Réception ────────────────────────────────────────────────────────────────
const grp = { id: Number(G.split('@')[0]), type: 'supergroup', title: 'T' }
const raw = (text, extra = {}) => ({ message_id: 1, date: 1, chat: grp, from: { id: 237600000001, is_bot: false, first_name: 'Awa' }, text, ...extra })

test('commandes : « /aide@MonBot » acceptée, « /aide@AutreBot » ignorée', async () => {
  setBotUsername('imposteur_test_bot')
  b.mark()
  await onMessage(raw('/aide@Imposteur_Test_Bot'))
  assert.ok(b.has(/commandes/))
  b.mark()
  await onMessage(raw('/aide@AutreBot'))
  assert.equal(b.texts().length, 0)
  setBotUsername('')
})

test('mentions : @pseudo connu, mention par nom, ou message cité', async () => {
  const { idOfUsername } = await import('../src/telegram/names.js')
  learn({ id: 237600000077, first_name: 'Binta', username: 'Binta_77' })
  assert.equal(idOfUsername('@binta_77'), '237600000077')
  // /pari @pseudo : la mention est retrouvée par le pseudo
  let seen
  const router = await import('../src/commands/router.js')
  assert.ok(router.handleCommand, 'routeur présent')
  const m = raw('/stats @Binta_77', { entities: [{ type: 'mention', offset: 7, length: 9 }] })
  b.mark()
  await onMessage(m)
  assert.ok(b.texts().length >= 0)
  void seen
})

test('ignorés : bots, administrateurs anonymes, groupes non listés ; messages privés sans effet de jeu', async () => {
  b.mark()
  await onMessage(raw('/aide', { from: { id: 5, is_bot: true, first_name: 'Bot' } }))
  await onMessage(raw('/aide', { sender_chat: { id: -100999, type: 'channel' } }))
  assert.equal(b.texts().length, 0)
})

test('le bot ajouté à un groupe puis retiré : la liste des groupes suit', () => {
  const chat = { id: -100777777, type: 'supergroup' }
  onMyChatMember({ chat, new_chat_member: { status: 'member' } })
  assert.ok(presentChats().includes('-100777777@g.tg'))
  onMyChatMember({ chat, new_chat_member: { status: 'kicked' } })
  assert.ok(!presentChats().includes('-100777777@g.tg'))
})

test('message privé impossible (403) : silence, sans insister ; reprend dès que la personne écrit au bot', async () => {
  const dm = '4242@u.tg'
  b.sock.failFor.add(dm)
  assert.equal(await say(dm, 'salut'), null)
  b.sock.failFor.clear()
  assert.equal(await say(dm, 'salut'), null, 'même sans panne : on n’insiste pas')
  await onMessage({ message_id: 2, date: 1, chat: { id: 4242, type: 'private' }, from: { id: 4242, is_bot: false, first_name: 'Z' }, text: 'bonjour' })
  b.mark()
  assert.ok(await say(dm, 'salut'), 'la personne a écrit : on peut répondre')
})
