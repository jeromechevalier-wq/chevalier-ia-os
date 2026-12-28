// Module « Visites », écrans du bureau (PR A) : logique pure, registre, menu, réserve. Données inventées. Chaque nom commence par le numéro du critère.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocsDuMenu, moduleDeclare } from '../js/os/registre.js';
import { modulesDeLaMaison, lireModulesJeromeSeul, modulesReservesEffectifs, sansModulesJeromeSeul } from '../js/os/maison-modules.js';
import { visitesReservees } from '../functions/src/mcp/outils-maison.js';
import { blocsDe, filtrer, trier, contenuTexte, bornesDe, periodeDeDates, piedTexte, compteTexte, FILTRES_VIDES, TRI_DEPART, lireToutesLesVisites, ACTIONS_APPELEES, heureFr, lienCarte, libelleDemande, libelleBloc } from '../js/modules/visites/logique.js';
import { requeteDeEtat, etatDeRequete } from '../js/modules/visites/adresse.js';

const TOUS = ['affaires', 'devis', 'devisbase', 'visites'].map((id) => ({ id, seulJerome: moduleDeclare(id).seulJerome === true, surReglage: moduleDeclare(id).surReglage === true }));
const libelles = (actifs) => blocsDuMenu(actifs).map((b) => [b.libelle, b.sections.flat().map((e) => e.libelle)]);

test('VB-1 interrupteur éteint : jamais monté sans le champ `modules`, même pour le titulaire', () => {
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true }).modules.some((m) => m.id === 'visites'), false);
  assert.equal(modulesDeLaMaison(TOUS, { titulaire: true, brut: ['devis'] }).modules.some((m) => m.id === 'visites'), false);
  assert.deepEqual(modulesDeLaMaison(TOUS, { brut: ['visites'] }).modules.map((m) => m.id), ['visites']);
  assert.deepEqual(moduleDeclare('visites').dependances, []);
});

test('VB-2 menu : « Visites » seul, puis avec le Devis ; sans Visites, menus du Devis inchangés', () => {
  assert.deepEqual(libelles(['visites']), [['Devis', ['Visites']]]);
  assert.deepEqual(libelles(['affaires', 'devis', 'visites']).at(-1), ['Devis', ['Devis', 'Visites', 'Relances', 'Statistiques']]);
  assert.deepEqual(libelles(['devis', 'visites']), [['Devis', ['Devis', 'Clients', 'Visites', 'Relances', 'Statistiques']]]);
  assert.deepEqual(libelles(['devisbase', 'visites']), [['Devis', ['Devis 0.2.0', 'Visites']]]);
  assert.deepEqual(libelles(['devis']), [['Devis', ['Devis', 'Clients', 'Relances', 'Statistiques']]]);
  assert.deepEqual(libelles(['devisbase']), [['Devis 0.2.0', ['Devis 0.2.0']]]);
});

test('VB-3 réserve : l’écran et le serveur disent la même chose (`visites` ou `affaires` réservé)', () => {
  const cas = [null, [], ['visites'], ['affaires'], ['devis'], ['affaires', 'visites'], [' affaires ']];
  for (const allumes of [['visites'], ['affaires', 'visites'], ['devis', 'visites']]) {
    for (const jeromeSeul of cas) {
      const serveur = visitesReservees({ etat: 'present', brut: allumes, jeromeSeul });
      const { reserves } = lireModulesJeromeSeul(jeromeSeul, { modulesBrut: allumes });
      const choix = { modules: allumes.map((id) => ({ id })), accueil: null };
      const ecran = !sansModulesJeromeSeul(choix, { titulaire: false, reserves }).modules.some((m) => m.id === 'visites');
      assert.equal(ecran, serveur, `${allumes} / ${JSON.stringify(jeromeSeul)}`);
      assert.ok(sansModulesJeromeSeul(choix, { titulaire: true, reserves }).modules.some((m) => m.id === 'visites'));
    }
  }
  assert.deepEqual(modulesReservesEffectifs(['affaires'], ['devis']), ['affaires'], 'Visites éteintes : rien de plus');
});

const v = (n, x = {}) => ({ visite_id: `v${n}`, jour: '2026-12-10', numero: n, client_nom: `Client ${n}`, adresse: null, auteur: 'Personne A', nb_photos: n, nb_textes: 1, nb_localisations: 0, etat: 'a_relire', ...x });

test('VB-5 recherche, filtres, tri et période', () => {
  const l = [v(1, { client_nom: 'Société Étoile', adresse: '2 rue du Test' }), v(2, { etat: 'relue', nb_photos: 0, auteur: 'Personne B' })];
  assert.deepEqual(filtrer(l, FILTRES_VIDES, 'etoile').map((x) => x.numero), [1]);
  assert.deepEqual(filtrer(l, FILTRES_VIDES, 'rue du test').map((x) => x.numero), [1]);
  assert.deepEqual(filtrer(l, { ...FILTRES_VIDES, etat: ['relue'] }).map((x) => x.numero), [2]);
  assert.deepEqual(filtrer(l, { ...FILTRES_VIDES, faitePar: ['Personne B'], photos: 'non', numero: 'n° 2' }).map((x) => x.numero), [2]);
  for (const critere of ['jour', 'client', 'adresse', 'numero', 'faite_par', 'contenu', 'etat']) assert.equal(trier(l, { critere, sens: 'asc' }).length, 2);
  assert.deepEqual(trier(l, { critere: 'numero', sens: 'desc' }).map((x) => x.numero), [2, 1]);
  assert.deepEqual(trier([v(1, { jour: '2026-12-01' }), v(2)], TRI_DEPART).map((x) => x.numero), [2, 1]);
  const le = new Date(2026, 11, 26, 12);
  assert.deepEqual(bornesDe(FILTRES_VIDES, le), { du: '2026-12-01', au: '2026-12-31' });
  assert.deepEqual(bornesDe({ ...FILTRES_VIDES, periode: 'tout' }, le), { du: '', au: '' });
  assert.deepEqual(periodeDeDates('2026-12-01', '2026-12-31', le), { periode: 'mois', du: '', au: '' });
  assert.deepEqual(periodeDeDates('2026-12-02', '', le), { periode: 'perso', du: '2026-12-02', au: '' });
  const etat = { filtres: { ...FILTRES_VIDES, periode: 'perso', du: '2026-01-01', etat: ['relue'] }, tri: { critere: 'client', sens: 'asc' }, recherche: 'a' };
  assert.deepEqual(etatDeRequete(requeteDeEtat(etat)), etat);
  assert.equal(requeteDeEtat({ filtres: FILTRES_VIDES, tri: TRI_DEPART, recherche: '' }), '');
});

test('VB-5 au-delà de 200 visites, toutes sont lues', async () => {
  const appels = [];
  const toutes = Array.from({ length: 201 }, (_, i) => v(i));
  const lues = await lireToutesLesVisites({ du: '2026-12-01', au: null }, async (d) => { appels.push(d); return { visites: toutes.slice(d.decalage ?? 0, (d.decalage ?? 0) + d.limite), total: 201 }; });
  assert.equal(lues.length, 201);
  assert.deepEqual(appels, [{ action: 'lister_visites', jour_debut: '2026-12-01', limite: 200 }, { action: 'lister_visites', jour_debut: '2026-12-01', limite: 200, decalage: 200 }]);
  assert.equal(ACTIONS_APPELEES.includes('envoyer'), false);
});

test('VB-4 « Contenu », « N visites » et pied de liste', () => {
  assert.equal(contenuTexte({ nb_photos: 5, nb_textes: 2 }), '5 photos');
  assert.equal(contenuTexte({ nb_photos: 0, nb_textes: 1 }), '1 texte');
  assert.equal(contenuTexte({ nb_photos: 0, nb_textes: 0, nb_localisations: 0 }), '');
  assert.equal(compteTexte(1), '1 visite');
  assert.equal(piedTexte(4), '1 à 4 sur 4 éléments');
});

test('VB-9 blocs : un texte ferme le bloc ; photos sans texte à la fin ; la localisation ne coupe rien', () => {
  const e = (id, genre) => ({ element_id: id, genre });
  const forme = (els) => blocsDe(els).map((b) => [b.photos.map((p) => p.element_id), b.texte?.element_id ?? null]);
  assert.deepEqual(forme([e('p1', 'photo'), e('l', 'localisation'), e('p2', 'photo'), e('t1', 'texte'), e('t2', 'texte'), e('p3', 'photo')]), [[['p1', 'p2'], 't1'], [[], 't2'], [['p3'], null]]);
  assert.deepEqual(forme([e('l', 'localisation')]), []);
});

test('VB-19 localisation : heure de Paris, lien de carte seulement pour un point lisible', () => {
  assert.equal(heureFr('2026-12-25T09:52:00.000Z'), '10 h 52');
  assert.equal(heureFr(null), '');
  assert.equal(lienCarte(43.5, 5.25), 'https://www.google.com/maps/search/?api=1&query=43.5,5.25');
  assert.equal(lienCarte(null, 5), null);
  assert.equal(lienCarte('1', 2), null);
  for (const [a, o] of [[91, 0], [-91, 0], [0, 181], [0, -181], [NaN, 0], [0, Infinity]]) assert.equal(lienCarte(a, o), null, `${a},${o}`);
  assert.ok(lienCarte(-90, 180));
});

test('VB-11 VB-13b phrases du retrait et des demandes', () => {
  const photo = { element_id: 'p' };
  assert.equal(libelleBloc({ photos: [photo, photo], texte: {} }), 'Son texte et ses 2 photos seront retirés');
  assert.equal(libelleBloc({ photos: [photo], texte: null }), 'Sa photo sera retirée');
  assert.equal(libelleBloc({ photos: [], texte: {} }), 'Son texte sera retiré');
  assert.equal(libelleDemande({ adresse: null, nb_visites: 1 }), 'Demande sans adresse · 1 visite');
  for (const a of ['retirer_element', 'changer_demande', 'lister_clients', 'lister_demandes']) assert.ok(ACTIONS_APPELEES.includes(a), a);
});
