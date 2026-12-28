// Faux PostgreSQL du Courrier, partagé par tests/courrier-tri-regles.test.js (PR 3) et tests/courrier-pont-achats.test.js (PR 4) : un état par espace, de vrais verrous consultatifs,
// un journal d'annulation (rollback et points de sauvegarde), un faux stockage. AUCUNE base réelle, AUCUN réseau. Données INVENTÉES (exemple.test).
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { validerConfiguration } from '../functions/src/base/porte-base.js';
import { ErreurPorte, SQL_CATALOGUE_RELATIONS, SQL_CATALOGUE_FONCTIONS } from '../functions/src/base/porte-requetes.js';
import { creerServiceCourrierActions } from '../functions/src/base/courrier-actions.js';
import { SQL_REGLES_ACTIVES, SQL_ETIQUETTES } from '../functions/src/base/courrier-base.js';

export const ICI = path.dirname(fileURLToPath(import.meta.url));
export const RACINE = path.join(ICI, '..');
export const ORIGINE = 'https://site-essai.web.app';
export const CLE_N8N = 'n'.repeat(64);
export const configDe = (espace) => validerConfiguration(JSON.stringify({
  instance: 'projet-essai:europe-west9:base', base: 'chevalier_ia_essai_db', utilisateur: 'porte_fn', mot_de_passe: 'mdp-essai', espace,
  bucket: 'reserve-essai', cle_liens: 'k'.repeat(48), origines: [ORIGINE],
}));
export const CONFIG = configDe('espace-a');
export const CONFIG_B = configDe('espace-b');
export const MODULES = ['achatsfactures', 'courrier'];   // Facture, BL (module achats) et Sans suite (module courrier) actives

// ——— Faux PostgreSQL du Courrier : un état par espace, de vrais verrous consultatifs, un journal d'annulation (rollback).
let compteur = 0;
export const uuidSuivant = () => `00000000-0000-4000-8000-${String(++compteur).padStart(12, '0')}`;
const nouvelEtat = () => ({
  etiquettes: [
    { code: 'facture', nom_affiche: 'Facture', module_cible: 'achats', rang: 1 },
    { code: 'bl', nom_affiche: 'BL', module_cible: 'achats', rang: 2 },
    { code: 'sans_suite', nom_affiche: 'Sans suite', module_cible: 'courrier', rang: 3 },
  ],
  courriels: new Map(), pieces: new Map(), regles: [], journal: [], propositions: [], tris: [], ordre: 0,
  rangements: [], scans: [], bls: [], blSupprimes: new Set(), course: false,
});

/**
 * Options (motif du « Sans suite », 188) : `sansMotif` = base sans la 188 (colonne inconnue, 42703) ; `refusMotif` = erreur que la base lève sur un tri avec motif.
 * Sans option : un tri avec motif est gardé avec lui.
 */
export function fausseBase({ sansMotif = false, refusMotif = null } = {}) {
  const etats = new Map();
  const verrous = new Map();                    // clé → { tenu: bool, file: [] }
  const requetes = [];
  let ouvertures = 0;
  const etatDe = (espace) => { if (!etats.has(espace)) etats.set(espace, nouvelEtat()); return etats.get(espace); };
  async function prendre(cx, cle) {
    const k = `${cx.espace}|${cle}`;
    const v = verrous.get(k) ?? { tenu: false, file: [] };
    verrous.set(k, v);
    if (v.tenu) await new Promise((ok) => v.file.push(ok));
    v.tenu = true;
    cx.verrous.push(k);
  }
  function relacher(cx) {
    for (const k of cx.verrous.splice(0)) {
      const v = verrous.get(k);
      const suivant = v.file.shift();
      if (suivant) suivant(); else v.tenu = false;
    }
  }
  const ouvrir = async () => {
    ouvertures += 1;
    const cx = { espace: null, role: null, utilisateur: null, parOu: null, verrous: [], annuler: [], points: [] };
    return {
      async interroger(sql, v = []) {
        requetes.push({ sql, valeurs: v, role: cx.role });
        if (sql === SQL_CATALOGUE_RELATIONS || sql === SQL_CATALOGUE_FONCTIONS) return { rows: [] };
        if (/^begin/.test(sql)) return { rows: [] };
        if (sql.startsWith('set local role ')) { cx.role = sql.slice('set local role '.length); return { rows: [] }; }
        if (sql.startsWith("select set_config('app.espace_id'")) { [cx.espace, cx.utilisateur] = v; cx.parOu = v[4]; return { rows: [] }; }
        if (sql === 'commit') { cx.annuler = []; cx.points = []; relacher(cx); return { rows: [] }; }
        // Points de sauvegarde : « rollback to » défait tout ce qui a été écrit depuis le point (les verrous, eux, restent tenus, comme dans PostgreSQL).
        if (sql.startsWith('savepoint ')) { cx.points.push({ nom: sql.slice(10), n: cx.annuler.length }); return { rows: [] }; }
        if (sql.startsWith('rollback to savepoint ')) {
          const pt = [...cx.points].reverse().find((x) => x.nom === sql.slice(22)); if (!pt) throw new Error(`point inconnu : ${sql}`);
          while (cx.annuler.length > pt.n) cx.annuler.pop()();
          return { rows: [] };
        }
        if (sql.startsWith('release savepoint ')) { const i = cx.points.map((x) => x.nom).lastIndexOf(sql.slice(18)); if (i < 0) throw new Error(`point inconnu : ${sql}`); cx.points.splice(i); return { rows: [] }; }
        if (sql === 'rollback') { for (const f of cx.annuler.reverse()) f(); cx.annuler = []; relacher(cx); return { rows: [] }; }
        const e = etatDe(cx.espace);
        const ajouter = (liste, ligne) => { liste.push(ligne); cx.annuler.push(() => liste.splice(liste.indexOf(ligne), 1)); return ligne; };
        if (sql.startsWith('select pg_advisory_xact_lock')) { await prendre(cx, v[0]); return { rows: [] }; }
        if (sql === SQL_REGLES_ACTIVES) {
          const retirees = new Set(e.journal.filter((j) => j.geste === 'retiree').map((j) => j.regle_id));
          return { rows: e.regles.filter((r) => !retirees.has(r.id)).sort((a, b) => a.numero - b.numero).map((r) => ({ regle_id: r.id, numero: r.numero, debut_objet_compare: r.compare, etiquette: r.etiquette })) };
        }
        if (sql === SQL_ETIQUETTES) return { rows: e.etiquettes };
        if (sql.startsWith('select p.id, p.courriel_id, p.raison_non_gardee from public.courrier_pieces')) {
          const p = e.pieces.get(v[0]); return { rows: p ? [{ id: p.id, courriel_id: p.courriel_id, raison_non_gardee: p.raison_non_gardee }] : [] };
        }
        if (sql.startsWith('select t.id from public.courrier_tris t where t.piece_id = $1 order by')) {
          const t = e.tris.filter((x) => x.piece_id === v[0]).sort((a, b) => b.ordre - a.ordre)[0]; return { rows: t ? [{ id: t.id }] : [] };
        }
        if (sql.startsWith('select x.id, x.proposition, x.regle_id from public.courrier_propositions')) {
          const p = e.propositions.filter((x) => x.piece_id === v[0]).sort((a, b) => b.ordre - a.ordre)[0]; return { rows: p ? [{ id: p.id, proposition: p.proposition, regle_id: p.regle_id }] : [] };
        }
        if (sql.startsWith('insert into public.courrier_tris')) {
          if (cx.role !== 'porte') { throw Object.assign(new Error('permission refusée'), { code: '42501' }); }
          if (e.rangements.some((r) => !r.erreur && e.tris.some((t) => t.id === r.tri_id && t.piece_id === v[1]))) throw Object.assign(new Error('x'), { code: 'P0001', detail: 'piece_rangee' });
          if (/\bmotif\b/.test(sql)) {
            if (sansMotif) throw Object.assign(new Error('colonne inconnue'), { code: '42703' });
            if (refusMotif) throw Object.assign(new Error('x'), refusMotif);
          }
          const dernier = e.propositions.filter((x) => x.piece_id === v[1]).sort((a, b) => b.ordre - a.ordre)[0];
          if ((dernier?.id ?? null) !== v[3] || (dernier?.proposition ?? null) !== v[4] || (dernier?.regle_id ?? null) !== v[5]) throw Object.assign(new Error('x'), { code: 'P0001', detail: 'proposition_perimee' });
          const t = ajouter(e.tris, { id: uuidSuivant(), ordre: ++e.ordre, courriel_id: v[0], piece_id: v[1], etiquette: v[2], proposition_id: v[3], etiquette_proposee: v[4], regle_id: v[5], juste: v[6], ...(v.length > 7 ? { motif: v[7] } : {}), par: cx.utilisateur, par_ou: cx.parOu });
          return { rows: [{ id: t.id }] };
        }
        if (sql.startsWith('select r.id from public.courrier_regles r where r.debut_objet_compare = $1')) {
          const retirees = new Set(e.journal.filter((j) => j.geste === 'retiree').map((j) => j.regle_id));
          const r = e.regles.find((x) => x.compare === v[0] && !retirees.has(x.id)); return { rows: r ? [{ id: r.id }] : [] };
        }
        if (sql.startsWith('select coalesce(max(numero), 0) + 1 as numero')) return { rows: [{ numero: Math.max(0, ...e.regles.map((r) => r.numero)) + 1 }] };
        if (sql.startsWith('insert into public.courrier_regles (numero')) {
          if (e.regles.some((r) => r.numero === v[0])) throw Object.assign(new Error('doublon'), { code: '23505' });
          const r = ajouter(e.regles, { id: uuidSuivant(), numero: v[0], debut: v[1], compare: v[2], etiquette: v[3], par: cx.utilisateur, par_ou: cx.parOu });
          return { rows: [{ id: r.id }] };
        }
        if (sql.startsWith('insert into public.courrier_regles_journal')) {
          if (e.journal.some((j) => j.regle_id === v[0] && j.geste === v[1])) throw Object.assign(new Error('doublon'), { code: '23505' });
          ajouter(e.journal, { regle_id: v[0], geste: v[1], par: cx.utilisateur }); return { rows: [] };
        }
        if (sql.startsWith('select r.id, exists (select 1 from public.courrier_regles_journal')) {
          const r = e.regles.find((x) => x.id === v[0]); return { rows: r ? [{ id: r.id, retiree: e.journal.some((j) => j.regle_id === r.id && j.geste === 'retiree') }] : [] };
        }
        if (sql.startsWith('select p.id as piece_id, p.courriel_id, p.raison_non_gardee, c.objet from public.courrier_pieces')) {
          const triees = new Set(e.tris.map((t) => t.piece_id));
          return { rows: [...e.pieces.values()].filter((p) => !triees.has(p.id)).sort((a, b) => (a.id < b.id ? -1 : 1)).map((p) => ({ piece_id: p.id, courriel_id: p.courriel_id, raison_non_gardee: p.raison_non_gardee, objet: e.courriels.get(p.courriel_id).objet })) };
        }
        if (sql.startsWith('select 1 from public.courrier_tris t where t.piece_id = $1 limit 1')) return { rows: e.tris.some((t) => t.piece_id === v[0]) ? [{ x: 1 }] : [] };
        if (sql.startsWith('insert into public.courrier_propositions')) {
          if (e.tris.some((t) => t.piece_id === v[1]) && cx.role === 'porte') throw Object.assign(new Error('x'), { code: 'P0001', detail: 'proposition_figee' });
          ajouter(e.propositions, { id: uuidSuivant(), ordre: ++e.ordre, courriel_id: v[0], piece_id: v[1], proposition: v[2], regle_id: v[3], role: cx.role }); return { rows: [] };
        }
        // ——— PR 4 : le pont vers Achats (fichier de la pièce, rangements, porte d'Achats, export).
        if (sql.startsWith('select p.courriel_id, p.nom_fichier, p.type_mime, p.fichier_path, c.recu_le')) {
          const p = e.pieces.get(v[0]); return { rows: p ? [{ courriel_id: p.courriel_id, nom_fichier: p.nom_fichier, type_mime: p.type_mime, fichier_path: p.fichier_path, recu_le: p.recu_le }] : [] };
        }
        if (sql.startsWith('select t.etiquette from public.courrier_rangements r join public.courrier_tris t')) {
          const r = e.rangements.filter((x) => !x.erreur && e.tris.some((t) => t.id === x.tri_id && t.piece_id === v[0])).sort((a, b) => b.ordre - a.ordre)[0];
          return { rows: r ? [{ etiquette: e.tris.find((t) => t.id === r.tri_id).etiquette }] : [] };
        }
        if (sql.startsWith('select t.id, t.piece_id, t.etiquette from public.courrier_tris t where t.id = $1')) {
          const t = e.tris.find((x) => x.id === v[0]); return { rows: t ? [{ id: t.id, piece_id: t.piece_id, etiquette: t.etiquette }] : [] };
        }
        if (sql.startsWith('insert into public.courrier_rangements')) {
          if (cx.role !== 'porte') throw Object.assign(new Error('permission refusée'), { code: '42501' });
          const tri = e.tris.find((x) => x.id === v[0]);
          if (!tri) throw Object.assign(new Error('x'), { code: 'P0001', detail: 'tri_perime' });
          const dernier = e.tris.filter((x) => x.piece_id === tri.piece_id).sort((a, b) => b.ordre - a.ordre)[0];
          if (dernier.id !== tri.id) throw Object.assign(new Error('x'), { code: 'P0001', detail: 'tri_perime' });
          if (!v[6] && e.rangements.some((r) => r.tri_id === tri.id && !r.erreur)) throw Object.assign(new Error('x'), { code: 'P0001', detail: 'deja_range' });
          ajouter(e.rangements, { id: uuidSuivant(), ordre: ++e.ordre, tri_id: v[0], cible_id: v[1], texte: v[2], texte_court: v[3], lien_libelle: v[4], lien_cible: v[5], erreur: v[6], par: cx.utilisateur, par_ou: cx.parOu });
          return { rows: [] };
        }
        if (sql.startsWith('select s.id, s.facture_id, ') && sql.includes(' from public.factures_scans s where s.source_nom = $1 and s.source_ref = $2')) {
          const s = e.scans.find((x) => x.source_nom === v[0] && x.source_ref === v[1]); return { rows: s ? [{ id: s.id, facture_id: s.facture_id }] : [] };
        }
        if (sql.startsWith('insert into public.factures_scans')) {
          if (cx.role !== 'porte') throw Object.assign(new Error('permission refusée'), { code: '42501' });
          if (e.course) { e.course = false; e.scans.push({ id: uuidSuivant(), facture_id: uuidSuivant(), source_nom: v[0], source_ref: v[1], fichier_path: v[2], piece_jointe: v[3], extraction_erreur: v[4], par: 'autre appel' }); }
          if (e.scans.some((x) => x.source_nom === v[0] && x.source_ref === v[1])) throw Object.assign(new Error('doublon'), { code: '23505' });
          const s = ajouter(e.scans, { id: uuidSuivant(), facture_id: uuidSuivant(), source_nom: v[0], source_ref: v[1], fichier_path: v[2], piece_jointe: v[3], extraction_erreur: v[4], par: cx.utilisateur, par_ou: cx.parOu });
          return { rows: [{ id: s.id, facture_id: s.facture_id }] };
        }
        if (sql.startsWith("select to_regclass('public.v_achats_supprimes')")) return { rows: [{ ok: true }] };
        if (sql.startsWith('select b.id, ') && sql.includes('b.fichier_path = any($1::text[])')) {   // le même fichier déjà rangé comme bon
          const b = e.bls.filter((x) => v[0].includes(x.fichier_path)).map((x) => ({ id: x.id, supprime: e.blSupprimes.has(x.id) })).sort((a, c) => Number(a.supprime) - Number(c.supprime))[0];
          return { rows: b ? [b] : [] };
        }
        if (sql.startsWith('select exists (select 1 from public.v_achats_supprimes')) return { rows: [{ supprime: e.blSupprimes.has(v[0]) }] };
        if (sql.startsWith('select b.id from public.achats_bl_recus b')) {
          const b = e.bls.find((x) => x.source_nom === v[0] && x.source_ref === v[1]); return { rows: b ? [{ id: b.id }] : [] };
        }
        if (sql.startsWith('insert into public.achats_bl_recus')) {
          if (cx.role !== 'porte') throw Object.assign(new Error('permission refusée'), { code: '42501' });
          if (e.course) { e.course = false; e.bls.push({ id: uuidSuivant(), source_nom: v[0], source_ref: v[1] }); }
          if (e.bls.some((x) => x.source_nom === v[0] && x.source_ref === v[1])) throw Object.assign(new Error('doublon'), { code: '23505' });
          const b = ajouter(e.bls, { id: uuidSuivant(), source_nom: v[0], source_ref: v[1], courriel: v[2], piece: v[3], fichier_path: v[4], nom_fichier: v[5], type_mime: v[6], recu_le: v[7], par: cx.utilisateur });
          return { rows: [{ id: b.id }] };
        }
        if (sql.startsWith('select v.piece_id, v.courriel_id, v.recu_le, v.objet')) {
          if (v[0] < 1) throw new Error('limite attendue');
          const lignes = [...e.pieces.values()].map((p) => {
            const tris = e.tris.filter((t) => t.piece_id === p.id).sort((a, b) => b.ordre - a.ordre); const t = tris[0] ?? null;
            const rg = t ? e.rangements.filter((r) => r.tri_id === t.id).sort((a, b) => b.ordre - a.ordre)[0] ?? null : null;
            const pr = e.propositions.filter((x) => x.piece_id === p.id).sort((a, b) => b.ordre - a.ordre)[0] ?? null;
            const r = pr?.regle_id ? e.regles.find((x) => x.id === pr.regle_id) : null;
            return { piece_id: p.id, courriel_id: p.courriel_id, recu_le: p.recu_le, objet: e.courriels.get(p.courriel_id)?.objet ?? null, nom_fichier: p.nom_fichier, proposition: pr?.proposition ?? null,
              proposition_regle_numero: r?.numero ?? null, tri_id: t?.id ?? null, tri_etiquette: t?.etiquette ?? null, tri_juste: t?.juste ?? null, tri_par: t?.par ?? null, tri_le: t ? new Date(0) : null,
              rangement_cible_module: rg && !rg.erreur ? 'achats' : null, rangement_cible_id: rg && !rg.erreur ? rg.cible_id : null, rangement_texte_court: rg && !rg.erreur ? rg.texte_court : null, rangement_erreur: rg?.erreur ?? null };
          });
          return { rows: lignes.slice(0, v[0]) };
        }
        if (sql.startsWith('select r.numero, r.debut_objet, r.etiquette, r.cree_le, r.cree_par from public.courrier_regles r')) {
          return { rows: [...e.regles].sort((a, b) => a.numero - b.numero).slice(0, v[0]).map((r) => ({ numero: r.numero, debut_objet: r.debut, etiquette: r.etiquette, cree_le: new Date(0), cree_par: r.par })) };
        }
        if (sql.startsWith('select r.numero, j.geste, j.cree_le, j.cree_par from public.courrier_regles_journal j')) {
          return { rows: e.journal.slice(0, v[0]).map((j) => ({ numero: e.regles.find((r) => r.id === j.regle_id)?.numero ?? null, geste: j.geste, cree_le: new Date(0), cree_par: j.par })) };
        }
        if (sql.startsWith('select c.id, c.recu_le, c.objet from public.courrier_courriels c where not exists')) {
          const avec = new Set([...e.pieces.values()].map((p) => p.courriel_id));
          return { rows: [...e.courriels.values()].filter((c) => !avec.has(c.id)).slice(0, v[0]).map((c) => ({ id: c.id, recu_le: new Date(0), objet: c.objet })) };
        }
        throw new Error(`requête inattendue : ${sql}`);
      },
      liberer() { relacher(cx); },
    };
  };
  /** Pose directement un e-mail et ses pièces (sans proposition). */
  function poser(espace, { objet = 'Objet (inventé)', pieces = [null], type = 'application/pdf', stockage = null } = {}) {
    const e = etatDe(espace);
    const c = { id: uuidSuivant(), objet };
    e.courriels.set(c.id, c);
    const ids = pieces.map((raison, i) => {
      const id = uuidSuivant();
      const p = { id, courriel_id: c.id, rang: i + 1, raison_non_gardee: raison, nom_fichier: `piece-${i + 1}.pdf`, type_mime: raison ? null : type, fichier_path: raison ? null : `courrier/1/${'a'.repeat(8)}${i}/${i + 1}`, recu_le: new Date(0) };
      e.pieces.set(p.id, p);
      if (stockage && p.fichier_path) stockage.poser(p.fichier_path, Buffer.from('%PDF-1.7 essai (inventé)'), 'application/pdf');
      return p.id;
    });
    return { courriel: c.id, pieces: ids };
  }
  return { ouvrir, etatDe, poser, requetes, ouvertures: () => ouvertures };
}

/** Faux stockage : clé « dossier/chemin » → { contenu, contentType } ; `ecrire` sans remplacer refuse un chemin déjà pris (409, comme le vrai) ; les appels sont gardés. */
export function fauxStockage() {
  const fichiers = new Map(); const appels = [];
  return {
    fichiers, appels,
    poser(cle, contenu, contentType = 'application/pdf') { fichiers.set(cle, { contenu, contentType }); },
    async lire(bucket, nom) { appels.push(['lire', bucket, nom]); return fichiers.get(nom) ?? null; },
    async ecrire(bucket, nom, contenu, { contentType, remplacer }) {
      appels.push(['ecrire', bucket, nom, remplacer]);
      if (!remplacer && fichiers.has(nom)) throw new ErreurPorte(409, 'Duplicate', 'Le fichier existe déjà.');
      fichiers.set(nom, { contenu, contentType });
    },
  };
}

export function monterService({ base = fausseBase(), modules = MODULES, config = CONFIG, comptes = ['lea@exemple.test'], stockage = fauxStockage() } = {}) {
  const evenements = [];
  const service = creerServiceCourrierActions({ lireConfiguration: async () => config, ouvrirConnexion: base.ouvrir, lireModulesActifs: async () => modules, stockage, journal: (e) => evenements.push(e) });
  const ecran = (email = 'lea@exemple.test') => ({ voie: 'navigateur', email });
  const trier = (piece_id, etiquette, tri_vu = null, email) => service.executer(ecran(email), { action: 'courrier_trier', piece_id, etiquette, tri_vu });
  const ajouter = (debut_objet, etiquette, email) => service.executer(ecran(email), { action: 'courrier_ajouter_regle', debut_objet, etiquette });
  const retirer = (regle_id, email) => service.executer(ecran(email), { action: 'courrier_retirer_regle', regle_id });
  const reessayer = (tri_id, email) => service.executer(ecran(email), { action: 'courrier_reessayer_rangement', tri_id });
  const exporter = (email) => service.executer(ecran(email), { action: 'courrier_exporter' });
  return { base, service, evenements, ecran, trier, ajouter, retirer, reessayer, exporter, comptes, stockage };
}
export const refus = async (promesse) => { try { await promesse; } catch (e) { return e; } assert.fail('un refus était attendu'); };
export const propositionActuelle = (base, espace, pieceId) => base.etatDe(espace).propositions.filter((x) => x.piece_id === pieceId).sort((a, b) => b.ordre - a.ordre)[0] ?? null;
