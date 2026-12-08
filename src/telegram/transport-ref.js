// Référence partagée vers la passerelle Telegram courante (remplacée à chaque reconnexion).
let sock = null

export const setTransport = (s) => {
  sock = s
}

export const getTransport = () => sock
