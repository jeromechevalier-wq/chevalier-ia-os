// PR P6 (vues, listes et onglets) : la logique pure des Factures dans les onglets de travail, sans serveur ni navigateur.
// P6.5 titres d'onglet d'une facture ; P6.1 et P6.5 poste d'une ligne (fournisseur ou facture seule) et aller-retour avec la coque ; P6.9 adresses canoniques, alias et vues inconnues ;
// P6.4 Q5 (état gardé : même vue ou autre vue) ; P6.11 l'interrupteur livré à `false` et le crochet réservé aux émulateurs ; P6.14 texte brut ; P6.12 pas de stockage ni de HTML interprété.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { adresseFournisseur, adresseFacture, titreOngletFacture, titreFactureDansOnglet, posteDeLigne } from '../js/modules/achatsfactures/onglets-liens.js';
import { posteDeRoute, appliquerRoute } from '../js/os/postes-coque.js';
import { creerMagasinPostes, cleDeChose, nomAffiche } from '../js/os/postes.js';
import { LISTE_FACTURES_A_VUES, adresseDeVue, vueDeSegments, vueDeAdresse, ANCIENNES_ADRESSES } from '../js/modules/achatsfactures/vues.js';
import { etatInitial, etatDepartDuPoste, etatDepuisAdresse, vueDeAdresseInconnue, etatValide } from '../js/modules/achatsfactures/etat-vues.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const lienDe = (r) => `#/${r}`;

describe('P6.5 titres d’onglet d’une facture', () => {
  test('P6.5 numéro, sinon date, sinon « Facture » : jamais vide ni « undefined »', () => {
    assert.equal(titreOngletFacture({ numero: 'FA-2026-0412', date_facture: '2026-11-20' }), 'Facture FA-2026-0412');
    assert.equal(titreOngletFacture({ numero: null, date_facture: '2026-11-20' }), 'Facture du 20/11/2026');
    assert.equal(titreOngletFacture({ numero: '  ', date_facture: '2026-11-20' }), 'Facture du 20/11/2026');
    assert.equal(titreOngletFacture({ numero: null, date_facture: null }), 'Facture');
    assert.equal(titreOngletFacture({}), 'Facture');
    assert.equal(titreOngletFacture(null), 'Facture');
    assert.equal(titreOngletFacture({ numero: 12 }), 'Facture 12');
    for (const f of [{}, { numero: undefined }, { date_facture: '' }]) assert.doesNotMatch(titreOngletFacture(f), /undefined|null|—/);
  });
  test('P6.5 un numéro qui ressemble à du HTML reste du texte brut (jamais interprété, jamais coupé de travers par la fonction)', () => {
    assert.equal(titreOngletFacture({ numero: '<img src=x onerror=alert(1)>' }), 'Facture <img src=x onerror=alert(1)>');
    assert.equal(nomAffiche(titreOngletFacture({ numero: '<img src=x onerror=alert(1)>' })), 'Facture <img…');
  });
  test('P6.1 la facture dessous la fiche garde « Facture », avec « du <date> » seulement sans numéro', () => {
    assert.equal(titreFactureDansOnglet({ numero: 'N-1', date_facture: '2026-11-20' }), 'Facture');
    assert.equal(titreFactureDansOnglet({ numero: null, date_facture: '2026-11-20' }), 'Facture du 20/11/2026');
    assert.equal(titreFactureDansOnglet({ numero: null }), 'Facture');
  });
});

describe('P6.1 poste d’une ligne et aller-retour avec la coque', () => {
  const LIGNE = { id: 'f1', numero: 'FA-1', date_facture: '2026-11-20', fiche_fournisseur: { id: 'fo1', nom: 'Point Q Matériaux' } };
  test('P6.1 fournisseur reconnu : l’onglet du fournisseur, avec la facture dans l’adresse', () => {
    assert.deepEqual(posteDeLigne(LIGNE), { cle: cleDeChose('fournisseur', 'fo1'), type: 'fournisseur', titre: 'Point Q Matériaux', adresse: 'achatsfactures/fournisseur/fo1/f1' });
    assert.equal(adresseFournisseur('fo1'), 'achatsfactures/fournisseur/fo1');
    assert.equal(adresseFournisseur('a b/c', 'f 1'), 'achatsfactures/fournisseur/a%20b%2Fc/f%201');
    assert.equal(adresseFacture('f1'), 'achatsfactures/examiner/f1');
  });
  test('P6.5 sans fournisseur reconnu : l’onglet du NOM LU sur la facture (dessin du 05/12 : remplace « la facture s’ouvre seule ») ; fiches illisibles : null (la ligne s’ouvre comme avant, une panne n’est jamais « sans fournisseur »)', () => {
    const sans = { ...LIGNE, fiche_fournisseur: null, fournisseur: 'TEST Matériaux Essai SARL' };
    assert.deepEqual(posteDeLigne(sans), { cle: cleDeChose('fournisseur-sans-fiche', 'test matériaux essai sarl'), type: 'fournisseur-sans-fiche', titre: 'TEST Matériaux Essai SARL', adresse: 'achatsfactures/fournisseur-sans-fiche/TEST%20Mat%C3%A9riaux%20Essai%20SARL/f1' });
    assert.equal(posteDeLigne(sans, { fichesLues: false }), null);
    assert.equal(posteDeLigne({ ...LIGNE, fiche_fournisseur: { id: 'fo1', nom: '  ' } }).titre, 'Fournisseur');
    assert.equal(posteDeLigne(null), null);
    assert.equal(posteDeLigne({ id: '' }), null);
  });
  test('P6.1 aller-retour : l’adresse écrite par le module est comprise par la coque (même clé, type fournisseur), à une et deux étapes ; id avec espace et accent', () => {
    for (const id of ['fo1', 'fo é 2', '100%']) {
      for (const fac of [null, 'f1']) {
        const route = adresseFournisseur(id, fac);
        const decodee = decodeURIComponent(route); // le routeur décode l'adresse une fois avant d'appeler la coque
        const p = posteDeRoute(decodee, { entrees: [], sousEntree: [], lienDe });
        assert.equal(p.cle, cleDeChose('fournisseur', id), route);
        assert.equal(p.type, 'fournisseur');
      }
    }
  });
  test('P6.1 la clé de la demande du module est celle que la coque calcule : UN onglet pour deux factures du même fournisseur', () => {
    const m = creerMagasinPostes();
    const ctx = { entrees: [], sousEntree: [], lienDe };
    const a = posteDeLigne(LIGNE);
    const b = posteDeLigne({ ...LIGNE, id: 'f2' });
    appliquerRoute(m, a.adresse, { ...ctx, demande: { poste: { cle: a.cle, type: a.type, titre: a.titre }, adresse: lienDe(a.adresse) } });
    appliquerRoute(m, b.adresse, { ...ctx, demande: { poste: { cle: b.cle, type: b.type, titre: b.titre }, adresse: lienDe(b.adresse) } });
    assert.equal(m.liste().length, 1);
    assert.equal(m.actif().adresse, '#/achatsfactures/fournisseur/fo1/f2');
  });
});

describe('P6.9 adresses canoniques, alias et vues inconnues', () => {
  test('P6.9 interrupteur VRAI : a-controler = liste/a-examiner, toutes = liste, les autres liste/<id> ; une seule table (ANCIENNES_ADRESSES)', () => {
    assert.equal(adresseDeVue('a-controler', true), 'achatsfactures/liste/a-examiner');
    assert.equal(adresseDeVue('toutes', true), 'achatsfactures/liste');
    assert.equal(adresseDeVue('acceptees-malgre-alerte', true), 'achatsfactures/liste/acceptees-malgre-alerte');
    assert.equal(adresseDeVue('archivees', true), 'achatsfactures/liste/archivees');
    for (const [adresse, id] of Object.entries(ANCIENNES_ADRESSES)) assert.equal(adresseDeVue(id, true), `achatsfactures/${adresse}`);
  });
  test('P6.19 interrupteur VRAI (livré) : les adresses canoniques de la liste', () => {
    assert.equal(LISTE_FACTURES_A_VUES, true);
    assert.equal(adresseDeVue('a-controler'), 'achatsfactures/liste/a-examiner');
    assert.equal(adresseDeVue('toutes'), 'achatsfactures/liste');
    assert.equal(adresseDeVue('archivees'), 'achatsfactures/liste/archivees');
    assert.equal(adresseDeVue('toutes', false), 'achatsfactures/dev/toutes');
  });
  test('P6.9 vueDeSegments (vrai) : adresses canoniques gardées ; alias et dev/… remplacés ; vue inconnue : vue par défaut de la famille et avis', () => {
    const v = (...segs) => vueDeSegments(segs, true);
    assert.deepEqual(v('liste'), { vue: 'toutes', canonique: true, inconnue: false });
    assert.deepEqual(v('liste', 'a-examiner'), { vue: 'a-controler', canonique: true, inconnue: false });
    assert.deepEqual(v('liste', 'archivees'), { vue: 'archivees', canonique: true, inconnue: false });
    assert.deepEqual(v('liste', 'acceptees-malgre-alerte'), { vue: 'acceptees-malgre-alerte', canonique: true, inconnue: false });
    assert.deepEqual(v('liste', 'a-controler'), { vue: 'a-controler', canonique: false, inconnue: false });
    assert.deepEqual(v('liste', 'toutes'), { vue: 'toutes', canonique: false, inconnue: false });
    assert.deepEqual(v('dev'), { vue: 'a-controler', canonique: false, inconnue: false });
    assert.deepEqual(v('dev', 'toutes'), { vue: 'toutes', canonique: false, inconnue: false });
    assert.deepEqual(v('dev', 'zzz'), { vue: 'a-controler', canonique: false, inconnue: true });
    assert.deepEqual(v('liste', 'zzz'), { vue: 'toutes', canonique: false, inconnue: true });
    assert.equal(v('liste', 'a-examiner', 'x').canonique, false);
  });
  test('P6.19 vueDeSegments (faux) : dev et dev/<vue> gardent leur adresse (comme avant) ; seule une vue inconnue la fait remplacer', () => {
    const v = (...segs) => vueDeSegments(segs, false);
    assert.deepEqual(v('dev'), { vue: 'a-controler', canonique: true, inconnue: false });
    assert.deepEqual(v('dev', 'toutes'), { vue: 'toutes', canonique: true, inconnue: false });
    assert.deepEqual(v('dev', 'zzz'), { vue: 'a-controler', canonique: false, inconnue: true });
    assert.equal(vueDeAdresseInconnue(['dev', 'zzz']), true);
    assert.equal(vueDeAdresseInconnue(['dev', 'toutes']), false);
    assert.equal(vueDeAdresseInconnue(['dev']), false);
    assert.equal(etatDepuisAdresse(['dev', 'archivees']).vue, 'archivees');
    assert.equal(etatDepuisAdresse(['dev']).vue, 'a-controler');
  });
  test('P6.9 jamais d’exception sur des segments absurdes ; vueDeAdresse (menu, P3) ne change pas de résultat', () => {
    for (const segs of [null, undefined, [], [''], ['liste', ''], ['dev', null], ['liste', 12]]) assert.doesNotThrow(() => vueDeSegments(segs, true));
    assert.equal(vueDeAdresse('achatsfactures/liste'), 'toutes');
    assert.equal(vueDeAdresse('achatsfactures/liste/a-examiner'), 'a-controler');
    assert.equal(vueDeAdresse('achatsfactures/dev/archivees'), 'archivees');
    assert.equal(vueDeAdresse('achatsfactures/dev/zzz'), null);
  });
});

describe('P6.4 Q5 : l’état gardé de l’onglet à l’ouverture', () => {
  const GARDE = () => ({ ...etatInitial('a-controler'), recherche: 'loxbel', filtresAjoutes: { ...etatInitial().filtresAjoutes, fournisseurs: ['Loxbel Location'] }, tri: { critere: 'montant', sens: 'asc' } });
  test('P6.4 même vue : l’état revient tel quel (filtres ajoutés, recherche, tri), en copie', () => {
    const g = GARDE();
    const e = etatDepartDuPoste(g, 'a-controler');
    assert.deepEqual(e, g);
    assert.notEqual(e, g);
    e.recherche = 'autre';
    assert.equal(g.recherche, 'loxbel');
  });
  test('P6.10 autre vue (arrivée par une autre entrée du menu) : sans filtres ni recherche, MÊME tri', () => {
    const e = etatDepartDuPoste(GARDE(), 'toutes');
    assert.equal(e.vue, 'toutes');
    assert.equal(e.recherche, '');
    assert.deepEqual(e.filtresAjoutes, etatInitial().filtresAjoutes);
    assert.deepEqual(e.tri, { critere: 'montant', sens: 'asc' });
    assert.equal(etatValide(e), true);
  });
  test('P6.4 état absent, vide ({}) ou invalide : null (l’écran repart de l’adresse et de ses préférences)', () => {
    for (const x of [null, undefined, {}, [], 'x', { vue: 'a-controler' }, { ...GARDE(), vue: 'inconnue' }, { ...GARDE(), tri: { critere: 'zzz', sens: 'asc' } }]) assert.equal(etatDepartDuPoste(x, 'toutes'), null);
  });
  test('P6.4 ne modifie jamais l’état reçu', () => {
    const g = GARDE();
    const avant = JSON.stringify(g);
    etatDepartDuPoste(g, 'toutes');
    etatDepartDuPoste(g, 'a-controler');
    assert.equal(JSON.stringify(g), avant);
  });
});

describe('P6.11 interrupteur, crochet de test et statique', () => {
  test('P6.11 LISTE_FACTURES_A_VUES vaut true (la page à vues est LA liste) ; index.js ne lit le crochet __facturesVues que derrière MODE_EMULATEURS', () => {
    assert.equal(LISTE_FACTURES_A_VUES, true);
    const code = sansComm((lire('js/modules/achatsfactures/index.js') + lire('js/modules/achatsfactures/ecrans.js')));
    assert.match(code, /\(LISTE_FACTURES_A_VUES && !\(MODE_EMULATEURS && window\.__facturesAncienne === true\)\) \|\| \(MODE_EMULATEURS && window\.__facturesVues === true\)/);
    assert.equal(code.match(/__facturesVues/g).length, 1);
    assert.equal(code.match(/__facturesAncienne/g).length, 1, 'le crochet de l’ancienne page : une seule citation, derrière MODE_EMULATEURS');
  });
  test('P6.11 le code de l’ancienne page reste dans ecrans.js et son Kanban dans ecran.js, en sommeil (retour arrière : LISTE_FACTURES_A_VUES = false)', () => {
    const code = sansComm((lire('js/modules/achatsfactures/index.js') + lire('js/modules/achatsfactures/ecrans.js')));
    assert.match(code, /rendreEcran\(conteneur, \{ filtre: segs\[1\] \?\? null \}\)/);
    assert.match(lire('js/modules/achatsfactures/ecran.js'), /Kanban/);
  });
  test('P6.12 la barre, le menu et les fichiers interdits : registre.js, onglets.js, examiner.js, navigateur.js, router.js ne sont pas touchés (les adresses du menu restent liste et liste/a-examiner)', () => {
    const registre = lire('js/os/registre.js');
    assert.match(registre, /achatsfactures\/liste\/a-examiner/);
    assert.doesNotMatch(registre, /achatsfactures\/(dev|fournisseur)/);
  });
  test('P6.14 aucun innerHTML, aucun stockage dans les fichiers ajoutés ; la navigation ne dépend d’aucun minuteur', () => {
    for (const f of ['js/modules/achatsfactures/onglets-liens.js', 'js/modules/achatsfactures/onglet-fournisseur.js']) {
      const code = sansComm(lire(f));
      assert.doesNotMatch(code, /innerHTML|outerHTML|insertAdjacentHTML|localStorage|sessionStorage|setTimeout|document\.write/, f);
    }
    const liens = sansComm(lire('js/modules/achatsfactures/onglets-liens.js'));
    assert.doesNotMatch(liens, /\bdocument\b|\bwindow\b/);
  });
  test('P6.12 le module Achats n’importe pas un autre module Achats (la fiche commune vient d’achatscommun)', () => {
    for (const f of ['js/modules/achatsfactures/onglet-fournisseur.js', 'js/modules/achatsfactures/index.js', 'js/modules/achatsfactures/ecrans.js']) assert.doesNotMatch(lire(f), /from '\.\.\/achatsfournisseurs\//, f);
    assert.match(lire('js/modules/achatsfactures/onglet-fournisseur.js'), /achatscommun\/fiche-fournisseur-logique\.js/);
  });
});

describe('P6.16 la fiche en modification n’est pas protégée contre la sortie (comme aujourd’hui sur l’écran Fournisseurs)', () => {
  test('P6.16 aucune garde de sortie dans l’onglet du fournisseur ni dans la fiche commune', () => {
    for (const f of ['js/modules/achatsfactures/onglet-fournisseur.js', 'js/modules/achatscommun/fiche-fournisseur.js', 'js/modules/achatscommun/fiche.js']) {
      assert.ok(!/ajouterGardeSortie/.test(sansComm(lire(f))), `${f} ne pose aucune garde de sortie`);
    }
  });
});

describe('B1 l’onglet du fournisseur libère la fiche à l’arrêt', () => {
  test('B1 onglet-fournisseur.js appelle ficheFournisseur.liberer()', () => {
    assert.ok(sansComm(lire('js/modules/achatsfactures/onglet-fournisseur.js')).includes('ficheFournisseur.liberer()'));
  });
});

describe('M1 fichesLues : une panne ou une coupure des agences n’est jamais « fournisseur non reconnu »', async () => {
  const { creerDonnees } = await import('../js/modules/achatsfactures/donnees.js');
  const lecture = (agences) => async (table) => {
    if (table === 'etablissements_fournisseur') { if (agences === 'panne') throw new Error('panne'); return { lignes: [], tronque: agences === 'tronque', message: '' }; }
    return { lignes: table === 'factures' ? [{ id: 'f1', fournisseur: 'Point Q', statut: 'acceptee', chantier_id: null, etablissement_id: null }] : [], tronque: false, message: '' };
  };
  for (const [cas, attendu] of [['ok', true], ['panne', false], ['tronque', false]]) {
    test(`M1 agences ${cas} : fichesLues = ${attendu}`, async () => {
      const r = await creerDonnees({ client: { lire: lecture(cas) }, actions: {} }).chargerFactures();
      assert.equal(r.fichesLues, attendu);
    });
  }
});
