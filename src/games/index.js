// Liste des jeux du bot : importer un jeu l'enregistre. Pour en ajouter un : créer src/games/<id>/index.js et l'importer ici.
import './imposteur/index.js'
import './loup/index.js'
export { listGames, getGameDef } from '../hub/registry.js'
