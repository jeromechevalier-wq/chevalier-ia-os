// Module Échéances (E3) : logique pure de ce qui se montre chez les Achats. Aucun réseau, aucune page.
export const MAX_ALERTE = 3;

const depuis = (jours, dateFin) => {
  if (Number.isInteger(jours) && jours < 0) { const n = -jours; return `expiré depuis ${n} jour${n > 1 ? 's' : ''}`; }
  return /^\d{4}-\d{2}-\d{2}/.test(dateFin ?? '') ? `expiré le ${dateFin.slice(8, 10)}/${dateFin.slice(5, 7)}/${dateFin.slice(0, 4)}` : 'expiré';
};

/** Les lignes de l'alerte : 3 au plus (les plus anciennes d'abord, ordre du serveur), et le nombre qui reste. */
export function lignesAlerte(expires) {
  return { lignes: expires.slice(0, MAX_ALERTE).map((x) => ({ document: x.document, depuis: depuis(x.jours, x.date_fin), ficheId: x.fiche_id ?? null })), reste: Math.max(0, expires.length - MAX_ALERTE) };
}

/** Les échéances en cours d'un fournisseur, par date de fin (sans date à la fin). */
export function fichesDuSousTraitant(fiches, fournisseurId) {
  return fiches.filter((f) => f.concerne.sorte === 'sous_traitant' && String(f.concerne.id) === String(fournisseurId) && f.etat !== 'retiree' && f.etat !== 'remplacee')
    .sort((a, b) => (a.date_fin ?? '9999').localeCompare(b.date_fin ?? '9999'));
}

/** La recherche « Concerne » d'un sous-traitant : d'abord ceux déjà cochés, puis les autres fournisseurs (en choisir un le coche). `garde(cible)` = correspond à la saisie. */
export function groupesSousTraitants(cibles, garde) {
  const proposer = (liste) => liste.filter(garde).map((c) => ({ id: c.id, libelle: c.nom, sousTitre: c.detail ?? undefined }));
  return [
    { titre: null, resultats: proposer(cibles.filter((c) => c.sous_traitant)) },
    { titre: 'Fournisseurs déjà enregistrés : en choisir un le coche comme sous-traitant', resultats: proposer(cibles.filter((c) => !c.sous_traitant)) },
  ];
}
