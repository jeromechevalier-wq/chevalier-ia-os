// 198 (R9d) : « Ce sont deux factures différentes ». Les MOTS et les états du bandeau de la facture reçue ; aucune règle ici (`a_defaire` vient de la base, la porte décide).
const jourMois = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? '')); return m ? `${m[3]}/${m[2]}` : null; };
const montant = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(Number(v)));

export const TEXTES_MEME = Object.freeze({
  titre: 'Cette facture ne compte pas',
  voir: 'Voir la saisie',
  bouton: 'Ce sont deux factures différentes',
  sousBouton: 'Les deux compteront.',
  faitDeux: 'C’est fait : les deux factures comptent.',
  fait: 'C’est fait : ce sont deux factures.',
  sansPdf: 'La saisie à la main redevient « sans PDF ».',
  remis: 'Les montants de ta saisie sont revenus à ce que tu avais tapé.',
  panne: 'Le service n’a pas répondu. Réessaie.',
});

/** La phrase du bandeau jaune, d'après la ligne de `v_factures_meme_confirmees` ; une valeur absente n'est jamais inventée. */
export function phraseConfirmee(l) {
  const dit = jourMois(l?.confirme_le);
  const ht = montant(l?.montant_ht);
  const ttc = montant(l?.montant_ttc);
  const somme = ht ? `${ht} HT` : ttc ? `${ttc} TTC` : null;
  const date = jourMois(l?.date_facture);
  const saisie = [somme, date ? `datée du ${date}` : null].filter(Boolean).join(', ');
  return `${dit ? `Le ${dit}, tu` : 'Tu'} as répondu « C’est la même facture » que celle saisie à la main${saisie ? ` : ${saisie}` : ''}.`;
}

/**
 * Le bandeau vert, d'après la réponse de la porte. `recueCompte` : ce que la fiche relue dit de la facture reçue (elle peut s'être remise à compter après la réponse).
 * Le titre ne ment pas : « les deux factures comptent » seulement si les deux comptent.
 */
export function bilanDefaire(r, { recueCompte = false } = {}) {
  const saisieCompte = r?.saisie_compte === true;
  const lignes = [];
  if (!recueCompte && r?.recue_retour === 'a_traiter') {
    const m = r.recue_message ?? '';
    lignes.push(m.startsWith('La facture est revenue') ? m.replace(/^La facture/, 'Cette facture') : `Cette facture est revenue « à traiter »${m ? ` : ${m}` : '.'}`);
  }
  if (r?.saisie_compte === false) lignes.push(`La saisie ne compte pas encore : ${r.saisie_message ?? 'elle reste à traiter.'}`);
  if (r?.champs_remis?.length) lignes.push(TEXTES_MEME.remis);
  lignes.push(TEXTES_MEME.sansPdf);
  return { titre: recueCompte && saisieCompte ? TEXTES_MEME.faitDeux : TEXTES_MEME.fait, lignes };
}

/** La phrase d'un refus : celle de la porte ; rien de lisible (réseau, panne) : « Réessaie ». */
export function messageRefusDefaire(e, messageParDefaut = '') {
  const serveur = e instanceof Error && typeof e.message === 'string' ? e.message.trim() : '';
  return serveur && e?.code && serveur !== messageParDefaut ? serveur : TEXTES_MEME.panne;
}
