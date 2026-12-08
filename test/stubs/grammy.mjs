// Faux grammY : aucun réseau. Le « bot » se déclare connecté et attend ; les messages entrants sont injectés par les tests.
export class InputFile {
  constructor(data, filename) {
    this.data = data
    this.filename = filename
  }
}
export class HttpError extends Error {}
export class GrammyError extends Error {}
export class Bot {
  constructor(token) {
    this.token = token
    this.api = { config: { use() {} }, async setMyCommands() {} }
    this.botInfo = { id: 1, is_bot: true, username: 'imposteur_test_bot', can_read_all_group_messages: true }
  }
  on() {}
  catch() {}
  async start() {
    // Jamais « connecté » : comme avant, les tests déclenchent eux-mêmes reprises et annonces (resumeGames, announceUpdates…)
    await new Promise(() => {})
  }
  async stop() {}
}
