// Erreurs du module « Prévisionnel » : un code stable pour le programme, une phrase claire pour la personne.
export class ErreurPrevisionnel extends Error {
  constructor(code, message, details) { super(message); this.name = 'ErreurPrevisionnel'; this.code = code; if (details) this.details = details; }
}
