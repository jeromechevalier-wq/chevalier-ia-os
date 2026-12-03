// Conversion dollar -> euro du banc d'essai (PR 7a). OpenRouter affiche ses prix en dollars ; la règle de Jérôme : jamais un prix en dollars seul.
// Décision de Jérôme du 03/12/2026 : taux FIXE, aucun appel à un service externe.

/** 1 dollar = 0,9 euro (décision de Jérôme du 03/12/2026). */
export const TAUX_DOLLAR_EN_EURO = 0.9;
export const TAUX_DOLLAR_EN_EURO_DATE = '2026-12-03';

/** Montant en dollars -> euros (nombre brut, non arrondi). */
export const dollarsEnEuros = (dollars) => (Number.isFinite(dollars) ? dollars * TAUX_DOLLAR_EN_EURO : null);

/** « environ 0,09 € (prix affiché en dollars, converti) » ; « – » si le coût est inconnu. */
export function texteEuros(dollars, decimales = 4) {
  const e = dollarsEnEuros(dollars);
  if (e === null) return '–';
  if (e > 0 && e < 0.0001) return 'moins de 0,0001 € (prix affiché en dollars, converti)';
  const montant = e >= 1 ? e.toFixed(2) : e.toFixed(decimales);
  return `environ ${montant.replace('.', ',')} € (prix affiché en dollars, converti)`;
}
