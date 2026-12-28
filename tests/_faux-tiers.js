// Faux pour les tests de la copie d'un logiciel de chantier (L3-B) : fausse base (les fonctions de la migration 207 en mémoire), faux logiciel (fetch), connecteur factice. Données inventées, aucun réseau.
import { creerServiceTiers, SQL_ADRESSE_RANGEE } from '../functions/src/base/tiers-copie.js';
import { ErreurAppel, ajouterJours } from '../functions/src/base/tiers-outils.js';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

export const CLE = 'cle-inventee-0123456789';
export const HOTE = 'logiciel.exemple.test';
export const ADRESSE = `https://${HOTE}/api/`;
export const REGLAGE = JSON.stringify({ connecteur: 'chantier_cle', adresse: ADRESSE, cle: CLE });
export const MAINTENANT = Date.parse('2026-06-15T10:00:00Z');
export const CONFIG = validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'achats', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace: 'essai',
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: ['https://site-essai.web.app'],
}));

/** La fausse base. `ordre` note transactions et appels sortants ; `erreur(sql)` peut faire lever une requête. */
export function fausseBase({ erreur = () => null, ordre = [], avec224 = false, premierAchat = null, adresse = false } = {}) {
  // `avec224` : la base sait ranger les achats ; `achats` : le miroir simplifié (identifiant → ligne), `achatsAppels` : les rangements.
  const b = { achats: new Map(), achatsAppels: [],  journal: [], ordre, echanges: [], jours: new Map(), objets: [], heuresAppels: [], ouverte: false, roles: [] };
  b.ouvrir = async () => ({
    async interroger(sql, valeurs) {
      b.journal.push({ sql, valeurs });
      const e = erreur(sql, valeurs);
      if (e) throw e;
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (sql.startsWith('begin')) { b.ouverte = true; b.ordre.push('begin'); return { rows: [] }; }
      if (sql === 'commit' || sql === 'rollback') { b.ouverte = false; b.ordre.push('fin'); return { rows: [] }; }
      if (sql.startsWith('set local role')) { b.roles.push(sql.split(' ').at(-1)); return { rows: [] }; }
      if (sql.includes('tiers_commencer_echange')) {
        const [systeme, genre, lancePar, qui] = valeurs;
        b.echanges.push({ id: b.echanges.length + 1, systeme, genre, lance_par: lancePar, qui });
        return { rows: [{ id: b.echanges.length }] };
      }
      if (sql.includes('tiers_finir_echange')) {
        const [id, resultat, raison, nombres, detail] = valeurs;
        Object.assign(b.echanges[id - 1], { resultat, raison, nombres: JSON.parse(nombres), detail: JSON.parse(detail) });
        return { rows: [{}] };
      }
      if (sql === SQL_ADRESSE_RANGEE) return { rows: [{ oui: adresse }] }; // 223 : la base sait-elle ranger l'adresse ?
      if (sql.includes('tiers_ranger_objets')) {
        const [lot, quoi, portee, lignes, complet] = valeurs;
        const l = JSON.parse(lignes);
        b.objets.push({ lot, quoi, portee, lignes: l, complet });
        return { rows: [{ tiers_ranger_objets: { lus: l.length, ajoutes: l.length, retires: 0 } }] };
      }
      if (sql.includes('tiers_ranger_heures')) {
        const [, du, au, lignes] = valeurs;
        const l = JSON.parse(lignes);
        b.heuresAppels.push({ du, au, lignes: l.length });
        let n = 0;
        let reecrits = 0;
        for (let j = du; j <= au; j = ajouterJours(j, 1)) {
          const duJour = l.filter((x) => x.jour === j);
          if (JSON.stringify(b.jours.get(j) ?? []) !== JSON.stringify(duJour)) reecrits += 1;
          if (duJour.length) b.jours.set(j, duJour); else b.jours.delete(j);
          n += duJour.length;
        }
        return { rows: [{ tiers_ranger_heures: { jours_reecrits: reecrits, lignes_rangees: n } }] };
      }
      if (sql.includes('to_regprocedure')) return { rows: [{ possibles: avec224 }] };
      if (sql.includes('min(date_validation)')) return { rows: [{ jour: premierAchat }] };
      if (sql.includes('tiers_ranger_achats')) {
        const [, du, au, lignes] = valeurs;
        const l = JSON.parse(lignes);
        b.achatsAppels.push({ du, au, lignes: l });
        const refs = new Set(l.map((x) => x.ref));
        let retires = 0;
        for (const [ref, x] of b.achats) if (x.date_validation >= du && x.date_validation <= au && !refs.has(ref)) { b.achats.delete(ref); retires += 1; }
        let ajoutes = 0;
        for (const x of l) { if (JSON.stringify(b.achats.get(x.ref)) !== JSON.stringify(x)) ajoutes += 1; b.achats.set(x.ref, x); }
        return { rows: [{ tiers_ranger_achats: { lus: l.length, ajoutes, retires } }] };
      }
      if (sql.includes('taches_finies_reprise')) return { rows: [{ ref: b.echanges.findLast((x) => x.detail?.taches_finies_reprise)?.detail.taches_finies_reprise ?? null }] };
      if (sql.includes('historique_complet')) { const complets = b.echanges.filter((x) => x.detail?.historique_complet === true); return { rows: [{ fait: complets.length > 0, a_jour: complets.some((x) => !x.vieux) }] }; }
      if (sql.includes('min(jour)')) return { rows: [{ jour: [...b.jours.keys()].sort()[0] ?? null }] };
      if (sql.includes("genre = 'connexion'")) return { rows: [{ recent: false }] };
      if (sql.includes('v_tiers_connexion')) return { rows: [{ etat: 'jamais' }] };
      if (sql.includes('v_tiers_echanges')) return { rows: [{ ordre: 2, resultat: 'echec', raison: 'injoignable' }] };
      if (sql.includes('relier_chantier_tiers') || sql.includes('delier_chantier_tiers')) return { rows: [{ resultat: 'fait' }] };
      return { rows: [] };
    },
    liberer() {},
  });
  return b;
}

const fr = (iso) => iso.split('-').reverse().join('/');
/** La réponse d'une période sans aucune ligne, telle qu'elle arrive. */
export const AUCUNE_HEURE = Object.freeze({ status: 'success', response: { success: false, error: 'Aucune ligne d\'heures trouvée pour cette plage de date' } });
const json = (objet, statut = 200) => new Response(typeof objet === 'string' ? objet : JSON.stringify(objet), { status: statut });

/**
 * Le faux logiciel, aux formes du vrai (listes à la racine, « aucune ligne » en refus, tous les champs présents). `heures` : [{ jour, chantier, personne, heures, cout }]. `decalage` : demander J rend J + decalage. `panne(nom, corps)` : rend une Response, lève, ou null.
 */
export function fauxLogiciel({ chantiers = [], taches = {}, heures = [], achats = [], decalage = 1, panne = () => null, ordre = [] } = {}) {
  const appels = [];
  const fetch = async (url, options) => {
    const nom = String(url).split('/').at(-1);
    const corps = JSON.parse(options.body);
    appels.push({ url: String(url), nom, corps, options });
    ordre.push('appel');
    const p = panne(nom, corps);
    if (p) return p;
    if (nom === 'get-chantiers-list') return json({ chantiers: chantiers.slice(corps.offset, corps.offset + corps.limit), limit: corps.limit, offset: corps.offset });
    if (nom === 'get-taches-by-chantier-id') return json({ taches: (taches[corps.chantier_id] ?? []).map(tacheTiers) });
    // Les achats : leur filtre porte sur la date de validation, bornes comprises.
    if (nom === 'get-achats-affectes-list') return json({ achats_affectes: achats.filter((a) => a.jour >= corps.date_debut && a.jour <= corps.date_fin).map(achatTiers) });
    const du = ajouterJours(corps.date_debut, decalage);
    const au = ajouterJours(corps.date_fin, decalage);
    const lignes = heures.filter((l) => l.jour >= du && l.jour <= au).map(ligneTiers);
    return json(lignes.length ? { lignes_heures: lignes } : AUCUNE_HEURE);
  };
  return { fetch, appels, json };
}

export const chantierTiers = (ref, plus = {}) => ({ chantier_id: ref, chantier_nom: `Chantier ${ref}`, client_nom: 'Client', statut: 'En cours', date_debut: '', date_fin: '', date_creation: '2026-01-10', montant_vendu: 1000, ...plus });
export const tacheTiers = (t) => ({ tache_nom: 'Tâche', statut: 'À faire', date_debut_estimee: '2026-06-01', date_fin_estimee: '2026-06-02', date_debut_reelle: '', date_fin_reelle: '', heures_estimee: 7, ...t });
/** Un achat tel qu'il arrive : `jour` = date de validation ; `date` peut être le lendemain. */
export const achatTiers = (a) => ({
  achat_affecte_id: a.ref, chantier_id: a.chantier ?? 'c1', tache_id: '', date: fr(ajouterJours(a.jour, 1)), date_validation: fr(a.jour), categorie: a.categorie ?? 'Matériaux',
  designation: a.designation ?? `Article ${a.ref}`, prix_unitaire: a.unitaire ?? 100, quantite: a.quantite ?? 1, prix_total: a.total ?? 100, fournisseur: '', fichier_url: '',
});
export const ligneTiers = (l) => ({ date: fr(l.jour), chantier: 'Chantier', chantier_id: l.chantier ?? '', ouvrier: l.nom ?? 'Personne', ouvrier_id: l.personne ?? 'p1', tache: '', tache_id: '', heures: l.heures, cout: l.cout });

/** Un connecteur factice : prouve que la partie commune ne dépend d'aucun logiciel. */
export function connecteurFactice({ chantiers = [], lignes = [], pannes = {} } = {}) {
  const lever = (quoi) => { if (pannes[quoi]) throw new ErreurAppel(pannes[quoi], { appel: quoi }); };
  return () => ({
    code: 'factice', appels: ['a', 'b'], fenetreMaxJours: 29,
    tester: async () => lever('tester'),
    lireChantiers: async () => ({ chantiers, complet: true, erreur: null }),
    lireTaches: async (ref) => { lever('taches'); return [{ ref: `t-${ref}`, chantier_ref: ref, nom: 'Tâche' }]; },
    lireHeures: async (du, au) => { lever('heures'); return { lignes: lignes.filter((l) => l.jour >= du && l.jour <= au), du, au }; },
  });
}

export function service({ base = fausseBase(), logiciel = fauxLogiciel(), modules = ['achats', 'rentabilite'], secret = REGLAGE, lireSecret, maintenant = () => MAINTENANT, connecteurs, comptes = ['lea@exemple.fr'], lireConfiguration = async () => CONFIG } = {}) {
  const journal = [];
  const secrets = [];
  const s = creerServiceTiers({
    lireConfiguration, ouvrirConnexion: base.ouvrir,
    lireSecret: lireSecret ?? (async (nom) => { secrets.push(nom); if (secret === null) throw Object.assign(new Error('NOT_FOUND'), { code: 5 }); return secret; }),
    lireModulesActifs: async () => modules, estCompteAutorise: async (e) => comptes.includes(e),
    fetch: logiciel.fetch, attendre: async () => {}, maintenant, journal: (e) => journal.push(e), ...(connecteurs ? { connecteurs } : {}),
  });
  return { s, base, logiciel, journal, secrets };
}

export const ECRAN = Object.freeze({ voie: 'navigateur', email: 'Lea@Exemple.fr' });
export const refus = async (p) => { try { await p; } catch (e) { return e; } return null; };
