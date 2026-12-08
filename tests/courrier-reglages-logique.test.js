// Courrier, PR 9 (05/12/2026) : Réglages du module. Logique pure (bilan, mois courant, état des étiquettes, refus de la porte) et lectures/écritures du module (vues seulement, portes), sans réseau.
// Le code du module ne contient ni innerHTML, ni prénom, ni bouton « Exporter » (décision de Jérôme du 05/12/2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { creerDonnees, VUE_REGLES, VUE_SANS_PIECE, COLONNES_REGLES } from '../js/modules/courrier/donnees.js';
import { bilanRegle, regleDeLigne, reglesDeLignes, sansPieceDuMois, lignesEtiquettes, messageRegle, libelleModuleCible, TEXTES_REGLAGES as T } from '../js/modules/courrier/logique-reglages.js';

const racine = fileURLToPath(new URL('..', import.meta.url));
const lire = (f) => readFileSync(`${racine}${f}`, 'utf8');

test('9.4 le bilan est « N pièces », plus « · K corrigée(s) » seulement s’il y en a ; une règle sans pièce triée n’a pas de bilan (« – » + ⓘ à l’écran) ; jamais de pourcentage', () => {
  assert.equal(bilanRegle(90, 90), '90 pièces');
  assert.equal(bilanRegle(12, 13), '13 pièces · 1 corrigée');
  assert.equal(bilanRegle(1, 3), '3 pièces · 2 corrigées');
  assert.equal(bilanRegle(1, 1), '1 pièce');
  assert.equal(bilanRegle(0, 1), '1 pièce · 1 corrigée');
  assert.equal(bilanRegle(0, 0), null);
  assert.equal(bilanRegle(null, null), null);
  assert.equal(bilanRegle(5, 3), '3 pièces', 'jamais de nombre de corrigées négatif');
  assert.ok(!/%/.test(bilanRegle(9, 10)));
});

test('9.1 une ligne de la vue des règles est mise en forme ; sans identifiant ou sans numéro elle est écartée ; l’ordre est celui des numéros', () => {
  const l = { regle_id: 'r3', numero: '3', debut_objet: ' FA- ', etiquette: 'facture', etiquette_nom: 'Facture', module_cible: 'achats', nb_triees: 90, nb_justes: 90 };
  assert.deepEqual(regleDeLigne(l), { id: 'r3', numero: 3, debut: ' FA- ', etiquette: 'facture', etiquetteNom: 'Facture', module: 'achats', bilan: '90 pièces' });
  assert.equal(regleDeLigne({ numero: 1 }), null);
  assert.equal(regleDeLigne({ regle_id: 'x' }), null);
  assert.deepEqual(reglesDeLignes([{ ...l, regle_id: 'r9', numero: 9 }, l, { numero: 2 }]).map((r) => r.numero), [3, 9]);
  assert.deepEqual(reglesDeLignes(null), []);
});

test('9.5 le compte des e-mails sans pièce jointe est celui du MOIS COURANT à l’heure de Paris', () => {
  const lignes = [{ mois: '2026-12-01', nb_courriels: 12 }, { mois: '2026-11-01', nb_courriels: 4 }];
  assert.equal(sansPieceDuMois(lignes, new Date('2026-12-05T10:00:00Z')), 12);
  assert.equal(sansPieceDuMois(lignes, new Date('2026-11-20T10:00:00Z')), 4);
  assert.equal(sansPieceDuMois(lignes, new Date('2027-01-15T10:00:00Z')), 0);
  // le 30/11 à 23 h 30 UTC il est déjà le 1er décembre à Paris
  assert.equal(sansPieceDuMois(lignes, new Date('2026-11-30T23:30:00Z')), 12);
  assert.equal(sansPieceDuMois([], new Date()), 0);
  assert.equal(sansPieceDuMois(null, new Date()), 0);
  assert.equal(T.sansPieceCompte(12), '12 e-mails sans pièce jointe ignorés ce mois-ci');
  assert.equal(T.sansPieceCompte(1), '1 e-mail sans pièce jointe ignoré ce mois-ci');
  assert.equal(T.sansPieceZero, 'Aucun e-mail sans pièce jointe ce mois-ci.');
});

test('9.6 les étiquettes : « Range dans » (Achats, Courrier) ; « module non activé » quand le module qui les reçoit est éteint', () => {
  const etiquettes = [{ code: 'facture', libelle: 'Facture', module: 'achats', rang: 1 }, { code: 'bl', libelle: 'BL', module: 'achats', rang: 2 }, { code: 'sans_suite', libelle: 'Sans suite', module: 'courrier', rang: 3 }];
  const carte = { achats: ['achatsfactures'], courrier: ['courrier'] };
  const allume = lignesEtiquettes(etiquettes, ['courrier', 'achatsfactures'], carte);
  assert.deepEqual(allume.map((l) => [l.nom, l.range, l.active, l.duAchats]), [['Facture', 'Achats', true, true], ['BL', 'Achats', true, true], ['Sans suite', 'Courrier', true, false]]);
  const eteint = lignesEtiquettes(etiquettes, ['courrier'], carte);
  assert.deepEqual(eteint.map((l) => l.active), [false, false, true]);
  assert.equal(libelleModuleCible('achats'), 'Achats');
  // 2 : l’ⓘ suit le module qui reçoit l’étiquette, pas son nom
  assert.deepEqual(allume.map((l) => l.resteAuCourrier), [false, false, true]);
  assert.equal(lignesEtiquettes([{ code: 'autre', libelle: 'Classé', module: 'courrier' }], ['courrier'], carte)[0].resteAuCourrier, true);
  assert.equal(libelleModuleCible(null), null);
  assert.equal(T.moduleNonActive, 'module non activé');
  assert.equal(T.bullePlusTard, 'Disponible dans une prochaine version');
});

test('9.2 un refus de la porte est montré tel quel ; toute autre panne devient « Impossible pour l’instant : … Réessaie. »', () => {
  assert.equal(messageRegle({ messageServeur: 'Écris au moins 2 caractères.' }), 'Écris au moins 2 caractères.');
  assert.equal(messageRegle({ code: 'refus', statut: 409, codeServeur: 'regle_existe', message: 'Cette règle existe déjà.' }), 'Cette règle existe déjà.');
  assert.equal(messageRegle({ message: 'Connexion impossible.' }), 'Impossible pour l’instant : connexion impossible. Réessaie.');
  assert.equal(messageRegle(new Error('')), T.pasPossibleSimple);
  assert.equal(messageRegle(null), T.pasPossibleSimple);
});

test('9.1 les lectures passent seulement par les vues des règles et des e-mails sans pièce (colonnes nommées, tri donné) ; les écritures par la porte', async () => {
  const appels = [];
  const client = {
    async lire(table, o) { appels.push({ type: 'lire', table, o }); return { lignes: [{ regle_id: 'r', numero: 1 }] }; },
    async action(nom, corps) { appels.push({ type: 'action', nom, corps }); return { ok: true, numero: 4 }; },
  };
  const d = creerDonnees({ client });
  await d.lireRegles(); await d.lireSansPiece();
  const lectures = appels.filter((a) => a.type === 'lire');
  assert.deepEqual(lectures.map((a) => a.table), [VUE_REGLES, VUE_SANS_PIECE]);
  assert.equal(VUE_REGLES, 'v_courrier_regles_etat');
  assert.equal(VUE_SANS_PIECE, 'v_courrier_sans_piece_mois');
  for (const a of lectures) { assert.ok(a.o.colonnes.length > 0); assert.ok(a.o.tri.length > 0); }
  assert.ok(COLONNES_REGLES.includes('nb_justes') && COLONNES_REGLES.includes('nb_triees'));
  assert.deepEqual(await d.ajouterRegle('FA-', 'facture'), { ok: true, numero: 4 });
  await d.retirerRegle('uuid-1');
  assert.deepEqual(appels.filter((a) => a.type === 'action').map((a) => [a.nom, a.corps]), [['courrier_ajouter_regle', { debut_objet: 'FA-', etiquette: 'facture' }], ['courrier_retirer_regle', { regle_id: 'uuid-1' }]]);
});

test('9.7 décision de Jérôme du 05/12/2026 : aucun bouton d’export dans les Réglages du Courrier (ni appel à courrier_exporter) ; pas d’innerHTML ; pas de prénom', () => {
  for (const f of ['js/modules/courrier/reglages.js', 'js/modules/courrier/logique-reglages.js', 'js/modules/courrier/donnees.js']) {
    const s = lire(f);
    assert.ok(!/courrier_exporter/.test(s.replace(/\/\/.*$/gm, '')), `${f} n’appelle pas l’export`);
    assert.ok(!/innerHTML|insertAdjacentHTML/.test(s), `${f} : pas de HTML injecté`);
    assert.ok(!/Exporter/.test(s.replace(/\/\/.*$/gm, '')), `${f} : pas de bouton Exporter`);
  }
  const registre = lire('js/os/registre.js');
  const bloc = registre.slice(registre.indexOf("id: 'courrier',"), registre.indexOf("entreeMenu: 'courrier/liste'"));
  assert.match(bloc, /reglages-courrier-regles/);
  assert.match(bloc, /reglages-courrier-sans-piece/);
  assert.match(bloc, /reglages-courrier-etiquettes/);
  assert.ok(!/export/.test(bloc.replace(/\/\/.*$/gm, '').replace(/\/\*.*?\*\//g, '').replace(/exception[^\n]*/g, '')), 'aucune section d’export déclarée');
});

test('9.6 les boutons Renommer, Désactiver et + Étiquette sont écrits grisés (disabled), sans gestionnaire de clic', () => {
  const s = lire('js/modules/courrier/reglages.js');
  const grise = s.match(/const grise = [^\n]+/)[0];
  assert.match(grise, /disabled: true/);
  assert.ok(!/onclick/.test(grise));
});
