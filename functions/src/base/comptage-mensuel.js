// `comptageMensuel` : la porte NEUVE du rapport mensuel (spec « rapport-mensuel », étape 1). Elle ne rend QUE des nombres pour un mois : factures entrées dans l'outil,
// bons de livraison reçus, coût de l'IA et appels sans prix. Aucun nom, aucune adresse, aucun fichier.
// Contrôles, dans l'ordre : méthode POST et jeton d'identité Google (signature et audience), sans rien lire ; compte du robot donné par la fiche de la maison
// (reglages_maison/maison, champ `comptage_robot_compte` ; absent : la porte est inerte, 404) ; corps { mois: "AAAA-MM" } et rien d'autre.
// Base : configuration de la porte (secret BASE_PORTE), transaction en lecture seule sous le rôle `robot_comptage` (migration 228 : droits limités aux colonnes du
// comptage). Chaque requête filtre sur l'espace, en plus de la sécurité par ligne. Mois de Paris partout. Aucune valeur reçue n'entre dans une requête autrement qu'en paramètre.
import { creerAccesBase, ConfigurationAbsente } from './porte-base.js';

export const VOIE_COMPTAGE = 'robot_comptage';
export const UTILISATEUR_ROBOT_COMPTAGE = 'robot:comptage';
export const MOTIF_MOIS = /^20\d{2}-(0[1-9]|1[0-2])$/;

// $1 : premier jour du mois (AAAA-MM-01). Bornes : minuit à Paris, début inclus, fin exclue.
const DEBUT = "($1::date::timestamp at time zone 'Europe/Paris')";
const FIN = "(($1::date + interval '1 month')::timestamp at time zone 'Europe/Paris')";

/** Factures comptées sur leur date d'ENTRÉE dans l'outil (cree_le) ; sans les factures de test, les rejetées (dernière décision « refuser ») ni les supprimées. */
export const SQL_FACTURES = `
select count(*)::int as n
  from public.factures_identite i
 where i.espace_id = public.espace_courant()
   and i.cree_le >= ${DEBUT} and i.cree_le < ${FIN}
   and not exists (select 1 from public.v_factures_test t where t.facture_id = i.id)
   and coalesce((select d.decision from public.factures_decisions d where d.espace_id = i.espace_id and d.facture_id = i.id order by d.rang desc limit 1), '') <> 'refuser'
   and coalesce((select s.geste from public.achats_suppressions s where s.espace_id = i.espace_id and s.facture_id = i.id order by s.ordre desc limit 1), '') <> 'supprimer'`;

export const SQL_BONS = `
select count(*)::int as n
  from public.achats_bl_recus b
 where b.espace_id = public.espace_courant()
   and b.recu_le >= ${DEBUT} and b.recu_le < ${FIN}
   and coalesce((select s.geste from public.achats_suppressions s where s.espace_id = b.espace_id and s.bl_recu_id = b.id order by s.ordre desc limit 1), '') <> 'supprimer'`;

export const SQL_COUTS_IA = `
select round(coalesce(sum(c.cout_eur), 0), 2)::float8 as eur,
       count(*)::int as appels,
       (count(*) filter (where c.cout_eur is null))::int as sans_prix
  from public.couts_ia c
 where c.espace_id = public.espace_courant()
   and c.cree_le >= ${DEBUT} and c.cree_le < ${FIN}`;

const nombre = (v) => {
  const n = Number(v);
  if (v === null || v === undefined || !Number.isFinite(n)) throw new Error('nombre attendu');
  return n;
};

/** Les nombres d'un mois (`mois` déjà validé), dans une seule transaction en lecture seule : les trois lectures voient le même état de la base. */
export async function compterMois({ dansTransaction, config, mois }) {
  const appelant = { voie: VOIE_COMPTAGE, utilisateur: UTILISATEUR_ROBOT_COMPTAGE };
  const jour = [`${mois}-01`];
  return dansTransaction(config, appelant, true, async (cx) => {
    const [factures] = (await cx.interroger(SQL_FACTURES, jour)).rows;
    const [bons] = (await cx.interroger(SQL_BONS, jour)).rows;
    const [ia] = (await cx.interroger(SQL_COUTS_IA, jour)).rows;
    return {
      factures: nombre(factures?.n), bons_livraison: nombre(bons?.n),
      cout_ia_eur: nombre(ia?.eur), appels_ia: nombre(ia?.appels), appels_sans_prix: nombre(ia?.sans_prix),
    };
  }, null, { repeatableRead: true });
}

const estObjet = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * La porte (onRequest). Tout est injecté :
 *  - verifierJeton(jeton, audience) : rend la charge du jeton d'identité Google, ou lève ; audience() : l'adresse de la fonction ;
 *  - compteRobot() : l'adresse du compte de service du robot lue dans la fiche de la maison ('' = porte inerte) ;
 *  - lireConfiguration() et ouvrirConnexion : ceux de la porte de la base.
 */
export function creerPorteComptageMensuel({ verifierJeton, audience, compteRobot, lireConfiguration, ouvrirConnexion, journal = () => {} }) {
  const { dansTransaction } = creerAccesBase({ ouvrirConnexion });
  const noter = (statut) => { try { journal({ statut }); } catch { /* le journal ne fait jamais échouer la porte */ } };
  const repondre = (res, code, statut, erreur) => { noter(statut); res.status(code).json({ erreur }); };
  return async function porte(req, res) {
    const refuser = () => repondre(res, 403, 'refus', 'Accès refusé.');
    if (req.method !== 'POST') return refuser();
    const brut = typeof req.get === 'function' ? req.get('X-Robot-Jeton') : req.headers?.['x-robot-jeton'];
    const jeton = typeof brut === 'string' ? brut.trim() : '';
    if (!jeton || jeton.length > 4096) return refuser();
    let charge;
    try {
      const aud = audience();
      charge = await verifierJeton(jeton, aud);
      if (!charge || charge.aud !== aud) return refuser();
    } catch { return refuser(); }
    if (charge.email_verified !== true || typeof charge.email !== 'string') return refuser();

    let attendu;
    try { attendu = String((await compteRobot()) ?? '').trim().toLowerCase(); } catch { return repondre(res, 503, 'erreur', 'Service indisponible pour l\'instant.'); }
    if (!attendu) return repondre(res, 404, 'inerte', 'Introuvable.');
    if (charge.email.toLowerCase() !== attendu) return refuser();

    let corps = req.body;
    if (typeof corps === 'string' || Buffer.isBuffer(corps)) { try { corps = JSON.parse(String(corps)); } catch { corps = null; } }
    if (!estObjet(corps) || Object.keys(corps).join() !== 'mois' || typeof corps.mois !== 'string' || !MOTIF_MOIS.test(corps.mois)) {
      return repondre(res, 400, 'invalide', 'Mois attendu, au format AAAA-MM.');
    }
    try {
      const config = await lireConfiguration();
      const nombres = await compterMois({ dansTransaction, config, mois: corps.mois });
      noter('ok');
      return res.status(200).json(nombres);
    } catch (e) {
      if (e instanceof ConfigurationAbsente) return repondre(res, 503, 'non_branchee', 'Service indisponible pour l\'instant.');
      return repondre(res, 500, 'erreur', 'Erreur du serveur.');
    }
  };
}

/** Une ligne de journal : le statut seul, jamais une adresse, un jeton ni un nombre. */
export const ligneDeJournalComptage = ({ statut }) => JSON.stringify({ severity: statut === 'ok' ? 'INFO' : 'WARNING', message: `comptage-mensuel ${statut}` });
