// Le rapport des achats par catégorie pour l'ASSISTANT (195, 24/12/2026) : aucun calcul ici au-delà de ce que fait l'écran. Les mois, l'année, le total et les phrases
// viennent des fichiers de l'écran (functions/partage/achats-rapport-…, copiés par scripts/preparer-fonctions.js) ; les montants, de la fonction de la base.
import { sqlRpc, resultatRpc } from './porte-requetes.js';
import { FONCTION_RAPPORT, moisChoisi, bornesLecture, construireRapport } from '../../partage/achats-rapport-logique.js';
import * as M from '../../partage/achats-rapport-mots.js';

const jourDeParis = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

/** Le tableau du mois, ou un message (base sans 195 ; lecture ou réponse en panne : aucun chiffre). `cx`, `cat` : la transaction en lecture seule de l'assistant. */
export async function listerRapport({ cx, cat, mois, maintenant, journal, avertissement }) {
  const jour = jourDeParis(maintenant());
  const choisi = moisChoisi(mois, jour);
  if (!cat.fonctions.has(FONCTION_RAPPORT)) return { message: M.TEXTE_NON_INSTALLE, avertissement };
  let r;
  try {
    const q = sqlRpc(FONCTION_RAPPORT, bornesLecture(choisi), cat);
    r = construireRapport(resultatRpc(q.forme, (await cx.interroger(q.sql, q.valeurs)).rows), choisi, jour);
  } catch (e) {
    journal({ action: 'rapport_categories', statut: 'erreur', code: 'rapport_indisponible' });
    return { message: M.TEXTE_PANNE, avertissement };
  }
  const controle = r.aControler.mois ? M.phraseAControler(r.mois, r.aControler.mois) : null;
  const colonnes = (c) => ({ mois: c.mois, moisPrecedent: c.precedent, annee: c.annee });
  return {
    mois: r.mois.slice(0, 7), moisPrecedent: r.moisPrecedent.slice(0, 7), annee: r.mois.slice(0, 4),
    lignes: r.lignes.map((l) => ({ categorie: l.code, libelle: l.mot, ...colonnes(l) })),
    total: colonnes(r.total), dontAControler: colonnes(r.aControler), facturesSansMontant: r.sansMontant,
    phrases: [
      r.arreteAu ? M.phraseArrete(r.arreteAu) : null,
      r.enCours ? M.phraseMoisEnCours(r.mois) : null,
      r.aucuneFacture ? M.phraseAucuneFacture(r.mois) : null,
      controle ? `${controle.avant}${controle.montant}${controle.apres}` : null,
      M.PHRASE_EXCLUSIONS, M.PHRASE_MOIS_FACTURE,
      r.sansMontant ? M.phraseSansMontant(r.mois, r.sansMontant) : null,
    ].filter(Boolean),
    avertissement,
  };
}
