// A10 (22/12/2026) : l'étoile IA à l'écran, tests STATIQUES et de logique (aucun navigateur, aucun réseau). Critères S13 (textes et mots interdits), S14 (export, côté écran),
// S17 (un seul bouton « Valider » dans l'étape Chantiers) du brief specs/achats-articles/briefs/ETOILE-IA-a-l-ecran.md. Données inventées (exemple.test, 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXTES_LIEN_IA, TEXTES_ETOILE, ETIQUETTES_ETAT, TEXTES_VALIDER, TEXTES_BON, TEXTES_ETAPE_IA, LU_PAR_RAISON, MODES_ETOILE, MOTS_INTERDITS, MOTS_LIEN_PAS_DE_BL, MOTS_LIEN_PAS_DE_BL_AUTO, MOTS_LIEN_CATEGORIE_ARTICLE_AUTO, MOTS_LIEN_COMPTE_ARTICLE, MOTS_LIEN_COMPTE_FACTURE, designationCourte, MOTS_LIEN_TEXTE_LU, NOMS_CASES, NOMS_CASES_ARTICLE, de, modeDecrit } from '../js/modules/regles/textes.js';
import { creerDonneesRegles, fournisseurValide } from '../js/modules/regles/donnees.js';
import { inscriptionsRegles, csvTableRegles, TABLES_EXPORT, MESSAGE_COUPE } from '../js/modules/regles/export.js';
import { lusParBon } from '../js/modules/achatsfactures/affectation-donnees.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
/** Le code sans ses commentaires (lignes qui commencent par //, * ou /**). */
const code = (chemin) => lire(chemin).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
const F1 = '11111111-1111-4111-8111-111111111111';

/** Tous les textes du fichier, fonctions appelées avec un nom d'exemple. */
function tousLesTextes() {
  const sortie = [];
  const prendre = (v) => {
    if (typeof v === 'string') sortie.push(v);
    else if (typeof v === 'function') sortie.push(String(v('Fournisseur A', 'Chantier')));
    else if (v && typeof v === 'object') for (const x of Object.values(v)) prendre(x);
  };
  for (const o of [TEXTES_LIEN_IA, TEXTES_ETOILE, ETIQUETTES_ETAT, TEXTES_VALIDER, TEXTES_BON, TEXTES_ETAPE_IA, MODES_ETOILE, NOMS_CASES, NOMS_CASES_ARTICLE]) prendre(o);
  return sortie;
}

describe('S13 textes et mots interdits', () => {
  test('S13 textes et mots interdits : aucun texte du composant ne contient un mot banni ; « Proposé » (AF5a) reste permis', () => {
    const textes = tousLesTextes();
    assert.ok(textes.length > 30);
    for (const t of textes) for (const m of MOTS_INTERDITS) assert.ok(!m.test(t), `« ${t} » : ${m}`);
    assert.ok(!MOTS_INTERDITS.some((m) => m.test(TEXTES_BON.proposeLu('chantier A'))), '« Proposé, lu sur le bon » reste permis');
    assert.ok(MOTS_INTERDITS.some((m) => m.test('Propose ce chantier')), 'le verbe « Propose » en tête est banni');
  });
  test('S13 aucun prénom dans les textes ni dans les fichiers du composant', () => {
    const prenoms = /\b(Jérôme|Jerome|Gilles|Jana|Ingrid|Sandrine|Charles)\b/;
    for (const t of tousLesTextes()) assert.ok(!prenoms.test(t), t);
    for (const f of ['js/modules/regles/etoile.js', 'js/modules/regles/textes.js', 'js/modules/regles/donnees.js', 'js/modules/regles/export.js', 'js/modules/regles/liste-choix.js', 'js/modules/regles/etoile-lien.js']) assert.ok(!prenoms.test(lire(f)), f);
  });
  test('S13 le composant n\'écrit aucun texte en dur : tout vient de textes.js', () => {
    const c = code('js/modules/regles/etoile.js');
    // Une chaîne de l'écran contiendrait une espace et une lettre accentuée, ou une apostrophe typographique : aucune dans le code du composant.
    const chaines = [...c.matchAll(/'([^'\n]*)'/g)].map((m) => m[1]);
    for (const s of chaines) assert.ok(!/[’«»]|[éèêàùç].*\s|\s.*[éèêàùç]/.test(s), `texte en dur dans etoile.js : « ${s} »`);
    assert.ok(c.includes("from './textes.js'"));
  });
  test('S13 mots exacts des dessins : titre « Réglage de / d’ … pour : … », « (choix actuel) », « ✓ Réglage enregistré. », fiabilité, lecture seule, absents', () => {
    assert.equal(TEXTES_ETOILE.titre('Fournisseur A', 'Chantier'), 'Réglage de Fournisseur A pour : Chantier');
    assert.equal(TEXTES_ETOILE.titre('Abram', 'Chantier'), 'Réglage d’Abram pour : Chantier');
    assert.equal(de('Hôtel B'), 'd’Hôtel B');
    assert.equal(TEXTES_ETOILE.choixActuel, '(choix actuel)');
    assert.equal(TEXTES_ETOILE.enregistre, '✓ Réglage enregistré.');
    assert.equal(TEXTES_ETOILE.fiabiliteTitre, 'Fiabilité de l’IA pour ce fournisseur :');
    // Dessin 05 : les deux phrases de fiabilité.
    assert.equal(TEXTES_ETOILE.fiabilitePhrase(17, 20), '17 suggestions IA sur les 20 dernières ont été validées');
    assert.equal(TEXTES_ETOILE.fiabilitePhrase(1, 1), '1 suggestion IA sur la dernière a été validée');
    assert.equal(TEXTES_ETOILE.fiabilitePhrase(0, 0), null);
    // Dessin 03 corrigé : titre du cadre, « Pour les prochaines factures de … : », les trois choix et leur phrase.
    assert.equal(TEXTES_ETOILE.titre('Fournisseur A', NOMS_CASES_ARTICLE.chantier), 'Réglage de Fournisseur A pour : le chantier');
    assert.equal(TEXTES_ETOILE.pourProchaines('Fournisseur A'), 'Pour les prochaines factures de Fournisseur A :');
    // 27/12/2026 : les noms et les explications du menu.
    const noms = ['Remplissage et validation automatiques', 'Remplissage automatique', 'Pas de remplissage'];
    assert.deepEqual(MODES_ETOILE.map((m) => m.libelle), noms);
    assert.deepEqual(MODES_ETOILE.map((m) => m.long), noms);
    assert.deepEqual(['auto', 'manuel', 'sans_ia'].map((m) => TEXTES_LIEN_IA.choix[m]), ['Tu n’as rien à faire.', 'À toi de valider.', 'À toi de choisir.']);
    assert.equal(TEXTES_ETOILE.explication('auto', { exemple: 'Aucun chantier' }), 'Tu n’as rien à faire (aujourd’hui : « Aucun chantier »).');
    assert.equal(TEXTES_ETOILE.explication('manuel', { exemple: 'chantier A' }), 'À toi de valider (aujourd’hui : « chantier A »).');
    assert.equal(TEXTES_ETOILE.explication('manuel'), 'À toi de valider.');
    assert.equal(TEXTES_ETOILE.explication('sans_ia', { exemple: 'chantier A' }), 'À toi de choisir.');
    assert.equal(TEXTES_ETOILE.suiteEnregistre('auto', 'Fournisseur A'), 'Les prochaines factures de Fournisseur A seront validées automatiquement, sauf si l’IA hésite ou que la facture est inhabituelle.');
    assert.equal('aide' in TEXTES_ETOILE, false, 'la phrase « Valider confirme d’un coup… » est périmée (variante B)');
    assert.equal(TEXTES_BON.luDepot('dépot'), 'Lu sur le bon : « dépot » (pas un chantier)');
    assert.equal(LU_PAR_RAISON.depot, TEXTES_BON.luDepot);
    assert.equal(TEXTES_ETAPE_IA.resume(6, 3), '6 bons · 3 propositions');
    assert.equal(TEXTES_ETAPE_IA.resume(1, 1), '1 bon · 1 proposition');
    assert.equal(ETIQUETTES_ETAT.ancienCircuit, 'validée par l’ancien circuit');
    assert.equal(TEXTES_ETOILE.fiabiliteVide, 'Personne n’a encore validé ou corrigé une suggestion de l’IA pour ce fournisseur.');
    assert.equal(TEXTES_ETOILE.lectureSeule, 'Tu peux voir ce réglage, pas le changer.');
    assert.equal(TEXTES_ETOILE.nonInstalle, 'Les réglages de l’IA ne sont pas encore disponibles ici : tu valides toi-même.');
    assert.equal(TEXTES_ETOILE.encartPhrase('Fournisseur A'), 'Ces réglages valent pour les prochaines factures de Fournisseur A. Les anciens réglages restent dans l’historique.');
    assert.equal(TEXTES_ETOILE.echec, 'Le réglage n’a pas pu être enregistré. Réessaie.');
    assert.equal(TEXTES_VALIDER.bouton(3), '✓ Valider les propositions (3)');
    assert.equal(TEXTES_VALIDER.bouton(1), '✓ Valider les propositions (1)');
    assert.equal(TEXTES_VALIDER.phrase, 'Rien d’enregistré avant ton clic');
    assert.deepEqual([ETIQUETTES_ETAT.aValider, ETIQUETTES_ETAT.auto, ETIQUETTES_ETAT.par('par toi')], ['à valider', 'validée automatiquement', 'validée par toi']);
    assert.equal(TEXTES_BON.proposeLu('CHANTIER A'), 'Proposé, lu sur le bon : « CHANTIER A »');
    assert.equal(TEXTES_BON.luSansChantier('Résidence'), 'Lu sur le bon : « Résidence » (aucun chantier de ce nom)');
    // L'auteur sans adresse : même mot que etiquetteCase (etat-ia.js).
    assert.ok(lire('js/modules/achatsfactures/etat-ia.js').includes('validée par l\'ancien circuit'));
  });
  test('S1 trois formes, dans l\'ordre du cadre ; un mode inconnu vaut « je valide moi-même » (défaut de la porte)', () => {
    assert.deepEqual(MODES_ETOILE.map((m) => [m.mode, m.aspect]), [['auto', 'pleine'], ['manuel', 'contour'], ['sans_ia', 'interdit']]);
    assert.equal(modeDecrit('n_importe_quoi').mode, 'manuel');
    const css = lire('css/achatscommun.css');
    assert.match(css, /\.etoile-ia-pleine \.icone\s*\{\s*fill:\s*currentColor/);
    assert.match(css, /\.etoile-ia\.a-faire\s*\{\s*color:\s*var\(--attention\)/);
    // S12 : taille des petits boutons, variables de thème seulement (aucune couleur écrite en dur).
    const bloc = css.slice(css.indexOf('A10 (22/12/2026)'));
    assert.match(bloc, /\.etoile-ia-bouton\s*\{[^}]*var\(--h-ctrl-petit\)/);
    assert.ok(!/#[0-9a-f]{3,8}\b/i.test(bloc), 'aucune couleur en dur');
  });
});

describe('28/12 menu de l\'étoile en phrases claires', () => {
  const article = { texte_lu: 'Sac de ciment 35 kg', article: 'Sac de ciment 35 kg' };
  test('en-tête, choix avec la valeur, « Aucun BL » (mots validés)', () => {
    const m = MOTS_LIEN_PAS_DE_BL_AUTO.clair(article, 'Fournisseur A');
    assert.equal(m.menuTitre.replace(/\u00a0/g, ' '), 'Les prochaines fois que Fournisseur A facture « Sac de ciment 35 kg », pour le bon de livraison :');
    assert.deepEqual([m.choix.auto, m.choix.manuel, m.choix.sans_ia], ['« Aucun BL » est mis tout seul. Tu n’as rien à faire.', '« Aucun BL » est proposé. Tu cliques pour valider.', 'La case reste vide. Tu choisis le bon de livraison.']);
    assert.match(MOTS_LIEN_PAS_DE_BL.clair(article, 'Fournisseur A').choix.auto, /sera installé/);
  });
  test('désignation : 40 caractères au plus, « … » seulement si coupée ; élision ; ligne sans désignation', () => {
    assert.equal(designationCourte('a'.repeat(40)), 'a'.repeat(40));
    assert.equal(designationCourte('a'.repeat(41)), `${'a'.repeat(40)}…`);
    assert.match(MOTS_LIEN_COMPTE_ARTICLE.clair(article, 'Abram').menuTitre, /^Les prochaines fois qu’Abram facture «\u00a0/);
    assert.equal(MOTS_LIEN_CATEGORIE_ARTICLE_AUTO.clair({ texte_lu: 'ligne sans désignation', article: null }, 'Fournisseur A').menuTitre, 'Les prochaines fois que Fournisseur A facture cet article, pour la catégorie :');
  });
  test('catégorie et compte : la valeur retenue, sinon « Ton choix » ; toute la facture', () => {
    assert.equal(MOTS_LIEN_CATEGORIE_ARTICLE_AUTO.clair({ ...article, valeur: 'Matériaux' }, 'A').choix.manuel, '« Matériaux » est proposé. Tu cliques pour valider.');
    assert.equal(MOTS_LIEN_COMPTE_ARTICLE.clair(article, 'A').choix.auto, 'Ton choix est mis tout seul. Tu n’as rien à faire.');
    const f = MOTS_LIEN_COMPTE_FACTURE.clair({ valeur: '601 · Achats' }, 'Fournisseur A');
    assert.equal(f.menuTitre, 'Pour les prochaines factures de Fournisseur A, le compte de la facture :');
    assert.equal(f.choix.sans_ia, 'Rien n’est proposé. Tu choisis le compte.');
  });
  test('chantier, agence, personne : « une facture de … porte « texte » », avec la valeur retenue', () => {
    const c = MOTS_LIEN_TEXTE_LU.chantier.clair({ texte_lu: 'RES LES PINS', valeur: 'Chantier A' }, 'Abram');
    assert.equal(c.menuTitre.replace(/\u00a0/g, ' '), 'Les prochaines fois qu’une facture d’Abram porte « RES LES PINS », pour le chantier :');
    assert.equal(c.choix.auto, '« Chantier A » est mis tout seul. Tu n’as rien à faire.');
    for (const m of Object.values(MOTS_LIEN_TEXTE_LU)) assert.ok(m.clair({ texte_lu: 'b'.repeat(200) }, 'A').menuTitre.includes(`${'b'.repeat(40)}…\u00a0»`));
    assert.equal(MOTS_LIEN_TEXTE_LU.agence.clair({ texte_lu: 'x' }, 'A').choix.sans_ia, 'Rien n’est proposé. Tu choisis l’agence.');
    assert.equal(MOTS_LIEN_TEXTE_LU.personne.clair({ texte_lu: 'x', sansAuto: true, mots: { choix: { auto: 'Pas encore.' } } }, 'A').choix.auto, 'Pas encore.');
  });
});

// 23/12/2026 (décision du propriétaire, liste de choix unique) : le bouton du bas reste le seul qui valide TOUT ; chaque proposition a en plus sa coche verte, écrite une fois dans le gabarit.
describe('S17 un seul bouton Valider (statique)', () => {
  test('S17 un seul bouton Valider (statique) : l\'étape Chantiers n\'a qu\'un bouton « Valider les propositions », plus aucun « ✓ Valider » par bon', () => {
    const etape = code('js/modules/achatsfactures/affectation-etape.js');
    assert.equal((etape.match(/action: 'valider-propositions'/g) ?? []).length, 1);
    assert.ok(!/'valider-proposition'/.test(etape), 'plus de bouton par bon');
    assert.ok(!/MOTS_PROPOSITION\.valider/.test(etape));
    assert.equal((code('js/modules/regles/liste-choix.js').match(/action: 'valider-case'/g) ?? []).length, 1, 'la coche verte : le gabarit seulement');
    assert.ok(!/coche-valider/.test(etape));
    assert.ok(!lire('js/modules/achatsfactures/affectation-mots.js').includes("'✓ Valider'"));
    // La fiche fournisseur : aucun bouton « Valider ».
    assert.equal((etape.match(/TEXTES_VALIDER\.bouton/g) ?? []).length, 1);
    assert.ok(!/Valider/.test(code('js/modules/achatscommun/fiche-fournisseur.js')));
  });
});

describe('Portes du moteur, côté écran (donnees.js)', () => {
  const faux = (reponses) => {
    const appels = [];
    return { appels, actions: { appelerActionMetier: async (nom, corps) => { appels.push([nom, corps]); const r = reponses[nom]; if (r instanceof Error) throw r; return r; } } };
  };
  const erreur = (code, message = 'refus') => Object.assign(new Error(message), { code });

  test('S2 lire et régler passent par regles_lire et regles_regler avec le mode montré (mode_attendu)', async () => {
    const f = faux({ regles_lire: { ok: true, installe: true, reglages: [{ case_code: 'agence', mode: 'auto' }, { case_code: 'chantier', mode: 'sans_ia', par_defaut: false }] }, regles_regler: { ok: true } });
    const d = creerDonneesRegles({ actions: f.actions });
    assert.deepEqual(await d.lireReglage(F1, 'chantier'), { etat: 'ok', mode: 'sans_ia', parDefaut: false });
    await d.regler(F1, 'chantier', 'manuel', 'sans_ia');
    assert.deepEqual(f.appels, [['regles_lire', { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1 }],
      ['regles_regler', { module: 'achatsfactures', cible_type: 'fournisseur', cible_cle: F1, case_code: 'chantier', mode: 'manuel', mode_attendu: 'sans_ia' }]]);
  });
  test('S8 tables absentes, Supabase, porte pas encore là : « non installé » ; fournisseur inconnu ; panne : « illisible » (jamais d\'exception)', async () => {
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_lire: { ok: true, installe: false } }).actions }).lireReglage(F1)).etat, 'non_installe');
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_lire: erreur('non_disponible') }).actions }).lireReglage(F1)).etat, 'non_installe');
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_lire: erreur('cible_inconnue') }).actions }).lireReglage(F1)).etat, 'sans_fournisseur');
    assert.equal((await creerDonneesRegles({ actions: faux({}).actions }).lireReglage('pas-un-uuid')).etat, 'sans_fournisseur');
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_lire: erreur('base_injoignable') }).actions }).lireReglage(F1)).etat, 'illisible');
    assert.equal(fournisseurValide(F1), true);
  });
  test('S3 la fiabilité vient de la porte regles_cases_fiabilite (jamais recalculée) ; sans tables : 0 sur 0', async () => {
    const f = faux({ regles_cases_fiabilite: { ok: true, validees: 7, jugees: 9, validees_5: 4, jugees_5: 5 } });
    assert.deepEqual(await creerDonneesRegles({ actions: f.actions }).lireFiabilite(F1), { etat: 'ok', validees: 7, jugees: 9, validees_5: 4, jugees_5: 5 });
    assert.deepEqual(f.appels[0], ['regles_cases_fiabilite', { module: 'achatsfactures', case_code: 'chantier', fournisseur_id: F1 }]);
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_cases_fiabilite: erreur('non_installe') }).actions }).lireFiabilite(F1)).jugees, 0);
    assert.equal((await creerDonneesRegles({ actions: faux({ regles_cases_fiabilite: erreur('echec') }).actions }).lireFiabilite(F1)).etat, 'illisible');
  });
  test('les actions du moteur partent par la porte seulement (jamais au webhook d\'une base Supabase)', async () => {
    const { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } = await import('../js/os/actions-metier.js');
    for (const a of ['regles_lire', 'regles_regler', 'regles_cases_fiabilite', 'regles_exporter']) { assert.equal(ACTIONS_PAR_LA_PORTE[a], a); assert.ok(ACTIONS_PORTE_SEULEMENT.includes(a), a); }
  });
});

describe('S14 export des réglages (côté écran)', () => {
  test('S14 export des réglages : trois fichiers CSV (réglages, propositions, validations), une seule lecture de la porte, colonnes fixes', async () => {
    let lectures = 0;
    const donnees = { exporter: async () => { lectures += 1; return { installe: true, tronque: false, reglages: [{ ordre: 1, module: 'achatsfactures', case_code: 'chantier', cible_type: 'fournisseur', cible_cle: F1, mode: 'sans_ia' }], propositions: [], validations: [{ ordre: 1, juste: true }] }; } };
    const ins = inscriptionsRegles({ jour: () => '2026-12-22', donnees, maintenant: () => 1000 });
    assert.deepEqual(ins.map((i) => [i.module, i.table]), [['achatsfactures', 'Réglages de l’IA'], ['achatsfactures', 'Propositions de l’IA'], ['achatsfactures', 'Validations de l’IA']]);
    const fichiers = await Promise.all(ins.map((i) => i.fabriquer()));
    assert.equal(lectures, 1);
    assert.deepEqual(fichiers.map((f) => f.nom), ['reglages-ia-2026-12-22.csv', 'propositions-ia-2026-12-22.csv', 'validations-ia-2026-12-22.csv']);
    assert.ok(fichiers[0].contenu.includes('sans_ia'));
    assert.ok(fichiers[2].contenu.includes('oui'));
    assert.deepEqual(TABLES_EXPORT.map((t) => t.cle), ['reglages', 'propositions', 'validations']);
    assert.ok(csvTableRegles(TABLES_EXPORT[0], []).includes('cible_cle'));
  });
  test('S14 base sans les tables : fichiers à en-têtes seuls, sans message, jamais une sauvegarde refusée ; plus de 20 000 lignes : le message s’affiche', async () => {
    const ins = inscriptionsRegles({ jour: () => '2026-12-22', donnees: { exporter: async () => ({ installe: false, reglages: [], propositions: [], validations: [] }) } });
    const f = await ins[0].fabriquer();
    assert.equal(f.message, '');
    assert.ok(f.contenu.includes('cible_cle'));
    const coupe = inscriptionsRegles({ jour: () => '2026-12-22', donnees: { exporter: async () => ({ installe: true, tronque: true, reglages: [], propositions: [], validations: [] }) } });
    assert.equal((await coupe[1].fabriquer()).message, MESSAGE_COUPE);
    // L'avis de la Sauvegarde reprend le message (avertissements de rassemblerSauvegarde).
    const { rassemblerSauvegarde } = await import('../js/modules/achatscommun/sauvegarde-logique.js');
    const r = await rassemblerSauvegarde(coupe, { actifs: ['achatsfactures'] });
    assert.deepEqual(r.avertissements, [MESSAGE_COUPE]);
    const d = creerDonneesRegles({ actions: { appelerActionMetier: async () => { throw Object.assign(new Error('x'), { code: 'non_disponible' }); } } });
    assert.equal((await d.exporter()).installe, false);
  });
});

describe('Ce qui est lu sur un bon (affectation-donnees.js)', () => {
  test('S6 lusParBon garde le texte lu tel quel et la raison seulement sans proposition ; rien n\'est comparé', () => {
    const m = lusParBon([{ bon_numero: '8812', chantier_lu: ' CHANTIER A ', chantier_propose_id: 'c1', raison: null }, { bon_numero: '8817', chantier_lu: 'Résidence', chantier_propose_id: null, raison: 'inconnu' }, { bon_numero: '8818', chantier_lu: '' }]);
    assert.deepEqual([...m.entries()], [['8812', { texte: 'CHANTIER A', raison: null }], ['8817', { texte: 'Résidence', raison: 'inconnu' }]]);
  });
});
