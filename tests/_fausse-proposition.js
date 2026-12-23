// Fausse porte `suggerer_negociation` et `ouvrir_negociation` (étape 3 des hausses, écran 3b), pour les tests de logique ET les faux réseaux du navigateur. Elle suit le contrat de la réponse que
// la base devra rendre (facture_numero, facture_date, facture_prix, quantite_12_mois, enjeu_an en plus de 156). Données inventées. Fonction AUTONOME : elle est aussi envoyée au navigateur par son texte.
/** L'exemple des dessins MH3 : 40 unités à 96 €, 45 à 100 €, 50 à 104 €, 25 à 104 €. */
export const ACHATS_ENDUIT = [
  { facture_id: 'fac-1', numero: 'FA-2026-0120', date: '2026-02-03', prix: 96, quantite: 40 }, { facture_id: 'fac-2', numero: 'FA-2026-0545', date: '2026-05-05', prix: 100, quantite: 45 },
  { facture_id: 'fac-3', numero: 'FA-2026-0811', date: '2026-06-12', prix: 104, quantite: 50 }, { facture_id: 'fac-4', numero: 'FA-2026-1010', date: '2026-09-18', prix: 104, quantite: 25 },
];
export const ACHATS_PANNEAU = [
  { facture_id: 'pan-1', numero: 'FA-2026-0301', date: '2026-03-10', prix: 100, quantite: 15 }, { facture_id: 'pan-2', numero: 'FA-2026-0552', date: '2026-05-05', prix: 100, quantite: 20 },
  { facture_id: 'pan-3', numero: 'FA-2026-1011', date: '2026-09-18', prix: 100, quantite: 25 },
];
export const ACHAT_ARRIVE = { facture_id: 'fac-5', numero: 'FA-2026-1290', date: '2026-12-18', prix: 108, quantite: 10 };

/** Rend { statut, corps }. `m` : { achats, unite, aujourdhui, sansCles (base sans la migration de l'étape 3) }. */
export function fausseProposition(m, corps) {
  const refus = (code, message) => ({ statut: 409, corps: { code, message } });
  const achats = [...m.achats].sort((a, b) => (a.date < b.date ? -1 : 1));
  const dernier = achats.at(-1);
  const d = corps.date_reference ?? null;
  const vide = { ok: true, facture_id: null, facture_reliee_par: null, date_reference: null, prix_reference: null, origine_reference: null, reference_date: null, unite: null, total_euros: null, etat: null, nb_achats: null, nb_hors_unite: null };
  const cles = m.sansCles ? {} : { facture_numero: null, facture_date: null, facture_prix: null, quantite_12_mois: null, enjeu_an: null, date_plancher: null };
  let f;
  if (corps.facture_id) f = achats.find((a) => a.facture_id === corps.facture_id);
  else if (d) {
    f = achats.find((a) => a.date >= d);
    if (!f) return refus('aucun_achat_depuis', `Aucun achat de cet article depuis le ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}.`);
  } else {
    let i = achats.length - 1;
    while (i > 0 && achats[i - 1].prix === dernier.prix) i -= 1;
    if (i === 0 || achats[i - 1].prix > dernier.prix) return { statut: 200, corps: { ...vide, ...cles, cas: 'aucune_hausse' } };
    f = achats[i];
  }
  if (!f) return refus('facture_sans_cet_article', 'Cette facture ne porte pas cet article : choisis-en une autre.');
  if (d && d > f.date) return refus('date_facture_differente', 'La date choisie est après la facture choisie : prends une date plus tôt, ou une autre facture.');
  const date = d ?? f.date;
  const avant = achats.filter((a) => a.date < date).at(-1) ?? null;
  const tape = corps.prix_reference ?? null;
  const reference = tape ?? avant?.prix ?? null;
  const total = reference === null ? null : achats.filter((a) => a.date >= date).reduce((s, a) => s + a.quantite * (a.prix - reference), 0);
  const quantite = achats.filter((a) => a.date > `${Number(m.aujourdhui.slice(0, 4)) - 1}${m.aujourdhui.slice(4)}`).reduce((s, a) => s + a.quantite, 0);
  return { statut: 200, corps: { ...vide, cas: 'proposition', facture_id: f.facture_id, facture_reliee_par: corps.facture_id ? 'personne' : d ? 'date' : null, date_reference: date, prix_reference: reference,
    origine_reference: tape === null ? (avant ? 'dernier_prix' : null) : corps.origine_prix ?? 'tape', reference_date: tape === null ? avant?.date ?? null : null, unite: m.unite ?? 'u', total_euros: total, etat: reference === null ? 'sans_prix' : 'ouvert',
    nb_achats: achats.length, nb_hors_unite: 0,
    ...(m.sansCles ? {} : { ...cles, facture_numero: f.numero, facture_date: f.date, facture_prix: f.prix, quantite_12_mois: quantite, enjeu_an: reference === null ? null : Math.max(dernier.prix - reference, 0) * quantite }) } };
}

/** Pose la fausse porte dans la page, AVANT l'ouverture : les faux réseaux appellent `window.__fausseProposition(nom, corps)`. Mode lu à chaque appel dans `window.__proposition` (modifiable par le test). */
export const poserFausseProposition = (page, mode = {}) => page.addInitScript(([texte, m]) => {
  window.__proposition = m;
  // eslint-disable-next-line no-new-func
  const repondre = new Function(`return (${texte})`)();
  window.__fausseProposition = async (corps) => {
    if (window.__proposition.attente) await new Promise((r) => { (window.__attentes ??= []).push(r); });
    if (window.__proposition.refus) return { statut: 409, corps: window.__proposition.refus };
    return repondre(window.__proposition, corps);
  };
}, [fausseProposition.toString(), { achats: ACHATS_ENDUIT, aujourdhui: '2026-12-22', unite: 'u', ...mode }]);
