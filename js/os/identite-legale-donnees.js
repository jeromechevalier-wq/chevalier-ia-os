// Lecture et écriture de l'identité légale de l'espace (30/11/2026, A7) : document PRIVÉ reglages_maison/identite (nom officiel, SIREN, adresse).
// Les règles n'acceptent que les comptes de la maison, le document ENTIER (six textes + ligne_journal) et sa ligne de journal avec sa copie dans le MÊME lot
// (js/os/journal-donnees.js, remplacerAvecLigneJournal). Les erreurs sont des Error qui portent `code` (l'écran choisit son message selon le code).
// Jamais de valeur dans la console : le code de l'erreur seul.
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { db, auth } from './firebase.js';
import { planIdentiteLegale, rangerIdentiteLegale, MESSAGES_IDENTITE_LEGALE } from './identite-legale.js';
import { nouvelIdLigneJournal, remplacerAvecLigneJournal } from './journal-donnees.js';

const reference = () => doc(db, 'reglages_maison', 'identite');

/** Les six champs de l'identité légale (document absent : six ''). Lève une Error qui porte `code` (« permission-denied » : règles pas encore publiées dans cette maison). */
export async function lireIdentiteLegale() {
  try {
    const lu = await getDoc(reference());
    return rangerIdentiteLegale(lu.exists() ? lu.data() : null);
  } catch (e) {
    console.warn('Identité légale : lecture impossible', e?.code); // le code seul : jamais le contenu
    throw Object.assign(new Error(e?.code === 'permission-denied' ? MESSAGES_IDENTITE_LEGALE.indisponible : MESSAGES_IDENTITE_LEGALE.panne), { code: e?.code });
  }
}

/** Enregistre les six champs (déjà vérifiés et rangés). Rien ne change : aucune écriture, aucune ligne de journal. Lève une Error au message lisible, qui porte `code`. */
export async function enregistrerIdentiteLegale(valeurs) {
  try {
    const ref = reference();
    const lu = await getDoc(ref);
    const idLigne = nouvelIdLigneJournal();
    const plan = planIdentiteLegale({ avant: lu.exists() ? lu.data() : null, valeurs, acteur: auth.currentUser?.email || '', idLigne, maintenant: new Date() });
    if (!plan) return;
    await remplacerAvecLigneJournal({ ref, donnees: plan.donnees, idLigne, ligne: plan.ligne, copie: plan.copie });
  } catch (e) {
    console.warn('Identité légale : enregistrement impossible', e?.code); // le code seul : jamais le contenu
    throw Object.assign(new Error(e?.code === 'permission-denied' ? MESSAGES_IDENTITE_LEGALE.refus : MESSAGES_IDENTITE_LEGALE.panne), { code: e?.code });
  }
}
