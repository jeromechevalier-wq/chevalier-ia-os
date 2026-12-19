// Code partagé des modules Achats (Négociations, PR NGmsg, 19/12/2026) : la LECTURE des factures « avant » et « après » du message de négociation. Lecture seule, colonnes nommées. Ce fichier est à part de
// a-negocier-donnees.js : celui-ci est recopié côté serveur (compteurs du menu, page d'une facture), il n'importe donc jamais le message, qui lit les textes de l'écran.
import { facturesDeHausse } from './negociation-message.js';

const acces = () => import('../../os/acces-base.js');
async function clientDe(client) {
  if (client) return client;
  const a = await acces(); await a.connexionPrete();
  return a.clientBase();
}

export const COLONNES_FACTURES_HAUSSE = Object.freeze(['ligne_id', 'facture_id', 'numero', 'date_prix', 'article_fournisseur_id', 'quantite', 'montant_ht', 'prix_net']);
const jourDe = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
/**
 * NGmsg (19/12/2026) : les factures « avant » et « après » de chaque article en hausse, pour le message de négociation. UNE seule lecture groupée de `v_td_prix_lignes` (la vue de « Prix et hausses »,
 * colonnes nommées) pour tous les articles : les lignes de ces articles entre le plus ancien et le plus récent des jours de leurs hausses ; le choix du jour (la facture la plus récente s'il y en a
 * plusieurs) est fait par `facturesDeHausse`. `items` : [{ articleId, hausse }] (hausse : { date_premier, date_dernier }). Rend une Map articleId → { avant, apres } (chacun null : facture non retrouvée).
 * Vue absente, panne ou lecture tronquée : Map vide (le message dit « facture non retrouvée », jamais d'invention). Ne lève jamais. Aucune écriture.
 */
export async function lireFacturesHausse(items, client) {
  const utiles = (items ?? []).filter((i) => i?.articleId !== null && i?.articleId !== undefined && jourDe(i.hausse?.date_premier) && jourDe(i.hausse?.date_dernier));
  if (!utiles.length) return new Map();
  try {
    const c = await clientDe(client);
    const ids = [...new Set(utiles.map((i) => String(i.articleId)))];
    const jours = utiles.flatMap((i) => [jourDe(i.hausse.date_premier), jourDe(i.hausse.date_dernier)]).sort();
    const r = await c.lire('v_td_prix_lignes', { colonnes: [...COLONNES_FACTURES_HAUSSE],
      filtres: [['article_fournisseur_id', 'in', ids], ['date_prix', 'gte', jours[0]], ['date_prix', 'lte', jours[jours.length - 1]]], tri: ['ligne_id'] });
    if (!r || r.tronque) return new Map();
    return new Map(utiles.map((i) => [String(i.articleId), facturesDeHausse(r.lignes ?? [], i.articleId, i.hausse)]));
  } catch { return new Map(); }
}
