// PR « Chantiers sur les onglets à deux niveaux » (rang 2 sur 4, 05/12/2026) : tests logiques, sans serveur ni navigateur.
//  A1 un clic de ligne ouvre le poste du chantier (une clé par chantier) ; A2 les mots du niveau et les lignes de la fiche ; A3 données manquantes (« – ⓘ ») ; A4 l'exemple à 100 € ;
//  A5 la facture est un sous-onglet du même onglet ; A8 le lien « sans chantier » ; A9 repli sans coque ; verrous de code (modules, prénoms, aucune nouvelle porte).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { posteDeChantier, adresseChantier, adresseFactureDeChantier } from '../js/modules/achatscommun/onglet-chantier-liens.js';
import * as F from '../js/modules/achatschantiers/fiche-logique.js';
import { cleDeChose } from '../js/os/postes.js';
import { euros } from '../js/modules/achatschantiers/logique.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const nbsp = (t) => String(t).replace(/[  ]/g, ' ');

// L'exemple à 100 € : budget 100 €, 60 € acceptés, une facture de 10 € à valider.
const CHIFFRES_100 = { chantier_id: 'c1', budget_ht: 100, budget_renseigne: true, accepte_ht: 60, en_attente_ht: 10, reste_ht: 40, pct_budget_consomme: 60, niveau: 'ok' };
const ligne = (o) => ({ facture_id: 'f1', numero: 'FA-1', fournisseur_affiche: 'Aciers Exemple', statut: 'acceptee', montant_ht: 60, date_ref: '2026-11-10', mois: '2026-11', ...o });

describe('Chantiers sur les onglets', () => {
  test('A1 la liste vise le poste du chantier : une clé par chantier, l’adresse de la fiche, un titre jamais vide', () => {
    const p = posteDeChantier('c1', 'Villa Orvaline');
    assert.deepEqual([p.cle, p.type, p.titre, p.adresse], [cleDeChose('chantier', 'c1'), 'chantier', 'Villa Orvaline', 'achatschantiers/chantier/c1']);
    for (const nom of [null, undefined, '', '   ', 12]) assert.equal(posteDeChantier('c1', nom).titre, 'Chantier');
    assert.equal(posteDeChantier('c1', '  <b>Gras</b> ').titre, '<b>Gras</b>');
    assert.equal(posteDeChantier(null, 'x'), null);
    assert.notEqual(posteDeChantier('c1', 'x').cle, posteDeChantier('c2', 'x').cle);
    assert.equal(adresseChantier('a/b c'), 'achatschantiers/chantier/a%2Fb%20c');
  });

  test('A5 une facture est un sous-onglet du MÊME onglet : même clé, adresse du module Factures', () => {
    const fiche = posteDeChantier('c1', 'Villa Orvaline');
    const facture = posteDeChantier('c1', 'Villa Orvaline', 'f9');
    assert.equal(facture.cle, fiche.cle);
    assert.equal(facture.adresse, 'achatsfactures/chantier/c1/f9');
    assert.equal(adresseFactureDeChantier('c1', 'a b'), 'achatsfactures/chantier/c1/a%20b');
  });

  test('A2 les mots du niveau sont les mêmes partout, et seul un mauvais niveau se dit dans la liste', () => {
    assert.equal(F.motNiveau('ok'), 'Dans le budget');
    assert.equal(F.motNiveau('a_surveiller'), 'À surveiller');
    assert.equal(F.motNiveau('depasse'), 'Budget dépassé');
    assert.equal(F.motNiveau('budget_non_renseigne'), '');
    assert.deepEqual(['ok', 'a_surveiller', 'depasse', 'budget_non_renseigne', null].map(F.niveauMauvais), [false, true, true, false, false]);
  });

  test('A4 l’exemple à 100 € : accepté 60, en attente 10, reste 40, part 60 %, « 30 € si l’attente est comptée »', () => {
    const l = F.lignesResume(CHIFFRES_100);
    const v = Object.fromEntries(l.map((x) => [x.id, nbsp(x.valeur)]));
    assert.equal(v.budget, '100,00 €');
    assert.equal(v.accepte, '60,00 €');
    assert.equal(v.attente, '10,00 €');
    assert.equal(v.reste, '40,00 €');
    assert.match(v.pct, /^60(,0)? ?%$/);
    assert.ok(l.every((x) => !x.manque));
    assert.equal(F.resteSiAccepte(CHIFFRES_100), 30);
    assert.equal(nbsp(F.texteResteSiAccepte(CHIFFRES_100)), '30,00 € si l’attente est comptée');
    assert.equal(F.resteSiAccepte({ ...CHIFFRES_100, en_attente_ht: 0 }), null);
    assert.equal(F.resteSiAccepte({ ...CHIFFRES_100, budget_renseigne: false }), null);
    assert.equal(F.resteSiAccepte(null), null);
  });

  test('A4 le titre « Factures reliées » : « 2 · dont 1 à valider (10 €) » ; sans facture à valider, seulement le nombre ; aucune facture : rien', () => {
    const f = F.facturesReliees([ligne({ facture_id: 'f1', statut: 'acceptee', montant_ht: 60 }), ligne({ facture_id: 'f2', statut: 'a_valider', montant_ht: 10, date_ref: '2026-11-20', mois: '2026-11' })]);
    assert.equal(nbsp(F.resumeFactures(f)), '2 · dont 1 à valider (10,00 €)');
    assert.equal(F.resumeFactures(f.filter((x) => x.statut === F.STATUT_ACCEPTEE)), '1');
    assert.equal(F.resumeFactures([]), null);
    assert.deepEqual(f.map((x) => x.id), ['f2', 'f1']); // « à valider » en premier
  });

  test('A4 les dépenses par mois : seulement les acceptées, un mois sans dépense est là (à 0), le total égale « Accepté »', () => {
    const f = F.facturesReliees([
      ligne({ facture_id: 'f1', montant_ht: 60, mois: '2026-09', date_ref: '2026-09-05' }),
      ligne({ facture_id: 'f3', montant_ht: 25, mois: '2026-11', date_ref: '2026-11-05' }),
      ligne({ facture_id: 'f4', montant_ht: -5, mois: '2026-11', date_ref: '2026-11-06' }), // un avoir compte en négatif
      ligne({ facture_id: 'f2', statut: 'a_valider', montant_ht: 10, mois: '2026-12', date_ref: '2026-12-01' }),
    ]);
    assert.deepEqual(F.depensesParMois(f), [{ mois: '2026-09', total: 60, vide: false }, { mois: '2026-10', total: 0, vide: true }, { mois: '2026-11', total: 20, vide: false }]);
    assert.equal(F.totalDepenses(f), 80);
    assert.deepEqual(F.depensesParMois([]), []);
    assert.deepEqual(F.depensesParMois(F.facturesReliees([ligne({ statut: 'a_valider' })])), []);
    assert.equal(F.hauteurBarre(0, 60), 0);
    assert.equal(F.hauteurBarre(60, 60), 100);
    assert.equal(F.hauteurBarre(-5, 60), 0);
    assert.equal(F.libelleMois('2026-10'), 'oct.');
    assert.equal(F.libelleMois('2026-10', true), 'oct. 2026');
  });

  test('A3 données manquantes : chaque case dit pourquoi (« – ⓘ »), rien ne disparaît', () => {
    const sansBudget = F.lignesResume({ chantier_id: 'c2', budget_ht: 0, budget_renseigne: false, accepte_ht: 0, en_attente_ht: 0, reste_ht: 0, pct_budget_consomme: null, niveau: 'budget_non_renseigne' });
    assert.equal(sansBudget.length, 5);
    const budget = sansBudget.find((x) => x.id === 'budget');
    assert.equal(budget.manque, 'Budget non renseigné : saisis-le avec « Modifier ».');
    assert.match(sansBudget.find((x) => x.id === 'pct').manque, /saisis le budget avec « Modifier »/);
    const absente = F.lignesResume(null);
    assert.equal(absente.length, 5);
    assert.ok(absente.every((x) => x.manque), 'ligne de chiffres absente : cinq « – ⓘ »');
    const panne = F.lignesResume(null, { disponible: false });
    assert.ok(panne.every((x) => x.manque === F.BULLES_FICHE.pasDisponible));
    const d = F.lignesDetails({ nom: 'X', client: null, adresse: '  ', code: 'CH-1', date_debut: null, date_fin_prevue: '2026-12-31', date_fin_reelle: null });
    assert.equal(d.length, 6);
    assert.equal(d.find((x) => x.cle === 'client').valeur, '—');
    assert.match(d.find((x) => x.cle === 'fin-reelle').manque, /Terminé/);
    assert.equal(d.find((x) => x.cle === 'code').valeur, 'CH-1');
    assert.equal(F.nomChantier({ nom: '   ' }), 'Chantier');
  });

  test('A2 la légende : fournisseurs désignés par des lettres A, B, C classées par dépense acceptée', () => {
    const f = F.facturesReliees([ligne({ facture_id: 'f1', fournisseur_affiche: 'Petit Fournisseur', montant_ht: 10 }), ligne({ facture_id: 'f2', fournisseur_affiche: 'Gros Fournisseur', montant_ht: 90 }), ligne({ facture_id: 'f3', fournisseur_affiche: 'Attente Seule', statut: 'a_valider', montant_ht: 5 })]);
    const { liste } = F.legendeFournisseurs(f);
    assert.deepEqual(liste.map((x) => [x.lettre, x.nom]), [['A', 'Gros Fournisseur'], ['B', 'Petit Fournisseur'], ['C', 'Attente Seule']]);
    assert.equal(euros(liste[0].depense).replace(/[  ]/g, ' '), '90,00 €');
  });

  test('une facture illisible ne casse rien : sans identifiant elle est écartée, sans fournisseur « Fournisseur inconnu »', () => {
    const f = F.facturesReliees([{ facture_id: null }, null, { facture_id: 'x', statut: 'acceptee', montant_ht: '12,5' }, { facture_id: 'y', montant_ht: '12.5', date_facture: '2026-11-03' }]);
    assert.equal(f.length, 2);
    assert.equal(f.find((x) => x.id === 'y').fournisseur, 'Fournisseur inconnu');
    assert.equal(f.find((x) => x.id === 'y').montant, 12.5);
    assert.equal(F.facturesReliees(null).length, 0);
  });

  test('A9 le repli reste : la liste garde la fenêtre « Modifier » sans onglets, la fenêtre garde son bloc de chiffres', () => {
    const ecran = sansComm(lire('js/modules/achatschantiers/ecran.js'));
    assert.match(ecran, /Boolean\(poste\?\.ouvrirOnglet\) && ongletsPossibles\(\)/);
    assert.match(ecran, /poste\.ouvrirOnglet\(posteDeChantier\(c\.id, c\.nom\)\); return;/);
    assert.match(ecran, /void ouvrirFenetre\(c\)/); // erreur de la coque ou pas d'onglet : l'ancienne fenêtre
    assert.match(ecran, /sansChiffres: ongletsActifs\(\)/);
    const fenetre = sansComm(lire('js/modules/achatscommun/fenetre-chantier.js'));
    assert.match(fenetre, /creation \|\| sansChiffres \? null : blocChiffres/);
    assert.match(fenetre, /sansChiffres = false/);
    const ecrans = sansComm(lire('js/modules/achatschantiers/ecrans.js'));
    assert.match(ecrans, /MODE_EMULATEURS && window\.__chantiersAncienne === true/);
    assert.match(ecrans, /segs\[0\] === 'chantier' && segs\.length === 2/);
    assert.match(ecrans, /rendreEcran\(conteneur, \{ seul: segs\[1\] \?\? null, poste \}\)/); // la route du village (liste/<id>) garde son sens
  });

  test('A8 le lien « sans chantier » ouvre la PAGE des Factures (le menu = une page : jamais d’onglet de liste, B1 du 06/12/2026)', () => {
    const fiche = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    assert.doesNotMatch(fiche, /cleDeListe/);
    assert.match(fiche, /Voir les factures sans chantier/);
    assert.match(fiche, /naviguer\(ROUTE_FACTURES\)/);
  });

  test('A5 la fiche lit seulement par donnees.js, n’écrit que par les actions existantes, et n’importe aucun autre module Achats (seulement achatscommun)', () => {
    for (const nom of ['fiche-chantier.js', 'fiche-logique.js', 'ecran.js', 'ecrans.js']) {
      const code = sansComm(lire(`js/modules/achatschantiers/${nom}`));
      const imports = [...code.matchAll(/from '(\.\.\/[^']+)'/g)].map((m) => m[1]);
      for (const i of imports) assert.doesNotMatch(i, /^\.\.\/achats(factures|fournisseurs|negociations)|^\.\.\/tableauachats/, `${nom} importe ${i}`);
    }
    const fiche = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    assert.doesNotMatch(fiche, /fetch\(|appelerActionMetier|\.lire\(/); // aucun appel réseau écrit ici
    const donnees = sansComm(lire('js/modules/achatscommun/chantiers-donnees.js'));
    assert.match(donnees, /VUE_FACTURES_CHANTIER = 'v_td_factures'/);
    assert.match(donnees, /\['statut', 'in', \['a_valider', 'acceptee'\]\]/);
    assert.doesNotMatch(donnees, /creer_\w+_chantier_facture|nouvelle_action/);
  });

  test('A9 facture de chantier ouverte à froid : l’onglet prend le nom du chantier lu, l’adresse sans facture mène à la fiche, le défilement gardé est le dernier vu', () => {
    const ecrans = sansComm(lire('js/modules/achatsfactures/ecrans.js'));
    assert.match(ecrans, /surFactureLue/);
    assert.match(ecrans, /poste\.titre === TITRE_CHANTIER_PAR_DEFAUT/);
    assert.match(ecrans, /naviguer\(adresseChantier\(decodeURIComponent\(segs\[1\]\)\), \{ remplacer: true \}\)/);
    assert.match(sansComm(lire('js/modules/achatsfactures/onglet-facture-sous.js')), /surFactureLue\?\.\(f\)/);
    const ecran = sansComm(lire('js/modules/achatschantiers/ecran.js'));
    assert.match(ecran, /let dernierDefilement/);
    assert.match(ecran, /defilement: dernierDefilement/);
    for (const f of ['js/modules/achatsfournisseurs/ecran.js', 'js/modules/achatsfournisseurs/ecrans.js']) assert.match(sansComm(lire(f)), /from '\.\.\/achatscommun\/onglets-possibles\.js'/);
  });

  test('A2 la note du Résumé, le cadenas du code et la bulle « sans budget » sont sur la fiche', () => {
    assert.equal(F.NOTE_RESUME, 'Budget d’achats (compté = factures d’achat qui comptent).');
    assert.match(F.BULLES_FICHE.sansBudgetCalcul, /Reste et part du budget ne se calculent pas sans budget/);
    const fiche = sansComm(lire('js/modules/achatschantiers/fiche-chantier.js'));
    assert.match(fiche, /note: NOTE_RESUME/);
    assert.match(fiche, /bulleCadenas\(PHRASE_CODE_CHANTIER/);
  });

  test('aucun prénom dans les fichiers de la fiche (règle « jamais de prénom »)', () => {
    for (const f of ['js/modules/achatschantiers/fiche-chantier.js', 'js/modules/achatschantiers/fiche-logique.js', 'js/modules/achatscommun/onglet-chantier-liens.js']) assert.doesNotMatch(lire(f), /Jérôme|Charles|Ingrid|Sandrine/);
  });

  test('A10 le CSS de la fiche n’écrit aucune couleur en dur (variables seulement)', () => {
    const css = lire('css/achatschantiers.css');
    const debut = css.indexOf('.page-fiche-chantier');
    assert.ok(debut > -1, 'les styles de la fiche existent');
    assert.doesNotMatch(css.slice(debut), /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
