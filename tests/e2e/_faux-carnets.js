// Faux carnets du coût des hausses (étape 4) pour les tests de l'écran de négociation : une petite base en mémoire (achats, réglages, copies) qui répond aux lectures de v_carnets_negociations,
// carnets_hausses_lignes, v_carnets_hausses, v_enjeux_hausses (170) et factures, et aux portes suggerer_negociation et regler_reference_negociation. Elle suit le contrat des migrations 137, 156, 161, 162 et 163.
// Les réponses sont recalculées à CHAQUE lecture : un test peut changer `window.__carnets` (une facture corrigée) puis recharger. Données inventées (exemple des dessins MH4 : 200 € + 300 € = 500 €).
import { fausseProposition } from '../_fausse-proposition.js';

/** L'enduit des dessins : 40 à 100 € avant ; depuis le 12/06/26 : 50 à 104 €, 30 à 100 €, 20 à 95 €, 25 à 104 € = 200 € ; 165 unités sur 12 mois (660 € par an). */
export const ACHATS_ENDUIT_4 = [
  { facture_id: 'fc-e0', numero: 'FA-2026-0488', date: '2026-05-05', prix: 100, quantite: 40 }, { facture_id: 'fc-e1', numero: 'FA-2026-0811', date: '2026-06-12', prix: 104, quantite: 50 },
  { facture_id: 'fc-e2', numero: 'FA-2026-0902', date: '2026-07-10', prix: 100, quantite: 30 }, { facture_id: 'fc-e3', numero: 'FA-2026-0975', date: '2026-09-04', prix: 95, quantite: 20 },
  { facture_id: 'fc-e4', numero: 'FA-2026-1190', date: '2026-11-14', prix: 104, quantite: 25 },
];
/** Le panneau : 25 à 100 €, puis 25 à 112 € = 300 € ; 50 unités sur 12 mois (600 € par an). La dernière facture est la même que l'enduit (une seule ligne dans la liste des factures). */
export const ACHATS_PANNEAU_4 = [
  { facture_id: 'fc-p0', numero: 'FA-2026-0530', date: '2026-05-20', prix: 100, quantite: 25 }, { facture_id: 'fc-e4', numero: 'FA-2026-1190', date: '2026-11-14', prix: 112, quantite: 25 },
];
/** Le mortier-colle : 10 à 104 €, 20 à 95 € = −60 € : pas d'avoir demandé. */
export const ACHATS_MORTIER_4 = [
  { facture_id: 'fc-m0', numero: 'FA-2026-0400', date: '2026-04-10', prix: 100, quantite: 5 }, { facture_id: 'fc-m1', numero: 'FA-2026-0820', date: '2026-06-15', prix: 104, quantite: 10 },
  { facture_id: 'fc-m2', numero: 'FA-2026-1001', date: '2026-10-02', prix: 95, quantite: 20 },
];

/** Le carnet le plus simple : `avant` unités au prix de référence, puis `apres` unités au dernier prix. { achats, decision } ; avoir = (dernier − référence) × apres, enjeu = le même écart × (avant + apres). */
export const carnetSimple = (cle, { reference, dernier, avant, apres, dates = ['2026-09-01', '2026-11-20'] }) => ({
  achats: [{ facture_id: `fc-${cle}-0`, numero: `FA-${cle.toUpperCase()}-1`, date: dates[0], prix: reference, quantite: avant }, { facture_id: `fc-${cle}-1`, numero: `FA-${cle.toUpperCase()}-2`, date: dates[1], prix: dernier, quantite: apres }],
  decision: { article: `art-${cle}`, date: dates[1], facture_id: `fc-${cle}-1` },
});
/** Les carnets de plusieurs articles « art-x » dont la négociation est « d-x ». */
export const carnetsSimples = (articles, plus = {}) => {
  const faits = Object.entries(articles).map(([cle, x]) => [cle, carnetSimple(cle, x)]);
  return { achats: Object.fromEntries(faits.map(([cle, x]) => [articles[cle].article ?? `art-${cle}`, x.achats])), decisions: Object.fromEntries(faits.map(([cle, x]) => [articles[cle].decision ?? `d-${cle}`, { ...x.decision, article: articles[cle].article ?? `art-${cle}` }])), annuels: {}, ...plus };
};

/**
 * À appeler AVANT l'ouverture. `carnets` : { achats: { article: [...] }, decisions: { décision: { article, date, facture_id, prix (tapé) } ou { article, sans: true } }, annuels: { article: { total, enjeu, quantite, avant } }, chemins }. `sans170` : la base n'a pas v_enjeux_hausses.
 * `mode` (lu à chaque appel dans `window.__modeCarnets`) : lecture 'panne' | 'absente' ; sans162 ; sans156 ; refus { suggerer, regler } ({ code, message }) ; attente (une promesse à lâcher par le test).
 */
export const poserFauxCarnets = (page, carnets, mode = {}) => page.addInitScript(([texte, c, m]) => {
  // eslint-disable-next-line no-new-func
  const proposer = new Function(`return (${texte})`)();
  window.__carnets ??= c;
  window.__modeCarnets ??= m;
  const etat = () => window.__carnets;
  const mode = () => window.__modeCarnets;
  const arrondi = (n) => Math.round(n * 100) / 100;
  function carnetDe(id) {
    const d = etat().decisions[id];
    const vide = { decision_id: id, article_fournisseur_id: d.article, fournisseur_id: 'f-a', carnet_id: null, etat: 'sans_carnet', date_reference: null, date_arret: null, unite_normalisee: null, prix_reference: null, origine_reference: null,
      reference_facture_id: null, reference_date: null, total_euros: null, dernier_prix: null, pourcentage: null, nb_achats: null, nb_hors_unite: null, facture_id: null, facture_reliee_par: null, copie_le: d.copie?.le ?? null,
      copie_total_euros: d.copie?.total ?? null, quantite_12_mois: null, enjeu_an: null };
    if (d.sans) return { carnet: vide, lignes: [] };
    const unite = d.unite ?? 'u';
    const achats = [...etat().achats[d.article]].sort((a, b) => (a.date < b.date ? -1 : 1));
    const bons = achats.filter((a) => (a.unite ?? 'u') === unite);
    const avant = bons.filter((a) => a.date < d.date).at(-1) ?? null;
    const reference = d.prix ?? avant?.prix ?? null;
    const lignes = achats.filter((a) => a.date >= d.date).map((a) => { const compte = (a.unite ?? 'u') === unite && reference !== null; return { carnet_id: `k-${id}`, ligne_id: `l-${id}-${a.facture_id}`, facture_id: a.facture_id, date_achat: a.date, facture_arrivee_le: `${a.date}T10:00:00Z`,
      quantite: a.quantite, prix_paye: a.prix, unite_normalisee: a.unite ?? 'u', compte, raison: compte ? null : 'hors_unite', ecart_unitaire: compte ? arrondi(a.prix - reference) : null, montant: compte ? arrondi(a.quantite * (a.prix - reference)) : null, archive_le: null }; });
    const comptes = lignes.filter((l) => l.compte);
    const dernier = bons.at(-1)?.prix ?? null;
    const q = d.quantiteInconnue ? null : bons.reduce((s, a) => s + a.quantite, 0);
    return { lignes, carnet: { ...vide, carnet_id: `k-${id}`, etat: !comptes.length ? (reference === null ? 'sans_prix' : 'hors_unite') : 'ouvert', date_reference: d.date, unite_normalisee: unite, prix_reference: reference, origine_reference: d.prix ? 'tape' : avant ? 'dernier_prix' : null,
      reference_facture_id: d.prix ? null : avant?.facture_id ?? null, reference_date: d.prix ? null : avant?.date ?? null, total_euros: comptes.length ? arrondi(comptes.reduce((s, l) => s + l.montant, 0) + (d.fausser ?? 0)) : null, dernier_prix: dernier, nb_achats: comptes.length,
      nb_hors_unite: lignes.length - comptes.length, facture_id: d.facture_id, facture_reliee_par: 'personne', quantite_12_mois: q, enjeu_an: q === null || reference === null ? null : Math.max(dernier - reference, 0) * q } };
  }
  const ids = (p, champ) => { const f = p.get(champ); return !f ? null : f.startsWith('in.') ? JSON.parse(`[${f.slice(4, -1)}]`).map(String) : [f.replace(/^eq\./, '')]; };
  const VUES = ['v_carnets_negociations', 'carnets_hausses_lignes', 'v_carnets_hausses', 'v_enjeux_hausses'];
  /** Une base sans la migration 162 ne rend pas ses colonnes. */
  const sans162 = (l) => { if (!mode().sans162) return l; const { copie_le: _a, copie_total_euros: _b, quantite_12_mois: _c, enjeu_an: _d, ...reste } = l; return reste; };
  /** Rend { statut, corps } d'une lecture des carnets, ou null (cette lecture n'est pas pour eux). */
  window.__lireCarnets = (vue, p) => {
    const facturesDesCarnets = vue === 'factures' && p.get('select') === 'id,numero,fichier_path';
    if (!VUES.includes(vue) && !facturesDesCarnets) return null;
    if (mode().lecture === 'panne' || mode().panneDe === vue) return { statut: 500, corps: { message: 'panne simulée' } };
    if (mode().lecture === 'absente') return { statut: 404, corps: { code: 'relation_inconnue', message: 'Table ou vue inconnue.' } };
    if (mode().sans170 && vue === 'v_enjeux_hausses') return { statut: 404, corps: { code: 'relation_inconnue', message: 'Table ou vue inconnue.' } };
    if (mode().sans162 && /enjeu_an/.test(p.get('select'))) return { statut: 400, corps: { code: '42703', message: 'colonne inconnue' } };
    const ok = (lignes) => ({ statut: 200, corps: lignes });
    if (vue === 'v_carnets_negociations') return ok([null, etat().fournisseur ?? 'f-a'].includes(ids(p, 'fournisseur_id')?.[0] ?? null) ? Object.keys(etat().decisions).map((id) => sans162(carnetDe(id).carnet)) : []);
    if (vue === 'carnets_hausses_lignes') return ok(Object.keys(etat().decisions).filter((id) => ids(p, 'carnet_id').includes(`k-${id}`)).flatMap((id) => carnetDe(id).lignes));
    if (vue === 'v_carnets_hausses') return ok((ids(p, 'article_fournisseur_id') ?? []).filter((a) => etat().annuels?.[a]).map((a) => ({ article_fournisseur_id: a, etat: 'ouvert', date_depart: ids(p, 'date_depart')[0], unite_normalisee: 'u', prix_reference: 100, reference_date: null,
      total_euros: etat().annuels[a].total, pourcentage: null, nb_hors_unite: 0, quantite_12_mois: null, enjeu_an: 0 }))); // l'ancien enjeu (depuis le 1er janvier) : 0, il ne doit plus être lu
    if (vue === 'v_enjeux_hausses') return ok(ids(p, 'article_fournisseur_id').filter((a) => etat().annuels?.[a]).map((a) => { const { enjeu, quantite: q = 10, avant = 100, unite = 'u' } = etat().annuels[a]; return { article_fournisseur_id: a, etat: 'hausse', unite_normalisee: unite,
      origine_avant: 'achat', prix_avant: avant, date_avant: '2025-11-03', facture_avant_numero: 'FA-2025-0412', nb_factures_avant: 1, prix_actuel: avant + enjeu / q, date_actuel: '2026-11-23', quantite_12_mois: q, enjeu_an: enjeu }; }));
    const factures = new Map(Object.values(etat().achats).flat().map((a) => [a.facture_id, a.numero]));
    return ok(ids(p, 'id').filter((id) => factures.has(id)).map((id) => ({ id, numero: factures.get(id), fichier_path: etat().chemins?.[id] ?? null })));
  };
  window.__fausseProposition = async (corps) => {
    if (mode().sans156) return null;
    if (mode().attente) await new Promise((r) => { (window.__attentes ??= []).push(r); });
    if (mode().refus?.suggerer) return { statut: 409, corps: mode().refus.suggerer };
    return proposer({ achats: etat().achats[corps.article_fournisseur_id], aujourdhui: '2026-12-22', unite: 'u', sansCles: mode().sans163 }, corps);
  };
  window.__reglerReference = (corps) => {
    if (mode().sans156) return { statut: 404, corps: { code: 'pas_installe', message: 'pas installé' } };
    if (mode().refus?.regler) return { statut: 409, corps: mode().refus.regler };
    const d = etat().decisions[corps.decision_id];
    Object.assign(d, { sans: false, date: corps.date_reference, facture_id: corps.facture_id, prix: corps.prix_reference ?? null });
    return { statut: 200, corps: { ok: true, decision_id: corps.decision_id } };
  };
  window.__copierCarnets = (decisions) => { const le = new Date().toISOString(); for (const id of decisions) if (etat().decisions[id]) etat().decisions[id].copie = { le, total: carnetDe(id).carnet.total_euros }; };
}, [fausseProposition.toString(), carnets, mode]);
