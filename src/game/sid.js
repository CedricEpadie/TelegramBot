// Identifiant court d'une partie (callback_data des boutons Telegram : 64 octets au plus) : « <groupe>#1764000000000 » → « mhwk4o3c »
export const sidOf = (g) => Number(String(g.gameId).split('#').pop()).toString(36)
