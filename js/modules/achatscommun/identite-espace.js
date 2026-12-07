// Code partagé des modules Achats (PR A41, 29/11/2026 ; J5, 07/12/2026) : lecture, dans le navigateur, de l'IDENTITÉ de l'espace qui reçoit les factures d'achat
// (contrôle « Destinataire » de l'Examiner et des pastilles). Les règles sont dans identite-destinataire.js (pur, commun avec l'assistant).
// Elle n'est JAMAIS écrite dans le dépôt (public).
import { identiteEcranBrut } from '../../os/comptes-maison.js';
import { identiteDestinataire, IDENTITE_ILLISIBLE } from './identite-destinataire.js';

export { rangerIdentite } from './identite-destinataire.js';

const DELAI_MS = 5000;
const lireFiche = async () => (await import('../../os/identite-legale-donnees.js')).lireIdentiteLegale();

/** L'identité attendue : la fiche « Identité légale », l'ancien champ en secours. Ne lève jamais et ne bloque jamais la page (délai borné). */
export async function chargerIdentiteEspace(lire = lireFiche, delai = DELAI_MS) {
  let minuterie;
  try {
    const fiche = await Promise.race([lire(), new Promise((_, rejeter) => { minuterie = setTimeout(() => rejeter(new Error('delai')), delai); })]);
    return identiteDestinataire(fiche, identiteEcranBrut());
  } catch {
    return identiteDestinataire(null, identiteEcranBrut()) ?? IDENTITE_ILLISIBLE;
  } finally {
    clearTimeout(minuterie);
  }
}
