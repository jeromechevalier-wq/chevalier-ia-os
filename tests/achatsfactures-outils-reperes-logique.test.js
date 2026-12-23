// TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md).
// PR 12d-2 : la logique pure de la section « Outils » (Réglages > Achats) et ses garde-fous écrits (branchement, appel des actions, disparition, en-têtes). Données INVENTÉES.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sectionVisible, rattrapageFini, phraseEtat, phraseEssai, phraseSansScan, rangeesEssai, resultatLigne, coutEssai, avancementEssai, planSuite, avancementRecensement,
  decisionApresTraiter, euros, eurosDepuisCentimes, dateFr, BULLE_COUT_ESSAI, BULLE_COUT_SUITE, BULLE_IMAGES, TEXTE_FIN, TEXTE_EFFACER, LIGNE_TRACE,
} from '../js/modules/achatscommun/reglage-outils-reperes-logique.js';

const RACINE = new URL('..', import.meta.url).pathname;
const lire = (f) => readFileSync(`${RACINE}${f}`, 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const BON = { ok: true, moteur: 'notre_code', a_rattraper: 279, avec_reperes: 0, sans_cadre_sur: 0, images: null, essai: null, suite: null, reste_aujourdhui: 196, cout_connu_eur: 0 };
const dix = (genres) => genres.map((genre, i) => ({ facture_id: `f${i}`, numero: `A-${100 + i}`, date: `2026-12-${String(10 + i).padStart(2, '0')}`, genre, issue: 'prevu', nb_reperes: null, cout_eur: null }));

test('12d.25 disparition : la section n’est montrée que si le serveur dit qu’il reste quelque chose', () => {
  assert.equal(sectionVisible(BON), true);
  assert.equal(sectionVisible({ ...BON, a_rattraper: 0 }), false);                       // espace sans ancienne facture, ou rattrapage terminé
  assert.equal(sectionVisible(null), false);                                              // erreur de lecture de l'état
  assert.equal(sectionVisible({ ok: true, moteur: 'moteur_n8n' }), false);                // moteur n8n
  assert.equal(sectionVisible({ ok: true, moteur: 'notre_code', non_installe: true }), false); // migration 130 absente
  assert.equal(sectionVisible({ ...BON, a_rattraper: 0, essai: { statut: 'termine', factures: [] } }), true);   // un essai à voir ou à effacer
  assert.equal(sectionVisible({ ...BON, a_rattraper: 5, suite: { reste: 5 } }), true);
  assert.equal(sectionVisible({ ...BON, moteur: 'inconnu' }), false);
  assert.equal(rattrapageFini({ ...BON, a_rattraper: 0 }), true);
  assert.equal(rattrapageFini({ ...BON, a_rattraper: 0, essai: { statut: 'termine' } }), false);
  assert.equal(rattrapageFini(null), false);
  assert.equal(rattrapageFini({ ok: true, moteur: 'moteur_n8n' }), false);
  assert.match(TEXTE_FIN, /Rattrapage terminé : toutes les anciennes factures sont surlignables\./);
});

test('12d.20 état : trois nombres ; K inconnu tant que le recensement n’est pas fait', () => {
  assert.deepEqual(phraseEtat(BON), { avec: '0 facture a déjà ses repères', sans: '279 n’en ont pas', images: null });
  assert.deepEqual(phraseEtat({ ...BON, avec_reperes: 3, a_rattraper: 1, images: 6 }), { avec: '3 factures ont déjà leurs repères', sans: '1 n’en a pas', images: '6 sont des images ou des scans' });
  assert.equal(phraseEtat({ ...BON, images: 1 }).images, '1 est une image ou un scan');
  assert.match(BULLE_IMAGES, /il faut ouvrir chaque fichier/);
  assert.equal(LIGNE_TRACE, 'Ajouté par la PR 12d · temporaire');
});

test('12d.21 fenêtre de l’essai : phrases, deux colonnes de cinq, estimation en euros ou inconnue', () => {
  const f = dix(['pdf_texte', 'facturx', 'pdf_texte', 'pdf_texte', 'pdf_scanne', 'pdf_texte', 'pdf_texte', 'pdf_texte', 'facturx', 'pdf_scanne']);
  assert.equal(phraseEssai(f), 'L’essai porte sur 10 factures (6 PDF avec texte, 2 Factur-X, 2 scans).');
  assert.equal(phraseSansScan(60), 'Aucun scan parmi les 60 factures regardées : l’essai se fait sans IA.');
  assert.match(phraseSansScan(null), /sans IA/);
  const r = rangeesEssai(f);
  assert.equal(r.length, 5);
  assert.equal(r[0][0].numero, 'A-100'); assert.equal(r[0][1].numero, 'A-105'); assert.equal(r[4][1].numero, 'A-109');
  assert.equal(rangeesEssai(dix(['pdf_texte', 'pdf_texte', 'pdf_texte'])).length, 2);   // moins de dix : la dernière case est vide, rien ne casse
  assert.equal(eurosDepuisCentimes(4), euros(0.04));
  assert.match(euros(0.04), /^0,04\s€$/);
  assert.equal(eurosDepuisCentimes(null), null);           // avant le tout premier essai : « – ⓘ »
  assert.equal(euros(-1), null);
  assert.equal(euros('abc'), null);
  assert.match(BULLE_COUT_ESSAI, /L’essai donnera le coût réel/);
  assert.equal(dateFr('2026-12-12'), '12/12/2026');
  assert.equal(dateFr(null), null);
});

test('12d.22 liste de l’essai : résultat de chaque facture, coût de l’essai', () => {
  assert.deepEqual(resultatLigne({ issue: 'trouves', nb_reperes: 12 }), { texte: '12 repères', bulle: null });
  assert.equal(resultatLigne({ issue: 'trouves', nb_reperes: 1 }).texte, '1 repère');
  assert.equal(resultatLigne({ issue: 'trouves', nb_reperes: 0 }).texte, 'repères déjà posés');
  const aucun = resultatLigne({ issue: 'aucun_cadre' });
  assert.equal(aucun.texte, 'aucun repère trouvé'); assert.match(aucun.bulle, /Aucun cadre sûr/);
  assert.equal(resultatLigne({ issue: 'ia_sans_cadre' }).texte, 'aucun repère trouvé');
  assert.equal(resultatLigne({ issue: 'image_non_lue' }).texte, 'image non lue');
  assert.equal(resultatLigne({ issue: 'erreur' }).texte, 'à reprendre');
  const f = dix(['pdf_texte', 'pdf_scanne']).map((x) => ({ ...x, issue: 'trouves', nb_reperes: 4 }));
  f[1].cout_eur = 0.05;
  assert.deepEqual(coutEssai({ factures: f, cout_eur: 0.05 }), { eur: euros(0.05), inconnu: false });
  assert.deepEqual(coutEssai({ factures: [f[0]], cout_eur: 0 }), { eur: euros(0), inconnu: false });   // aucun scan : 0 €
  f[1].cout_eur = null;
  assert.deepEqual(coutEssai({ factures: f, cout_eur: 0 }), { eur: null, inconnu: true });   // un scan lu sans coût noté : « – ⓘ »
  assert.deepEqual(avancementEssai({ factures: f }), { fait: 2, total: 2 });
  assert.deepEqual(avancementEssai({ factures: dix(['pdf_texte', 'pdf_texte']) }), { fait: 0, total: 2 });
});

test('12d.24 plan de la suite : « Lancer » grisé sans estimation, jamais sans raison', () => {
  const connu = planSuite({ total: 269, plan_appels: 4, plan_estimation_centimes: 8 });
  assert.deepEqual({ ...connu }, { sansIA: 265, scans: 4, estimation: euros(0.08), peutLancer: true, inconnu: false, raison: null });
  const inconnu = planSuite({ total: 269, plan_appels: 4, plan_estimation_centimes: null });
  assert.equal(inconnu.peutLancer, false); assert.equal(inconnu.estimation, null); assert.equal(inconnu.raison, BULLE_COUT_SUITE);
  const sansScan = planSuite({ total: 10, plan_appels: 0, plan_estimation_centimes: 0 });
  assert.equal(sansScan.peutLancer, true); assert.equal(sansScan.estimation, null);
  assert.equal(planSuite({ total: 12, plan_appels: 2, plan_estimation_centimes: 3 }, { pdf_texte: 7, facturx: 1, image: 2 }).sansIA, 8);
  assert.deepEqual(avancementRecensement({ vues: 25, restant: 254 }, 'suite'), { fait: 25, total: 279 });
  assert.deepEqual(avancementRecensement({ vues: 25, restant: 254 }, 'essai'), { fait: 25, total: 60 });
  assert.deepEqual(avancementRecensement({ vues: 60, restant: 200 }, 'essai'), { fait: 60, total: 60 });
  assert.match(TEXTE_EFFACER, /Refaire l’essai relira les scans avec l’IA \(nouveau coût\)\./);
});

test('garde-fous : la boucle s’arrête sur un arrêt du serveur, la moindre erreur, le plafond du jour, une clé absente', () => {
  assert.equal(decisionApresTraiter({ fait: true, issue: 'trouves', reste: 3, fini: false }).suite, 'continuer');
  assert.equal(decisionApresTraiter({ fait: true, issue: 'trouves', reste: 0, fini: true }).suite, 'fini');
  const cout = decisionApresTraiter({ fait: false, fini: true, arret: 'cout_espace', message: 'Arrêté : le coût de l’IA dépasserait 1 € pour cet espace.' });
  assert.equal(cout.suite, 'stop'); assert.match(cout.message, /1 €/);
  assert.equal(decisionApresTraiter({ fait: false, fini: true, arret: 'reperes_manquants', message: 'Arrêté : 42 % des lignes sans repère. Rien n’est perdu.' }).suite, 'stop');
  assert.equal(decisionApresTraiter({ fait: true, issue: 'erreur', reste: 4, fini: false }).suite, 'stop');   // la moindre erreur
  assert.equal(decisionApresTraiter({ fait: true, issue: 'abandon', reste: 4, fini: false }).suite, 'stop');
  assert.match(decisionApresTraiter({ fait: false, plafond_atteint: true, reste: 9, fini: false }).message, /plafond du jour/);
  assert.equal(decisionApresTraiter({ fait: false, ia_non_reglee: true, reste: 9 }).suite, 'stop');
  assert.equal(decisionApresTraiter({ fait: false, deja_en_cours: true, reste: 9 }).suite, 'stop');
  assert.equal(decisionApresTraiter(null).suite, 'stop');
  assert.equal(decisionApresTraiter({ fait: false, reste: 9, fini: false }).suite, 'stop');   // aucun progrès : jamais de boucle sans fin
});

test('12d.27 / 12d.29 trace, branchement et appel des actions', () => {
  const entete = /TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base \(voir \.github\/A-FAIRE\.md et docs\/outils-reglages\.md\)\./;
  for (const f of ['js/modules/achatscommun/reglage-outils-reperes.js', 'js/modules/achatscommun/reglage-outils-reperes-logique.js', 'tests/achatsfactures-outils-reperes-logique.test.js', 'docs/outils-reglages.md']) assert.match(lire(f).split('\n')[0], entete, f);
  const ecran = sansComm(lire('js/modules/achatscommun/reglage-outils-reperes.js'));
  assert.doesNotMatch(ecran, /appelerActionMetier/);                       // jamais par n8n
  assert.match(ecran, /clientBase\(\)\.action\(/);
  assert.match(ecran, /const PREFIXE = 'achats_reperes_lot_'/);
  for (const nom of ['etat', 'preparer', 'traiter', 'annuler_essai']) assert.match(ecran, new RegExp(`appeler\\('${nom}'`));
  assert.match(sansComm(lire('js/os/supabase.js')), /nom === 'achats_reperes_lot_etat'/);
  const ecrans = lire('js/modules/achatsfactures/ecrans.js');
  assert.doesNotMatch(ecrans, /reglage-outils-reperes|reglagesOutilsReperes/);   // 23/12/2026, décision du propriétaire : la carte n'est plus dans la page (la commande outils/base/cadres-scans-lot.mjs la remplace)
  assert.doesNotMatch(ecrans, /reglage-lecture|reglagesLectureFactures/);   // 23/12/2026, décision du propriétaire : la carte « Lecture des factures » n'est plus dans la page non plus, sans remplacement
  assert.match(ecrans, /reglagesAliasClient\(page, ctx\);/);
  assert.match(ecran, /estCompteTitulaire\(compte\?\.email\)/);
  assert.match(ecran, /hidden: true/);                                      // créée masquée
  assert.match(ecran, /sec\.remove\(\)/);                                   // retirée de la page, jamais « – ⓘ »
});

test('NC1 aucune donnée de client, aucun mot interdit, aucun nom de fichier dans les écrans de la section', () => {
  for (const f of ['js/modules/achatscommun/reglage-outils-reperes.js', 'js/modules/achatscommun/reglage-outils-reperes-logique.js']) {
    const t = lire(f);
    assert.doesNotMatch(t, /répertoire|CRM/i, f);
    assert.doesNotMatch(t, /nom_fichier|fichier_path/, f);
  }
});

// ————— C5a (22/12/2026) : le plafond d'IA de l'espace, réglable par le titulaire —————
test('C5a.2 la ligne du plafond, les bornes et la saisie (au centime, entre les bornes rendues par le serveur)', async () => {
  const { lignePlafond, bornesPlafond, lirePlafondSaisi, messagePlafondRefuse, PLAFOND_MIN_EUR, PLAFOND_MAX_EUR } = await import('../js/modules/achatscommun/reglage-outils-reperes-logique.js');
  const espace = (t) => t.replace(/\s/g, ' ');
  assert.deepEqual(Object.fromEntries(Object.entries(lignePlafond({ plafond_ia_eur: 3, cout_connu_eur: 0.02 })).map(([k, v]) => [k, espace(v)])), { plafond: '3,00 €', depense: '0,02 €' });
  assert.equal(lignePlafond({}).plafond, null, 'plafond absent : « – ⓘ » à l’écran');
  assert.deepEqual(bornesPlafond({}), { min: PLAFOND_MIN_EUR, max: PLAFOND_MAX_EUR });
  assert.deepEqual(bornesPlafond({ plafond_ia_min_eur: 0.5, plafond_ia_max_eur: 5 }), { min: 0.5, max: 5 });
  for (const [texte, attendu] of [['3', 3], ['2,5', 2.5], ['2,50 €', 2.5], [' 10 ', 10], ['0,10', 0.1], ['0,09', null], ['10,01', null], ['1,234', null], ['abc', null], ['', null], ['-1', null], ['1e1', null]]) {
    assert.equal(lirePlafondSaisi(texte), attendu, texte);
  }
  assert.equal(lirePlafondSaisi('6', { min: 0.1, max: 5 }), null);
  assert.equal(espace(messagePlafondRefuse()), 'Écris un montant de 0,10 € à 10,00 €, au centime près.');
});
test('C5a.2 l’écran appelle l’action `plafond` par l’action directe, jamais par n8n ; « Changer le plafond » n’est pas un bouton jaune', () => {
  const src = sansComm(lire('js/modules/achatscommun/reglage-outils-reperes.js'));
  assert.match(src, /appeler\('plafond', \{ plafond_eur: valeur \}\)/);
  assert.match(src, /bouton\('Changer le plafond', 'changer-plafond', \(\) => changerPlafond\(\)\)/);
  assert.doesNotMatch(src, /appelerActionMetier/);
});

test('C5a.5 le bilan de l’essai dit le taux de lignes sans cadre ; rien mesuré : pas de phrase', async () => {
  const { phraseCadresEssai } = await import('../js/modules/achatscommun/reglage-outils-reperes-logique.js');
  assert.equal(phraseCadresEssai({ lignes_mesurees: 12, lignes_sans_cadre: 6 }), 'Cadres : 6 lignes sur 12 sans cadre (50 %). Au-delà de 30 %, « Continuer sur les autres » s’arrêtera.');
  assert.equal(phraseCadresEssai({ lignes_mesurees: 12, lignes_sans_cadre: 0 }), 'Cadres : les 12 lignes mesurées ont leur cadre.');
  assert.equal(phraseCadresEssai({ lignes_mesurees: 0 }), null);
  assert.equal(phraseCadresEssai(null), null);
});
