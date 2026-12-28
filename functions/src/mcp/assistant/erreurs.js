// Les erreurs de « /assistant » : une phrase en français, écrite par nous, qui dit quoi faire. Jamais le texte d'une panne de la base. N'importe rien.

/** Seule erreur dont le message est rendu à l'assistant. */
export class ErreurAssistant extends Error {
  constructor(message, code = 'refus') { super(message); this.name = 'ErreurAssistant'; this.code = code; }
}

export const MESSAGE_ERREUR_INCONNUE = 'La lecture n’a pas abouti. Réessaie dans un instant ; si cela continue, regarde à l’écran.';

/** Tout geste qui écrit : « à faire à l'écran », avec l'adresse de l'écran. `chemin` : écrit par nous (jamais un texte lu). */
export const aFaireALecran = (baseLien, chemin = '') => new ErreurAssistant(`Cette adresse lit seulement : ce geste est à faire à l’écran, ici : ${baseLien}/${chemin}`, 'a_l_ecran');
