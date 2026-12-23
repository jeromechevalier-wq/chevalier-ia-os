// C3-2b (15/12/2026) : le CONTENU remplace le coefficient à l'écran (js/modules/achatsarticles/contenu.js). Tests logiques, sans serveur ni navigateur.
// Le coefficient reste la seule donnée enregistrée ; le contenu se calcule (1 ÷ coefficient). Exemples inventés, à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BULLE_CONTENU_INCONNU, PHRASES_CONFIRMATION_CONTENU, TEXTE_CONTENU_INVALIDE, coefficientAEnvoyer, coefficientDepuisContenu, coefficientSaisiFenetre, contenuAffiche, contenuInchange, deuxPrix, libellePrixAu, lienContenuChange, lireContenuSaisi, texteContenu,
} from '../js/modules/achatsarticles/contenu.js';
import { coefficientDepuisContenu as coefficientC4 } from '../functions/src/base/suggestions-articles-consigne.js';
import { modeleFiche } from '../js/modules/achatsarticles/fiche-article-logique.js';
import { construireListe, prixRamene, statistiquesLignes, verifierCoefficient } from '../js/modules/achatsarticles/logique.js';
import { contenuCsv, fichierDecisionsHausses, fichierLignesAchat } from '../js/modules/tableauachats/csv.js';
import { ENTETES, ligneCsv } from '../js/modules/achatsarticles/export.js';

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(RACINE, f), 'utf8');
const sansComm = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');

/** Trois fournisseurs d'un article interne au m² : plaques payées 100 €, 120 € et 110 € la plaque, coefficients `coefs` (1 ÷ surface). */
function groupe(coefs = { a1: 0.628, a2: 0.472, a3: 0.943 }, surcouts = { a1: 50, a2: 20 }) {
  const articles = ['a1', 'a2', 'a3'].map((id, i) => ({ id, fournisseur_id: `f${i + 1}`, reference: null, designation: `Plaque ${i + 1}`, unite: 'u', fournisseurs: { nom: `Fournisseur ${i + 1}` } }));
  const references = [{ id: 'r1', nom: 'Plaque de toit', unite_reference: 'm2', actif: true }];
  const rapprochements = articles.map((a) => ({ article_fournisseur_id: a.id, article_reference_id: 'r1', coefficient: coefs[a.id], valide_le: '2026-02-01T10:00:00Z', valide_par: 'Essai', suggere_par_ia: false }));
  const date = '2026-11-10';
  const prix = { a1: 100, a2: 120, a3: 110 };
  const lignesBase = articles.map((a, i) => ({ id: `l${i}`, article_fournisseur_id: a.id, quantite: 10, montant_ht: prix[a.id] * 10, factures: { date_facture: date, created_at: `${date}T10:00:00Z` } }));
  const liste = construireListe(articles, rapprochements, references, statistiquesLignes(lignesBase), null);
  const lignes = articles.map((a, i) => ({ ligne_id: `l${i}`, article_fournisseur_id: a.id, date_prix: date, quantite: 10, montant_ht: prix[a.id] * 10, unite: 'u', unite_reference: 'm2',
    prix_unite_reference: Number.isFinite(coefs[a.id]) && coefs[a.id] > 0 ? prix[a.id] * coefs[a.id] : null, facture_id: `fa-${i}`, numero: `F-${i}`, chantier_id: null, chantier: null }));
  const cartes = new Map(Object.entries(surcouts).map(([id, s]) => [id, { article_fournisseur_id: id, periode_mois: 12, article_reference_id: 'r1', article_moins_cher_id: 'a2', surcout_an: s }]));
  return { refId: 'r1', liste, lignes, surcouts: cartes, fenetre: { du: '2026-01-01', au: '2026-12-31' } };
}

describe('C3-2b le contenu à la place du coefficient', () => {
  test('C3b.12 crayon de la fiche : le lien relu doit être celui qu’on a vu (article interne, contenu, unité), sinon rien n’est écrit', () => {
    const relu = (refId, coefficient, unite) => ({ reference: { id: refId, unite_reference: unite }, rapprochement: { coefficient } });
    const avant = { refId: 'r1', coefficient: 0.628, unite: 'm2' };
    assert.equal(lienContenuChange(relu('r1', 0.628, 'm2'), avant), false);
    assert.equal(lienContenuChange(relu('r1', 0.628, 'M2 '), avant), false);
    assert.equal(lienContenuChange(relu('r2', 0.628, 'm2'), avant), true);
    assert.equal(lienContenuChange(relu('r1', 0.5, 'm2'), avant), true);
    assert.equal(lienContenuChange(relu('r1', 0.628, 'kg'), avant), true);
    assert.equal(lienContenuChange(null, avant), true);
  });

  test('C3b.2 contenu tapé 1,59 : coefficient envoyé 0.628931 ; prix au m² de 15,19 € la plaque = 9,55 €', () => {
    assert.equal(coefficientAEnvoyer({ coefficientOrigine: 1, texteSaisi: '1,59' }), 0.628931);
    assert.equal(Math.round(prixRamene(15.19, coefficientAEnvoyer({ coefficientOrigine: 1, texteSaisi: '1,59' })) * 100) / 100, 9.55); // la vraie fonction du prix ramené
    // La fiche du groupe ramène aussi le prix payé par ce coefficient : 100 € la plaque → 62,89 € le m².
    const m = modeleFiche(groupe({ a1: 0.628931, a2: 1, a3: 1 }, {}));
    assert.equal(Math.round(m.membres.find((r) => r.id === 'a1').prix * 100) / 100, 62.89);
    assert.deepEqual(PHRASES_CONFIRMATION_CONTENU, ['Ça change les prix de tout l’historique de cet article.', 'La décision de hausse de cet article sera à reprendre.']);
    assert.equal(texteContenu(0.628931), '1,59');
  });

  test('C3b.4 aller-retour sans modification : le coefficient d’origine revient EXACTEMENT', () => {
    const cas = [[0.628, '1,5924'], [0.472, '2,1186'], [0.943, '1,0604'], [0.0285714, '35']];
    for (const [c, affiche] of cas) {
      assert.equal(texteContenu(c), affiche);
      assert.equal(coefficientAEnvoyer({ coefficientOrigine: c, texteSaisi: texteContenu(c) }), c);
      assert.equal(coefficientAEnvoyer({ coefficientOrigine: c, texteSaisi: ` ${texteContenu(c)} ` }), c); // blancs du bord ignorés
      assert.equal(coefficientAEnvoyer({ coefficientOrigine: c, texteSaisi: texteContenu(c).includes(',') ? `${texteContenu(c).replace(',', '.')}0` : `${texteContenu(c)}.0` }), c); // comparé EN NOMBRE (C3b.4, relecture Fable)
      assert.equal(contenuInchange(c, texteContenu(c).replace(',', '.')), true);
      // Chemin de la fenêtre « Groupe » : le texte du coefficient de départ revient tel quel.
      assert.equal(coefficientSaisiFenetre(String(c).replace('.', ','), texteContenu(c)), String(c).replace('.', ','));
    }
    assert.equal(contenuAffiche(0.628), 1.5924);
    // 4 décimales au-dessus de 1, 4 chiffres significatifs en dessous : un coefficient de 25 000 ne donne jamais 0.
    assert.equal(contenuAffiche(1 / 4000), 4000);
    assert.equal(contenuAffiche(4000), 0.00025);
    assert.equal(contenuAffiche(25000), 0.00004);
    assert.equal(texteContenu(25000), '0,00004');
    assert.equal(texteContenu(1 / 25000), '25000');
    for (const c of [4000, 25000, 3, 7]) assert.equal(coefficientAEnvoyer({ coefficientOrigine: c, texteSaisi: texteContenu(c) }), c);
    assert.equal(contenuAffiche('0.5'), 2);
    for (const faux of [0, -1, null, undefined, NaN, 'abc']) assert.equal(contenuAffiche(faux), null);
  });

  test('C3b.5 saisie invalide (0, -2, « abc », vide, 1e7) : le message exact, rien à envoyer', () => {
    assert.equal(TEXTE_CONTENU_INVALIDE, 'Indique un nombre plus grand que 0 (par exemple 1,59).');
    for (const t of ['0', '-2', 'abc', '', '   ', '1e7', '1,5,9', '0x10']) {
      assert.deepEqual(lireContenuSaisi(t), { erreur: TEXTE_CONTENU_INVALIDE }, t);
      assert.equal(coefficientAEnvoyer({ coefficientOrigine: 1, texteSaisi: t }), null, t);
      assert.equal(coefficientSaisiFenetre('1', t), t.trim() === '' ? '' : '?', t);
    }
    assert.deepEqual(lireContenuSaisi('1,59'), { valeur: 1.59 });
    assert.deepEqual(lireContenuSaisi('1.59'), { valeur: 1.59 });
    assert.deepEqual(lireContenuSaisi('35'), { valeur: 35 });
    // Fraction (comme le champ « Coef. » d'avant : la fonction n'est pas perdue).
    assert.deepEqual(lireContenuSaisi('35/25'), { valeur: 1.4 });
    assert.deepEqual(lireContenuSaisi('3/4'), { valeur: 0.75 });
    assert.equal(coefficientAEnvoyer({ coefficientOrigine: 1, texteSaisi: '35/25' }), Number((1 / 1.4).toPrecision(6)));
    assert.equal(coefficientSaisiFenetre('1', '3/4'), '1,33333');
    for (const t of ['3/0', '1/2/3', 'a/2']) assert.deepEqual(lireContenuSaisi(t), { erreur: TEXTE_CONTENU_INVALIDE }, t);
  });

  test('C3b.6 la règle est celle de C4 (functions/src/base/suggestions-articles-consigne.js) sur toute la liste', () => {
    for (const x of [25, 35, 1, 0.5, 1.59, 0.0216, 100, 3, 0.000001, 1e6, 0, -3, NaN, 1e7]) assert.equal(coefficientDepuisContenu(x), coefficientC4(x), String(x));
    // Le coefficient tapé passe le contrôle de la fenêtre (verifierCoefficient) sans changer.
    for (const x of [1.59, 35, 0.0216]) assert.equal(verifierCoefficient(String(coefficientDepuisContenu(x)).replace('.', ',')).valeur, coefficientDepuisContenu(x));
  });

  test('deux prix seulement si un contenu n’est pas 1 ; l’en-tête du prix ramené dit son unité', () => {
    assert.equal(deuxPrix([{ coefficient: 1 }, { coefficient: 1 }]), false);
    assert.equal(deuxPrix([{ coefficient: 1 }, { coefficient: 1 + 1e-12 }]), false);
    assert.equal(deuxPrix([{ coefficient: 1 }, { coefficient: 0.628 }]), true);
    assert.equal(deuxPrix([{ coefficient: null }, { coefficient: 1 }]), false);
    assert.equal(libellePrixAu('m2'), 'Prix au m²');
    assert.equal(libellePrixAu('kg'), 'Prix au kg');
    assert.equal(libellePrixAu('sac'), 'Prix au sac');
    assert.equal(libellePrixAu('u'), 'Prix à l’unité');
    assert.equal(libellePrixAu('t'), 'Prix à la tonne');
    assert.equal(libellePrixAu('h'), 'Prix à l’heure');
    assert.equal(libellePrixAu('palette'), 'Prix à la palette');
    assert.equal(libellePrixAu('boite'), 'Prix à la boîte');
    assert.equal(libellePrixAu('planche'), 'Prix à la planche');
    assert.equal(libellePrixAu('zorglub'), 'Prix par zorglub');
    assert.equal(libellePrixAu('ens'), 'Prix par ensemble'); // le mot lisible, jamais le code « ens »
  });

  test('C3b.7 contenu inconnu (faux membre) : la ligne reste, sans prix ramené ni surcoût ; les autres se comparent justes', () => {
    const m = modeleFiche(groupe({ a1: 0.628, a2: null, a3: 0.943 }, { a1: 50 }));
    assert.equal(m.membres.length, 3);
    const inconnu = m.membres.find((r) => r.id === 'a2');
    assert.equal(inconnu.contenuInconnu, true);
    assert.equal(inconnu.prix, null);
    assert.equal(inconnu.ecart, null);
    assert.equal(inconnu.prixNet, 120); // le prix payé reste écrit
    assert.equal(BULLE_CONTENU_INCONNU, 'Contenu inconnu : indique-le avec le crayon.');
    // a1 : 100 × 0,628 = 62,80 ; a3 : 110 × 0,943 = 103,73 → a1 le moins cher, a3 +65,2 %
    assert.deepEqual(m.membres.filter((r) => r.moinsCher).map((r) => r.id), ['a1']);
    assert.ok(Math.abs(m.membres.find((r) => r.id === 'a3').ecart.euros - (103.73 - 62.8)) < 1e-9);
    assert.equal(m.comparaison.ids.includes('a2'), false);
  });

  test('C3b.11 prix inchangés : prix ramenés, écarts et surcoûts identiques au centime quand les contenus ne bougent pas', () => {
    const avant = modeleFiche(groupe());
    // Les contenus relus de l'écran renvoient le coefficient exact : la base garde les mêmes, le calcul ne bouge pas.
    const coefs = Object.fromEntries(avant.membres.map((r) => [r.id, coefficientAEnvoyer({ coefficientOrigine: r.coefficient, texteOrigine: texteContenu(r.coefficient), texteSaisi: texteContenu(r.coefficient) })]));
    const apres = modeleFiche(groupe(coefs));
    const cent = (v) => (v === null || v === undefined ? v : Math.round(v * 100) / 100);
    for (const r of avant.membres) {
      const s = apres.membres.find((x) => x.id === r.id);
      assert.equal(cent(s.prix), cent(r.prix));
      assert.equal(cent(s.ecart?.euros), cent(r.ecart?.euros));
      assert.deepEqual(s.enTrop, r.enTrop);
    }
    assert.deepEqual(['a1', 'a2', 'a3'].map((id) => cent(avant.membres.find((r) => r.id === id).prix)), [62.8, 56.64, 103.73]);
  });

  test('C3b.10 exports : le coefficient brut reste, le contenu s’ajoute ; « Prix payé » dans les lignes d’achat', () => {
    assert.deepEqual(ENTETES.slice(-2), ['Coefficient', 'Contenu (en unité de référence)']);
    const x = groupe().liste.find((y) => y.article.id === 'a1');
    assert.deepEqual(ligneCsv(x).slice(-2), [0.628, 1.5924]);
    assert.equal(fichierLignesAchat([]).entetes[6], 'Prix payé');
    const d = fichierDecisionsHausses([{ coefficient_decision: 0.5 }]);
    const i = d.entetes.indexOf('Coefficient');
    assert.equal(d.entetes[i + 1], 'Contenu (en unité de référence)');
    assert.equal(d.lignes[0][i], 0.5);
    assert.equal(d.lignes[0][i + 1], 2);
    for (const c of [0.628, 0.0285714, 1, 4000, 25000, 1 / 4000, 1 / 25000, 0, -1, null, NaN]) assert.equal(contenuCsv(c), contenuAffiche(c), String(c)); // même règle que l'écran
  });

  test('C3b.9 aucun « Coef. » ni « Prix net » écrit à l’écran par les fichiers touchés', () => {
    const fichiers = ['js/modules/achatsarticles/ecran-association.js', 'js/modules/achatsarticles/fiche-article.js', 'js/modules/achatsarticles/tableau-groupe.js',
      'js/modules/tableauachats/onglet-prix.js']; // 23/12/2026 : onglet-lignes.js (ancien tableau de bord) est supprimé
    for (const f of fichiers) {
      const t = sansComm(lire(f));
      assert.doesNotMatch(t, /'Coef\.'|· coef |'Prix en unité de référence'/, f);
      assert.doesNotMatch(t, /Prix net(?! HT)/i, f); // aussi dans les aides et les phrases
    }
    assert.doesNotMatch(sansComm(lire('js/modules/achatsarticles/contenu.js')), /\b(Jérôme|Jerome|Charles|Ingrid|Sandrine)\b/);
  });
});
