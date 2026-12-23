// Code partagé des modules Achats : LIRE le coût des hausses d'UNE fiche (fournisseur ou article interne), dans les carnets annuels (migration 137). Lecture seule, colonnes nommées.
//  - à l'ouverture : le total par date de départ et les mois (deux petites vues, un seul fournisseur) ;
//  - au clic sur l'ⓘ seulement : les achats du calcul. Une lecture coupée ou ratée lève une erreur : jamais un détail partiel à côté d'un total.
import { COLONNES_COUTS_FOURNISSEURS, VUE_COUTS_ARTICLES, VUE_COUTS_FOURNISSEURS, lireCouts } from './cout-hausses-liste-donnees.js';
import { debutAnnee } from './cout-hausses-liste.js';
import { PAQUET_CARNETS, TABLE_LIGNES_CARNETS } from './negociation-carnets-donnees.js';

export const VUE_COUTS_MOIS = 'v_carnets_hausses_mois';
const COLONNES_DETAIL = ['carnet_id', 'article_fournisseur_id', 'designation', 'reference', 'etat', 'unite_normalisee', 'prix_reference', 'reference_date', 'total_euros', 'nb_hors_unite'];
const COLONNES_ACHATS = ['ligne_id', 'carnet_id', 'facture_id', 'date_achat', 'quantite', 'unite_normalisee', 'prix_paye', 'compte', 'montant'];

async function clientPret(client) {
  if (client) return client;
  const a = await import('../../os/acces-base.js');
  await a.connexionPrete();
  return a.clientBase();
}
/** Le coût d'UN fournisseur : { lecture, lignes (une par date de départ), mois }. Ne lève jamais d'erreur ; les deux lectures comptent ensemble (l'une ratée : tout est à relire). */
export async function lireCoutFournisseur(fournisseurId, client = null) {
  const filtres = [['fournisseur_id', 'eq', String(fournisseurId)]];
  const [totaux, mois] = await Promise.all([
    lireCouts(VUE_COUTS_FOURNISSEURS, { colonnes: [...COLONNES_COUTS_FOURNISSEURS], filtres, tri: ['date_depart'] }, client),
    lireCouts(VUE_COUTS_MOIS, { colonnes: ['date_depart', 'mois', 'total_euros'], filtres, tri: ['date_depart', 'mois'] }, client)]);
  const rate = [totaux, mois].find((r) => r.lecture !== 'ok');
  return rate ? { lecture: rate.lecture, lignes: [], mois: [] } : { lecture: 'ok', lignes: totaux.lignes, mois: mois.lignes };
}

const lignesDe = (r) => { if (!r || r.tronque) throw new Error('Lecture des carnets incomplète'); return r.lignes ?? []; };
const paquets = (ids) => { const u = [...new Set(ids.filter(Boolean).map(String))]; return Array.from({ length: Math.ceil(u.length / PAQUET_CARNETS) }, (_, i) => u.slice(i * PAQUET_CARNETS, (i + 1) * PAQUET_CARNETS)); };
/** Paquet après paquet, jamais tous en même temps vers la base. */
async function parPaquets(ids, lire) {
  const tout = [];
  for (const p of paquets(ids)) tout.push(...lignesDe(await lire(p)));
  return tout;
}

/** Les achats du calcul depuis le 1er janvier d'`annee` : { carnets, lignes, factures (Map facture → numéro) }. `qui` : { fournisseurId } ou { articlesIds }. Lève une erreur en échec. */
export async function lireDetailCout({ fournisseurId = null, articlesIds = null, annee }, client = null) {
  const c = await clientPret(client);
  const lireCarnets = (filtre) => c.lire(VUE_COUTS_ARTICLES, { colonnes: [...COLONNES_DETAIL], filtres: [filtre, ['sorte', 'eq', 'annuel'], ['date_depart', 'eq', debutAnnee(annee)]], tri: ['article_fournisseur_id', 'carnet_id'] });
  const carnets = articlesIds ? await parPaquets(articlesIds, (ids) => lireCarnets(['article_fournisseur_id', 'in', ids])) : lignesDe(await lireCarnets(['fournisseur_id', 'eq', String(fournisseurId)]));
  const lignes = await parPaquets(carnets.map((x) => x.carnet_id), (ids) => c.lire(TABLE_LIGNES_CARNETS, { colonnes: [...COLONNES_ACHATS], filtres: [['carnet_id', 'in', ids], ['archive_le', 'is', null]], tri: ['date_achat', 'ligne_id', 'carnet_id'] }));
  const factures = await parPaquets(lignes.map((l) => l.facture_id), (ids) => c.lire('factures', { colonnes: ['id', 'numero'], filtres: [['id', 'in', ids]], tri: ['id'] }));
  return { carnets, lignes, factures: new Map(factures.map((f) => [String(f.id), f.numero ?? ''])) };
}
