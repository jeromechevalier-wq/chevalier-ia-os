// B6a : la FAUSSE BASE des tests de « refaire les cadres » (tests/achatsfactures-reperes-refaire*.test.js). Elle répond aux requêtes EXACTES du service et range tout en mémoire.
// Exemples ANONYMES et minimaux (« L1 », quantité 1, identifiants fabriqués) : ces tests portent sur la MÉCANIQUE (états, droits, niveaux, ce qui est gardé ou posé, journal, essai, curseur),
// JAMAIS sur la place d'un cadre sur une vraie facture (la liste des cadres du jour est DONNÉE par un faux `reperer`). La qualité des cadres se juge sur de vraies factures, hors dépôt.
import { SQL_MOTEUR, SQL_FACTURE_ET_SCAN } from '../functions/src/base/factures-reperes-rattrapage.js';
import { SQL_REPERES, SQL_LIGNES_POUR_REPERES, SQL_AUTRES_NUMEROS } from '../functions/src/base/factures-reperes.js';
import { SQL_CADRES_ACTIFS, SQL_CADRES_PAR_IDS, SQL_ETAT, SQL_VERROU, SQL_JOURNAL, SQL_MEME_NUMERO, SQL_NUMERO_CORRIGE } from '../functions/src/base/factures-reperes-refaire.js';
import { SQL_SELECTION } from '../functions/src/base/factures-reperes-refaire-lot.js';
import { SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';

export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** L'identifiant d'un cadre (un uuid, comme dans la base). */
export const idCadre = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
export const FOURNISSEUR = '11111111-1111-4111-8111-111111111111';
export const SIREN = '000000001';
/** Un cadre fabriqué (fractions de page). */
export const cadre = (nature, position, { page = 1, x = 0.1, y = 0.5, largeur = 0.8, hauteur = 0.02 } = {}) => ({ nature, position, page, x, y, largeur, hauteur });
/** Une page de PDF « lue » avec UN mot fabriqué (« - ») : les tests ne jugent jamais la place d'un cadre, la liste des cadres est donnée par un faux `reperer`. */
export const pagesVides = async () => ({ pages: 1, pages_positionnees: [[[{ x: 0, y: 0, w: 1, h: 1, t: '-', cadre: { x: 0, y: 0, l: 0.01, h: 0.01 } }]]] });

/**
 * La base fausse. `factures` : Map id → { statut, archivee, test, fichier_path, extraction, date, fournisseur_id, fournisseur_siren, lignes: [{ id, position, designation, active }] }.
 * `cadres` : [{ id, facture_id, ligne_id, nature, page, x, y, largeur, hauteur, archive }]. `journal` : lignes de journal métier. `ecritures` : chaque requête d'écriture vue.
 */
export function fausseBase({ moteur = 'notre_code', installee = true, numeroConnu = true } = {}) {
  const e = { moteur, installee, numeroConnu, factures: new Map(), cadres: [], journal: [], ecritures: [], debuts: [], roles: [], inconnues: [], seq: 0, verrous: new Map(),
    // Tables que la porte ne doit JAMAIS toucher (A13) : leurs comptes ne bougent pas.
    autres: { factures_scans: 7, lignes_facture_lues: 11, lignes_facture_articles: 5, factures_decisions: 3 }, panneApres: null, appels: 0,
    // `panneAutres` : la lecture des numéros des autres factures du même fichier tombe en panne (délai, coupure). `panneMemeNumero` : pareil pour le comptage « même numéro » (C2a).
    panneAutres: false, panneMemeNumero: false,
    // `numeroCorrige` d'une facture : la correction du numéro en vigueur (absent = aucune). `panneCorrige` : sa lecture tombe en panne.
    panneCorrige: false };
  let n = 0;
  e.ajouterFacture = ({ statut = 'a_valider', archivee = false, test = false, date = '2030-01-15', lignes = 2, fichier = true, fournisseur_id = FOURNISSEUR, fournisseur_siren = SIREN, eco = [], designations = null, numero = null } = {}) => {
    n += 1;
    const id = uuid(n);
    e.factures.set(id, { id, statut, archivee, test, date, fournisseur_id, fournisseur_siren, fichier_path: fichier ? `f-${n}` : null, extraction: fichier ? { bons: [] } : null, numero: numero ?? `N${n}`,
      lignes: Array.from({ length: lignes }, (_, i) => ({ id: `${id}-l${i + 1}`, position: i + 1, designation: designations?.[i] ?? (eco.includes(i + 1) ? 'Eco-contribution' : `L${i + 1}`), active: true })) });
    return id;
  };
  /** Pose un cadre « déjà là » (comme une lecture passée). */
  e.poser = (factureId, c) => {
    const l = e.factures.get(factureId).lignes.find((x) => x.position === c.position && x.active);
    const id = idCadre((e.seq += 1));
    e.cadres.push({ id, facture_id: factureId, ligne_id: l.id, archive: false, ...c });
    return id;
  };
  e.actifs = (factureId) => e.cadres.filter((c) => c.facture_id === factureId && !c.archive);
  const ligneDe = (c) => [...e.factures.values()].flatMap((f) => f.lignes).find((l) => l.id === c.ligne_id);
  const cle = (d) => (d ?? '0001-01-01');

  async function ouvrirConnexion() {
    const cx = { role: null, parOu: null, lectureSeule: false, annuler: [], verrous: [] };
    const fermer = () => {
      for (const k of cx.verrous.splice(0)) { const v = e.verrous.get(k); v.tient = null; const suite = v.attente.shift(); if (suite) { v.tient = 'suivant'; suite(); } }
    };
    cx.interroger = async (sql, v = []) => {
      e.appels += 1;
      if (e.panneApres !== null && e.appels > e.panneApres) throw Object.assign(new Error('panne'), { code: 'ECONNRESET' });
      if (/^begin/.test(sql)) { e.debuts.push(sql); cx.lectureSeule = /read only/.test(sql); cx.annuler = []; return { rows: [] }; }
      if (/^set local role /.test(sql)) { cx.role = sql.slice('set local role '.length); e.roles.push(cx.role); return { rows: [] }; }
      if (/^select set_config/.test(sql)) { cx.parOu = v[4]; cx.utilisateur = v[1]; return { rows: [] }; }
      if (sql === 'commit') { cx.annuler = []; fermer(); return { rows: [] }; }
      // Retour arrière : on défait SEULEMENT ce que cette transaction a écrit (une autre transaction a pu écrire entre-temps).
      if (sql === 'rollback') { for (const f of cx.annuler.reverse()) f(); cx.annuler = []; fermer(); return { rows: [] }; }
      if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
      if (sql === SQL_MOTEUR) return { rows: [{ moteur: e.moteur }] };
      if (sql === SQL_REPERES.installee) return { rows: [{ installe: e.installee }] };
      // L11 : la liste des natures de la base (`numeroConnu` faux : base sans 133, pas de « facture » ; CAD : avec, la base a aussi la 154, date et totaux).
      if (sql === SQL_REPERES.natures_connues) return { rows: [{ natures: e.numeroConnu ? ['bl', 'chantier', 'facture', 'ligne', 'date', 'total_ht', 'total_tva', 'total_ttc'] : ['bl', 'chantier', 'ligne'] }] };
      if (sql === SQL_FACTURE_ET_SCAN) { const f = e.factures.get(v[0]); return { rows: f ? [{ fichier_path: f.fichier_path, extraction: f.extraction }] : [] }; }
      if (sql === SQL_ETAT) { const f = e.factures.get(v[0]); return { rows: f ? [{ statut: f.statut, archivee: f.archivee }] : [] }; }
      if (sql === SQL_LIGNES_POUR_REPERES) {
        const f = e.factures.get(v[0]);
        return { rows: f.lignes.filter((l) => l.active).map((l) => ({ position: l.position, reference_fournisseur: null, designation: l.designation, quantite: 1, montant_ht: 1, taux_tva: 20, ajoutee_a_la_main: false })) };
      }
      if (/^(savepoint|release savepoint|rollback to savepoint) autres_numeros$/.test(sql)) return { rows: [] };
      if (sql === SQL_AUTRES_NUMEROS && e.panneAutres) throw Object.assign(new Error('délai'), { code: '57014' });
      // C2a : le comptage « même numéro chez le même fournisseur » (lecture seule, sous son point de reprise).
      if (/^(savepoint|release savepoint|rollback to savepoint) meme_numero$/.test(sql)) return { rows: [] };
      if (sql === SQL_MEME_NUMERO) {
        if (e.panneMemeNumero) throw Object.assign(new Error('délai'), { code: '57014' });
        const x = e.factures.get(v[0]);
        const n2 = [...e.factures.values()].filter((f) => f.id !== x.id && f.numero && f.numero === x.numero && (f.fournisseur_siren === x.fournisseur_siren || f.fournisseur_id === x.fournisseur_id)).length;
        return { rows: [{ n: n2 }] };
      }
      if (sql === SQL_NUMERO_CORRIGE) {
        if (e.panneCorrige) throw Object.assign(new Error('délai'), { code: '57014' });
        const f = e.factures.get(v[0]);
        return { rows: f && f.numeroCorrige !== undefined ? [{ numero: f.numeroCorrige }] : [] };
      }
      if (sql === SQL_CADRES_PAR_IDS) {
        return { rows: e.cadres.filter((c) => c.facture_id === v[0] && v[1].includes(c.id)).map((c) => { const l = ligneDe(c); return { id: c.id, nature: c.nature, position: l.position, page: c.page, x: c.x, y: c.y, largeur: c.largeur, hauteur: c.hauteur, ligne_active: l.active, archive: c.archive }; }) };
      }
      if (sql === SQL_AUTRES_NUMEROS) return { rows: [...e.factures.values()].filter((f) => f.fichier_path === v[0] && f.id !== v[1]).map((f) => ({ numero: f.numero })) };
      if (sql === SQL_CADRES_ACTIFS) {
        return { rows: e.actifs(v[0]).map((c) => { const l = ligneDe(c); return { id: c.id, nature: c.nature, position: l.position, page: c.page, x: c.x, y: c.y, largeur: c.largeur, hauteur: c.hauteur, ligne_active: l.active }; }) };
      }
      if (sql === SQL_REPERES.positions_eco) { const f = e.factures.get(v[0]); const re = new RegExp(v[1], 'i'); return { rows: f.lignes.filter((l) => l.active && re.test(l.designation)).map((l) => ({ position: l.position })) }; }
      if (sql === SQL_VERROU) {
        // Le verrou de transaction de la base : le premier le prend, les autres attendent la fin de sa transaction.
        const k = String(v[0]);
        const verrou = e.verrous.get(k) ?? { tient: null, attente: [] };
        e.verrous.set(k, verrou);
        if (verrou.tient) await new Promise((r) => verrou.attente.push(r));
        verrou.tient = cx;
        cx.verrous.push(k);
        return { rows: [] };
      }
      if (sql === SQL_REPERES.noter) {
        e.ecritures.push(sql);
        if (cx.lectureSeule) throw new Error('écriture dans une transaction en lecture seule');
        // La garde de la base (127, 134) : seulement la lecture des factures (robot_lecture, robot:lecture) ou l'écran (porte, ecran).
        if (!((cx.role === 'robot_lecture' && cx.parOu === 'robot:lecture') || (cx.role === 'porte' && cx.parOu === 'ecran'))) throw Object.assign(new Error('garde'), { code: 'P0001', detail: 'reperes_voie_refusee' });
        const f = e.factures.get(v[0]);
        const liste = JSON.parse(v[1]);
        let notes = 0; let archives = 0;
        const archiver = (c) => { c.archive = true; archives += 1; cx.annuler.push(() => { c.archive = false; }); };
        if (v[2] === true) e.actifs(v[0]).forEach(archiver);
        else e.actifs(v[0]).filter((c) => !ligneDe(c).active).forEach(archiver);
        for (const c of liste) {
          if (c.nature === 'facture' && !e.numeroConnu) throw Object.assign(new Error('nature'), { code: 'P0001', detail: 'reperes_invalides' });
          const l = f.lignes.find((x) => x.active && x.position === c.position);
          if (!l) throw Object.assign(new Error('ligne'), { code: 'P0001', detail: 'reperes_invalides' });
          const actif = e.actifs(v[0]).find((a) => a.ligne_id === l.id && a.nature === c.nature);
          if (actif) {
            if (['page', 'x', 'y', 'largeur', 'hauteur'].every((k2) => actif[k2] === c[k2])) continue;
            archiver(actif);
          }
          const neuf = { id: idCadre((e.seq += 1)), facture_id: v[0], ligne_id: l.id, archive: false, ...c };
          e.cadres.push(neuf);
          cx.annuler.push(() => e.cadres.splice(e.cadres.indexOf(neuf), 1));
          notes += 1;
        }
        return { rows: [{ r: { ok: true, notes, archives } }] };
      }
      if (sql === SQL_JOURNAL) { e.ecritures.push(sql); if (cx.lectureSeule) throw new Error('journal en lecture seule'); const j = { id: v[0], qui: v[1], avant: JSON.parse(v[2]), apres: JSON.parse(v[3]), role: cx.role, utilisateur: cx.utilisateur, parOu: cx.parOu }; e.journal.push(j); cx.annuler.push(() => e.journal.splice(e.journal.indexOf(j), 1)); return { rows: [] }; }
      for (const [genre, S] of Object.entries(SQL_SELECTION)) {
        if (sql !== S.page && sql !== S.compte) continue;
        const [d, i] = v;
        let liste = [...e.factures.values()];
        if (genre === 'facture' || genre === 'liste') liste = liste.filter((f) => v[2].includes(f.id));
        if (genre === 'fournisseur') liste = liste.filter((f) => f.fournisseur_id === v[2] || (f.fournisseur_siren && f.fournisseur_siren === (v[2] === FOURNISSEUR ? SIREN : null)));
        liste = liste.filter((f) => d === null || cle(f.date) < d || (cle(f.date) === d && f.id > i));
        liste.sort((a, b) => cle(b.date).localeCompare(cle(a.date)) || a.id.localeCompare(b.id));
        if (sql === S.compte) return { rows: [{ n: liste.length }] };
        return { rows: liste.slice(0, v[v.length - 1]).map((f) => ({ id: f.id, cle_date: cle(f.date) })) };
      }
      e.inconnues.push(sql);
      throw new Error(`requête inattendue : ${sql.slice(0, 80)}`);
    };
    cx.liberer = () => {};
    return cx;
  }
  e.ouvrirConnexion = ouvrirConnexion;
  return e;
}

export const CONFIG = Object.freeze({ espace: 'essai', base: 'base_essai', bucket: 'seau-essai' });
export const stockageFaux = { lire: async () => ({ contenu: Buffer.from('%PDF-1.4 essai') }) };
