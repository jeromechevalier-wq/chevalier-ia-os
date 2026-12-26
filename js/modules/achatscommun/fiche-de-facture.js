// À quelle fiche fournisseur appartient une facture. Sorti de factures-fournisseur.js (sans import) : ce fichier est aussi copié côté serveur (« /assistant »).

/** L'identifiant de la fiche d'une facture, ou null : par le SIREN (lu sur la facture, sinon celui du SIRET de son agence), sinon par l'agence reliée. */
export function idFicheDeFacture(f, fiches, agences) {
  const agence = f.etablissement_id ? agences.find((a) => a.id === f.etablissement_id) : null;
  const siretAgence = agence?.siret && /^\d{14}$/.test(agence.siret.trim()) ? agence.siret.trim().slice(0, 9) : null;
  const siren = (f.fournisseur_siren && /^\d{9}$/.test(String(f.fournisseur_siren).trim()) ? String(f.fournisseur_siren).trim() : null) ?? siretAgence;
  const fiche = (siren ? fiches.find((x) => x.siren === siren) : null) ?? (agence?.fournisseur_id ? fiches.find((x) => x.id === agence.fournisseur_id) : null);
  return fiche && fiche.nom?.trim() ? fiche.id : null;
}
