// Le FAUX de la base et de la lecture pour la relecture par le code (brief B6b, migration 140). Mécanique seulement : lignes anonymes (« L1 », quantité 1, prix 100) ;
// la lecture du PDF est DONNÉE (fonction injectée), jamais une fausse page de PDF. Chaque requête est notée avec le rôle de sa transaction (pour vérifier qui lit et qui écrit).
export const JEROME = 'jerome.chevalier@gmail.com';
export const CONFIG = Object.freeze({ espace: 'espace-essai', bucket: 'seau-essai', base: 'base_essai' });
export const F1 = '11111111-1111-4111-8111-111111111111';
export const F2 = '22222222-2222-4222-8222-222222222222';
export const F3 = '33333333-3333-4333-8333-333333333333';
export const SCAN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SCAN_NEUF = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

export const ligne = (n, { ref = `L${n}`, quantite = 1, prix = 100, montant = prix * quantite } = {}) => ({
  id: `ligne-${n}`, position: n, reference_fournisseur: ref, designation: `L${n}`, quantite, unite: 'u', prix_unitaire_ht: prix, remise_pct: null, montant_ht: montant, taux_tva: 20,
});
export const detail = (l) => ({ ...l, valeur_lue_reference_fournisseur: l.reference_fournisseur, valeur_lue_designation: l.designation, valeur_lue_quantite: l.quantite,
  valeur_lue_unite: l.unite, valeur_lue_prix_unitaire_ht: l.prix_unitaire_ht, valeur_lue_remise_pct: l.remise_pct, valeur_lue_montant_ht: l.montant_ht,
  valeur_lue_taux_tva: l.taux_tva, champs_corriges: [], ajoutee_a_la_main: false, article_fournisseur_id: null });

/** Le scan affiché d'une facture : numéro N-1, 100 € HT, 20 € TVA, 120 € TTC, une ligne. */
export const scanAffiche = (plus = {}) => ({ id: SCAN, fichier_path: 'essai/f.pdf', numero: 'N-1', date_facture: '2026-01-02', fournisseur: 'Fournisseur essai', montant_ht: 100,
  montant_tva: 20, montant_ttc: 120, type_document: 'facture', extraction: { lecture: 'code', lignes_lues: [100], fournisseur: { siren: '000000001' } }, extraction_erreur: null, rang: 1, ...plus });

/** Une facture du faux monde. `etat` : statut, cles_a_jour, type_corrige, geste ; `main`, `tresorerie`, `negociations`, `sansArticle`, `derniere` (la dernière fiche). */
export function facture(plus = {}) {
  const lignes = plus.lignes ?? [ligne(1)];
  return {
    statut: 'a_valider', archivee: false, fournisseur_id: 'four-1', cles_a_jour: true, type_corrige: false, geste: false,
    main: false, tresorerie: false, tresorerieInstallee: true, negociations: 0, sansArticle: 0, derniere: null,
    affiche: scanAffiche(plus.affiche ?? {}), lignes, ...plus, ...(plus.affiche ? { affiche: scanAffiche(plus.affiche) } : {}),
  };
}

/** La lecture du jour (document lu par le code) : mêmes valeurs que le scan affiché, sauf ce qui est donné. */
export function lecture({ scan = {}, extraction = {}, lignes = [ligne(1)], ok = true, lecture: mode = 'code' } = {}) {
  if (!ok) return { ok: false };
  const s = { numero: 'N-1', date_facture: '2026-01-02', fournisseur: 'Fournisseur essai', montant_ht: 100, montant_tva: 20, montant_ttc: 120, type_document: 'facture', ...scan };
  return { ok: true, pages_positionnees: null, scan: { ...s, extraction: { lecture: mode, lignes_lues: lignes.map((l) => l.montant_ht), fournisseur: { siren: '000000001' }, ...extraction } }, lignes };
}

/**
 * Le faux monde : `factures` (id → facture), `lu` (id → lecture du jour, ou une fonction). Rend { ouvrirConnexion, stockage, lireFacture, journal, ecritures, ouvertures, requetes, monde }.
 * Options : installee (140 dans la base), erreurRelier (lève sur relier_lignes_relues), erreurFiche (lève sur la fiche), erreurInattendue (id → lève à l'état),
 * cadres (les réponses successives du comptage des cadres par nature : la table des cadres est alors « installée »). `utilisateurs` : app.utilisateur posé par chaque transaction.
 */
/**
 * B6c (141) : `installee141` (la fonction ligne_lue_touchee est dans la base : défaut NON, le monde de B6b) ; `erreurRemplacer` (lève sur relecture_code_remplacer_lignes, avec
 * `detail` et `hint`, comme la base). Par facture : `touchees` ({ position: raison }), `gesteFacture` (contestation, hausse, ligne ajoutée à la main), `reponsesBons`
 * ([{ bon_numero, lignes_du_bon }]), `corrections` ({ position: { montant_ht, champs_corriges, … } } : la valeur courante de la ligne). La désignation « normalisée par la base »
 * est ici le texte en minuscules, espaces réduits.
 */
// A18 (150) : options `installee150`, `regroupement` et `erreurRegroupement` (voir plus bas).
const normaliser = (t) => String(t ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export function fauxMonde({ factures = {}, lu = {}, installee = true, erreurRelier = null, erreurFiche = null, erreurInattendue = null, cadres = null, installee141 = false, erreurRemplacer = null, installee150 = false, regroupement = null, erreurRegroupement = null } = {}) {
  const ecritures = { scans: [], remplacements: [], fiches: [], journaux: [], relier: [], utilisateurs: [], reperes: [], regroupements: [] };
  const cadresSuivants = cadres ? [...cadres] : null;
  const requetes = [];
  const ouvertures = { n: 0 };
  const appelsIa = { n: 0 };
  const lignes = (rows) => ({ rows });
  async function ouvrirConnexion() {
    ouvertures.n += 1;
    let role = null;
    return {
      liberer() {},
      async interroger(sql, v = []) {
        requetes.push({ role, sql });
        const m = /^set local role (\w+)/.exec(sql);
        if (m) { role = m[1]; return lignes([]); }
        if (sql.startsWith("select set_config('app.espace_id'")) { ecritures.utilisateurs.push({ role, utilisateur: v[1], par_ou: v[4] }); return lignes([]); }
        if (/^(begin|commit|rollback|savepoint|release|set constraints)/.test(sql) || sql.startsWith('select set_config')) return lignes([]);
        if (sql.includes('pg_catalog') || sql.includes('information_schema') || /from pg_/.test(sql)) return lignes([]);
        if (sql.includes('relecture_code_toute_facture')) return lignes([{ installee_140: installee }]);
        if (sql.includes('relecture_factures()')) return lignes([{ ok: false }]);
        const f = factures[v[0]];
        // B6c (141)
        if (sql.includes("to_regprocedure('public.ligne_lue_touchee(uuid)')")) return lignes([{ installee_141: installee141 }]);
        if (sql.includes('as geste_facture')) return lignes([{ geste_facture: Boolean(f?.gesteFacture) }]);
        if (sql.includes('public.ligne_lue_touchee(l.id)')) return lignes((f?.lignes ?? []).map((l) => ({ id: l.id, position: l.position, raison: f.touchees?.[l.position] ?? null, designation_normalisee: normaliser(l.designation) })));
        if (sql.includes("a.niveau = 'bon'")) return lignes(f?.reponsesBons ?? []);
        if (sql.includes('public.normaliser_texte(e.val)')) return lignes(v[0].map((t, i) => ({ position: i + 1, d: normaliser(t) })));
        if (sql.includes('factures_noter_reperes')) { ecritures.reperes.push({ role, facture: v[0], sql, valeurs: v }); return lignes([{ r: { ok: true, notes: 0, archives: 0 } }]); }
        if (sql.includes('as cles_a_jour') && sql.includes('as geste')) {
          if (erreurInattendue && erreurInattendue === v[0]) throw new Error('panne inattendue');
          if (!f) return lignes([]);
          return lignes([{ statut: f.statut, archivee: f.archivee, fournisseur_id: f.fournisseur_id, cles_a_jour: f.cles_a_jour, type_corrige: f.type_corrige, geste: f.geste }]);
        }
        if (sql.includes('scan_affiche_facture')) return lignes(f?.affiche ? [f.affiche] : []);
        if (sql.includes('from public.lignes_facture_lues l where l.facture_id = $1 and l.archive_le is null order by')) return lignes(f?.lignes ?? []);
        if (sql.includes('from public.lignes_facture_detail')) return lignes((f?.lignes ?? []).map((l) => ({ ...detail(l), ...(f?.corrections?.[l.position] ?? {}) })));
        if (sql.includes("to_regclass('public.factures_a_la_main')")) return lignes([{ t: true }]);
        if (sql.includes('from public.factures_a_la_main')) return lignes([{ a_la_main: Boolean(f?.main) }]);
        if (sql.includes("to_regclass('public.tresorerie_lignes')")) return lignes([{ t: f ? f.tresorerieInstallee : true }]);
        if (sql.includes('from public.tresorerie_lignes')) { if (role !== 'porte') throw Object.assign(new Error('droit'), { code: '42501' }); return lignes([{ engagee: Boolean(f?.tresorerie) }]); }
        if (sql.includes('count(distinct h.id)')) return lignes([{ n: f?.negociations ?? 0 }]);
        if (sql.includes("to_regclass('public.factures_reperes')")) return lignes([{ t: Boolean(cadresSuivants) }]);
        if (sql.includes('from public.factures_reperes r where r.facture_id = $1 and r.archive_le is null group by r.nature')) return lignes(cadresSuivants.length > 1 ? cadresSuivants.shift() : cadresSuivants[0]);
        if (sql.includes('from public.v_relectures_code v where v.facture_id = $1 order by v.quand desc, v.journal_id desc limit 1')) return lignes(f?.derniere ? [f.derniere] : []);
        if (sql.includes('not exists (select 1 from public.lignes_facture_articles')) return lignes([{ n: f?.sansArticle ?? 0 }]);
        if (sql.includes('f.fichier_path = $1')) return lignes([]);
        if (sql.includes('pg_advisory_xact_lock') || sql.includes('for update')) return lignes([]);
        if (sql.startsWith('insert into public.factures_scans')) {
          ecritures.scans.push({ role, facture: String(v[0]).split('/')[0], ajout: JSON.parse(v[1]), source: v[2], type: v[3] });
          return lignes([{ id: SCAN_NEUF, bons: 0 }]);
        }
        if (sql.includes('relecture_code_remplacer_lignes')) {
          if (erreurRemplacer) throw erreurRemplacer;
          ecritures.remplacements.push({ role, facture: v[0], lignes: JSON.parse(v[1]), qui: v[2] });
          if (installee141 && f) {
            // Le mélange de 141 : une ligne touchée garde sa ligne (même identifiant, aucune écriture) ; les autres positions reçoivent les lignes lues aujourd'hui.
            const gardees = f.lignes.filter((l) => f.touchees?.[l.position]).map((l) => ({ ligne_id: l.id, position: l.position, raison: f.touchees[l.position] }));
            const archivees = f.lignes.length - gardees.length;
            f.lignes = JSON.parse(v[1]).map((l, i) => f.lignes.find((x) => x.position === i + 1 && f.touchees?.[i + 1]) ?? { ...ligne(i + 1), ...l, id: `neuve-${i + 1}`, position: i + 1 });
            return lignes([{ r: { archivees, posees: f.lignes.length - gardees.length, gardees, liens_reportes: 1, sans_article: 0 } }]);
          }
          if (f) f.lignes =JSON.parse(v[1]).map((l, i) => ({ ...ligne(i + 1), ...l, id: `neuve-${i + 1}`, position: i + 1 }));
          return lignes([{ r: { archivees: 1, posees: JSON.parse(v[1]).length, liens_reportes: 1, sans_article: 0 } }]);
        }
        if (sql.includes("journaliser_modification('factures', ")) {
          if (erreurFiche) throw erreurFiche;
          ecritures.fiches.push({ role, facture: v[0], qui: v[1], avant: JSON.parse(v[2]), apres: JSON.parse(v[3]) });
          return lignes([{}]);
        }
        if (sql.includes("journaliser_modification('factures_scans'")) { ecritures.journaux.push({ role, apres: JSON.parse(v[3]) }); return lignes([{}]); }
        // A18 (150) : `installee150` (la fonction est dans la base), `regroupement` (ce qu'elle rend), `erreurRegroupement` (elle lève).
        if (sql.includes('as installee_150')) return lignes([{ installee_150: installee150 }]);
        if (sql.includes('regroupement_suit_reference($1)')) {
          ecritures.regroupements.push({ role, facture: v[0], utilisateur: ecritures.utilisateurs.at(-1)?.utilisateur });
          if (erreurRegroupement) throw erreurRegroupement;
          return lignes([{ r: regroupement ?? { suivis: 0, regroupements: [], laisses: [] } }]);
        }
        if (sql.includes('relier_lignes_relues')) {
          ecritures.relier.push({ role, facture: v[0], utilisateur: ecritures.utilisateurs.at(-1)?.utilisateur });
          if (erreurRelier) throw erreurRelier;
          return lignes([{ r: { reliees: 1, articles_crees: 0, carnets_refaits: false } }]);
        }
        if (sql.includes('from public.factures_identite i where ($1::uuid is null')) {
          const ids = Object.keys(factures).sort().filter((id) => (!v[0] || factures[id].fournisseur_id === v[0]) && (!v[1] || id > v[1]));
          return lignes(ids.slice(0, v[2]).map((id) => ({ id })));
        }
        if (sql.includes('where i.id = any($1::uuid[])')) return lignes(v[0].filter((id) => factures[id]).map((id) => ({ id })));
        if (sql.includes('from public.v_relectures_code v where v.facture_id = $1 and v.journal_id = $2')) return lignes(ecritures.fiches.filter((x) => x.facture === v[0]).slice(0, 1).map((x) => ({ facture_id: x.facture, journal_id: v[1], resultat: x.apres.resultat, lignes_avant: x.avant.lignes, lignes_apres: x.apres.lignes,
          // B6c : les colonnes que la vue de 140 rend déjà (raisons, lecture du jour, lignes gardées, signalements), servies seulement quand 141 est « installée » dans ce monde.
          ...(installee141 ? { raisons: x.apres.raisons, lecture_du_jour: x.apres.lecture_du_jour, lignes_gardees: x.apres.lignes_gardees, signalements: x.apres.signalements } : {}) })));
        if (sql.includes('from public.v_relectures_code v where v.facture_id = $1 order by')) return lignes(ecritures.fiches.filter((x) => x.facture === v[0]).map((x) => ({ facture_id: x.facture, resultat: x.apres.resultat })));
        if (sql.includes('from public.v_relectures_code_a_reprendre')) {
          if (!installee141) return lignes([]);
          // B6c : comme la vue de 140, la DERNIÈRE fiche de chaque facture, si elle porte un signalement.
          const dernieres = new Map(ecritures.fiches.map((x) => [x.facture, x]));
          return lignes([...dernieres.values()].filter((x) => (x.apres.signalements ?? []).length).map((x) => ({ facture_id: x.facture, resultat: x.apres.resultat, raisons: x.apres.raisons, signalements: x.apres.signalements })));
        }
        throw new Error(`requête inattendue dans le faux : ${sql.slice(0, 80)}`);
      },
    };
  }
  // Le fichier d'une facture porte son identifiant (essai/<id>.pdf) : la lecture injectée sait ainsi quelle facture elle « lit ». Un fichier absent : `sansFichier`.
  for (const [id, f] of Object.entries(factures)) if (f.affiche && !f.sansChemin) f.affiche.fichier_path = `essai/${id}.pdf`;
  const stockage = { lus: [], async lire(seau, chemin) { this.lus.push(chemin); const id = /essai\/([0-9a-f-]+)\.pdf/.exec(chemin)?.[1]; return factures[id]?.sansFichier ? null : { contenu: Buffer.from(id ?? '') }; } };
  async function lireFacture({ fichier, client, modele }) {
    const id = Buffer.from(fichier.octets).toString();
    const l = typeof lu[id] === 'function' ? lu[id]() : lu[id];
    // « Seule l'IA saurait lire » : la lecture essaie le client reçu ; la porte fermée lève, aucun appel ne part (le compteur ne bouge que si un vrai client répondait).
    if (l === 'ia') { try { await client.completer({ modele }); appelsIa.n += 1; } catch { /* porte fermée */ } return { ok: false }; }
    if (l instanceof Error) throw l;
    return l ?? lecture();
  }
  return { ouvrirConnexion, stockage, lireFacture, ecritures, requetes, ouvertures, appelsIa, monde: factures };
}
