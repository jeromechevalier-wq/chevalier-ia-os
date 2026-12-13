// Le PILOTAGE de la relecture à fond (RF-2, 14/12/2026) : sélectionne les factures « À valider » à relire, les relit par LOTS DE 10 EN PARALLÈLE (décision de Jérôme du 13/12/2026),
// tient le plafond d'argent et le rapport. La relecture d'UNE facture est dans relecture-fond.js (RF-1) : ici, jamais d'écriture de métier.
// Garde-fous : une transaction par facture (RF-1) ; une marque « commencée » écrite AVANT l'appel payant (une facture n'est jamais payée deux fois, même après un plantage) ;
// le plafond est vérifié AVANT CHAQUE LOT avec la marge du pire cas (taille du lot × plafond par facture) ; au premier échec INATTENDU, plus aucun lot ne part (les factures déjà parties finissent
// proprement : chacune est tout ou rien) ; le temps du passage est borné (120 s) ; le nombre de lots est dans le rapport.
// Réservé à la maison qui a une base (RESERVEES_JEROME, .github/A-FAIRE.md). Aucune valeur de facture n'est écrite dans le rapport : des comptes et des raisons nommées seulement.
import { ErreurConnexionBase } from './cloudsql.js';
import { SQL_COUT_TOTAL, RAISONS_STRUCTURELLES, WORKFLOW_COUT } from './relecture-fond.js';

export const LOT_FOND = 10;
export const PLAFOND_PAR_FACTURE_EUR = 0.05;
export const PLAFOND_TOTAL_EUR = 3;
export const BUDGET_PASSAGE_FOND_MS = 120_000;
export const STRUCTURELLES_MAX = 3;

const SQL_A_RELIRE = 'select i.id from public.factures_identite i '
  + 'where i.archive_le is null and public.statut_de_facture(i.id) = \'a_valider\' '
  + 'and not exists (select 1 from public.factures_decisions d where d.facture_id = i.id) '
  + 'and not public.facture_a_corrections_en_vigueur(i.id) '
  + 'and not exists (select 1 from public.factures_scans f where f.facture_id = i.id and f.source_nom = \'relecture:fond\' and f.source_ref = i.id::text || \'/fond-\' || $1::text) '
  + 'and not exists (select 1 from public.factures_scans c where c.facture_id = i.id and c.source_nom = \'courriel:courrier\' and not exists '
  + '(select 1 from public.factures_scans l where l.source_nom = \'lecture:courrier\' and left(l.source_ref, 36) = c.id::text)) '
  + 'and exists (select 1 from public.factures_scans s where s.facture_id = i.id and s.extraction is not null and s.extraction_erreur is null) '
  + 'and i.id > $3::uuid order by i.id limit $2';
export const nomMarqueFond = (version, factureId) => `relecture-fond/v${version}/${factureId}`;

/**
 * { lireConfiguration, acces, robot, stockage, relire, clientPour, identiteEspace, journal, maintenant, version, plafondTotalEur, plafondParFactureEur, lot }
 *  - relire({ config, factureId, version, client, identite }) : la relecture d'UNE facture (RF-1) ; lève refusFond(raison) ou une erreur inattendue ;
 *  - clientPour(config) : le client IA (la clé est lue à l'exécution, jamais gardée) ; identiteEspace() : l'identité de l'espace, OBLIGATOIRE (sinon aucune facture n'est relue).
 */
export function creerPilotageFond({
  lireConfiguration, acces, robot, stockage, relire, clientPour, identiteEspace, journal = () => {}, maintenant = Date.now, version = 1,
  plafondTotalEur = PLAFOND_TOTAL_EUR, plafondParFactureEur = PLAFOND_PAR_FACTURE_EUR, lot = LOT_FOND, budgetMs = BUDGET_PASSAGE_FOND_MS,
}) {
  if (!Number.isInteger(version) || version < 1 || version > 999) throw new TypeError('creerPilotageFond : version invalide');
  if (!Number.isInteger(lot) || lot < 1 || lot > 10) throw new TypeError('creerPilotageFond : lot invalide');
  const compter = (o, c) => { o[c] = (o[c] ?? 0) + 1; };

  /** Une facture : la marque « commencée » d'abord (ajout seul : une seconde instance ne la repaie jamais), puis la relecture, puis la marque finale. */
  async function unePasse(config, factureId, client, identite, rapport) {
    const nom = nomMarqueFond(version, factureId);
    try {
      await stockage.ecrire(config.bucket, nom, Buffer.from(JSON.stringify({ etat: 'commencee', le: maintenant() })), { contentType: 'application/json', remplacer: false });
    } catch (e) {
      if (e?.statut === 409) { compter(rapport.refus, 'deja_commencee'); return 'sautee'; }   // déjà partie (autre instance, ou plantage) : jamais repayée
      throw e;
    }
    try {
      const r = await relire({ config, factureId, version, client, identite });
      rapport.ecrites += 1;
      rapport.appels += r.appels ?? 0;
      compter(rapport.siren, r.siren ?? 'inchange');
      await stockage.ecrire(config.bucket, nom, Buffer.from(JSON.stringify({ etat: 'finie', ecrit: true, le: maintenant() })), { contentType: 'application/json', remplacer: true }).catch(() => {});
      return 'ecrite';
    } catch (e) {
      if (e?.raison) {   // refus nommé : normal, rien n'a été écrit
        compter(rapport.refus, e.raison);
        rapport.appels += e.appels ?? 0;
        await stockage.ecrire(config.bucket, nom, Buffer.from(JSON.stringify({ etat: 'finie', ecrit: false, raison: e.raison, le: maintenant() })), { contentType: 'application/json', remplacer: true }).catch(() => {});
        return RAISONS_STRUCTURELLES.includes(e.raison) ? 'structurelle' : 'refusee';
      }
      rapport.erreurs += 1;
      rapport.code_erreur ??= String(e?.code ?? e?.name ?? 'inconnue').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 30);
      return 'echec';   // la marque « commencée » reste : cette facture ne sera pas repayée sans qu'une personne l'ait regardée
    }
  }

  /** Un passage : jusqu'à `lot` factures en parallèle par lot, lots enchaînés tant que le temps, le plafond et l'absence d'échec le permettent. */
  async function passage() {
    const debut = maintenant();
    const rapport = { version, lots: 0, ecrites: 0, refus: {}, siren: {}, appels: 0, erreurs: 0, restantes: 0, depense_eur: 0, arret: 'fin' };
    const fin = (motif) => { rapport.arret = motif; journal({ action: 'relecture_fond', statut: rapport.erreurs ? 'erreur' : 'ok', ...rapport, refus_total: Object.values(rapport.refus).reduce((a, b) => a + b, 0), dureeMs: maintenant() - debut }); return rapport; };
    let config;
    try { config = await lireConfiguration(); } catch { return fin('pas_branchee'); }
    let deja;
    try {
      deja = await acces.dansTransaction(config, robot, true, async (cx) => {
        if (!(await cx.interroger('select to_regprocedure(\'public.relecture_fond()\') is not null as ok')).rows[0]?.ok) return null;
        return Number((await cx.interroger(SQL_COUT_TOTAL, [plafondParFactureEur])).rows[0]?.total) || 0;
      });
    } catch (e) { if (e instanceof ErreurConnexionBase) return fin('base_injoignable'); throw e; }
    if (deja === null) return fin('pas_installee');
    const identite = await Promise.resolve(identiteEspace()).catch(() => null);
    if (!identite?.siren) return fin('identite_espace_illisible');   // le SIREN du client ne serait pas protégé : on ne paie rien
    let client;
    try { client = await clientPour(config); } catch { return fin('cle_ia_absente'); }
    let depense = deja;
    let structurelles = 0;
    let curseur = '00000000-0000-0000-0000-000000000000';
    // Le prochain lot : les factures du curseur qui n'ont PAS de marque (déjà commencée, déjà refusée ou déjà relue : jamais reprise, jamais repayée). Le curseur avance sur tout ce qui est examiné.
    const prochainLot = async () => {
      const ids = [];
      while (ids.length < lot) {
        const page = await acces.dansTransaction(config, robot, true, async (cx) => (await cx.interroger(SQL_A_RELIRE, [String(version), 100, curseur])).rows.map((r) => r.id));
        if (!page.length) break;
        const marques = await Promise.all(page.map((id) => Promise.resolve(stockage.lire(config.bucket, nomMarqueFond(version, id))).then((m) => Boolean(m), () => false)));
        for (const [i, id] of page.entries()) { curseur = id; if (!marques[i] && ids.length < lot) ids.push(id); else if (!marques[i]) { curseur = page[i - 1] ?? curseur; break; } }
        if (page.length < 100 || maintenant() - debut > budgetMs) break;
      }
      return ids;
    };
    for (;;) {
      if (maintenant() - debut > budgetMs) return fin('budget_temps');
      // Le plafond d'argent, AVANT le lot, avec la marge du pire cas : chaque facture du lot peut coûter jusqu'au plafond par facture.
      let ids;
      try { ids = await prochainLot(); }
      catch (e) { if (e instanceof ErreurConnexionBase) return fin('base_injoignable'); throw e; }
      if (!ids.length) return fin('fin');
      if (depense + ids.length * plafondParFactureEur > plafondTotalEur) { rapport.restantes = ids.length; return fin('plafond'); }
      rapport.lots += 1;
      const resultats = await Promise.all(ids.map((id) => unePasse(config, id, client, identite, rapport)));
      depense = await acces.dansTransaction(config, robot, true, async (cx) => Number((await cx.interroger(SQL_COUT_TOTAL, [plafondParFactureEur])).rows[0]?.total) || 0).catch(() => depense + ids.length * plafondParFactureEur);
      rapport.depense_eur = Math.round((depense - deja) * 10_000) / 10_000;
      if (resultats.includes('echec')) return fin('echec_inattendu');   // les factures déjà parties ont fini proprement ; aucun autre lot ne part
      structurelles += resultats.filter((r) => r === 'structurelle').length;
      if (structurelles >= STRUCTURELLES_MAX) return fin('refus_structurels');   // un réglage est probablement faux : on s'arrête avant de payer le reste
    }
  }
  return { passage };
}
export { WORKFLOW_COUT };
