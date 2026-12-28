// Les périodes en mots de « /assistant », calculées par le serveur à partir du jour à Paris. N'importe que les erreurs.
import { ErreurAssistant } from './erreurs.js';

export const PERIODES = Object.freeze(['ce_mois', 'mois_dernier', 'ce_trimestre', 'cette_annee', 'annee_derniere', '12_derniers_mois']);

const iso = (a, m, j) => new Date(Date.UTC(a, m, j)).toISOString().slice(0, 10); // m à partir de 0 ; j = 0 : dernier jour du mois d'avant

/** `mot` : un des PERIODES ou « AAAA-MM » ; `jour` : AAAA-MM-JJ à Paris. Rend { du, au }. */
export function bornes(mot, jour) {
  const [a, m1, j] = jour.split('-').map(Number);
  const m = m1 - 1;
  const mois = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(mot);
  if (mois) return { du: `${mot}-01`, au: iso(Number(mois[1]), Number(mois[2]), 0) };
  if (mot === 'ce_mois') return { du: iso(a, m, 1), au: iso(a, m + 1, 0) };
  if (mot === 'mois_dernier') return { du: iso(a, m - 1, 1), au: iso(a, m, 0) };
  if (mot === 'ce_trimestre') { const debut = m - (m % 3); return { du: iso(a, debut, 1), au: iso(a, debut + 3, 0) }; }
  if (mot === 'cette_annee') return { du: `${a}-01-01`, au: `${a}-12-31` };
  if (mot === 'annee_derniere') return { du: `${a - 1}-01-01`, au: `${a - 1}-12-31` };
  if (mot === '12_derniers_mois') {
    // Du lendemain du même jour un an plus tôt jusqu'à aujourd'hui (un 29 février compte comme le 28).
    const dernier = new Date(Date.UTC(a - 1, m + 1, 0)).getUTCDate();
    return { du: iso(a - 1, m, Math.min(j, dernier) + 1), au: jour };
  }
  throw new ErreurAssistant(`Période inconnue. Possibles : ${PERIODES.join(', ')}, un mois AAAA-MM, ou date_du et date_au.`, 'periode');
}
