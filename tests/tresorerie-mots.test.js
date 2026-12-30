// Trésorerie, PR E (16/12/2026) : les mots de Jérôme. « à recevoir » → « à encaisser », « REÇU » → « ENCAISSÉ », « Prévision » → « Solde à venir », « facture refusée dans les Achats » → « rejetée ».
// Les IDENTIFIANTS ne bougent pas (a_recevoir, recu, total-a-recevoir…). Un test par critère du brief E (E3 à E8 ici ; E1 et E2 dans tests/e2e/tresorerie-mots.spec.js). Données INVENTÉES (« Société A », 100 €).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';
import { fabriquerClasseurTresorerie, MOT_ETAT as MOT_ETAT_EXCEL, NOM_ONGLET_PREVISION, TEXTES as TEXTES_EXCEL, mentionEtat as mentionExcel } from '../functions/src/base/tresorerie-excel.js';
import { construireCourriel, PHRASE_SANS_SOLDE, RAISON_SOLDE_ABSENT, RUBRIQUES } from '../functions/src/base/tresorerie-courriel-contenu.js';
import { construirePrevision } from '../functions/src/base/tresorerie-prevision.js';
import { enCentimes } from '../functions/src/base/tresorerie-base.js';
import * as R from '../functions/src/base/tresorerie-reprise.js';
import { MOT_ETAT, VUES_TABLEAU, TEXTES, LEGENDE, mentionEtat } from '../js/modules/tresorerie/logique.js';
import { resumeHistorique, actionsPossibles } from '../js/modules/tresorerie/logique-fenetres.js';
import { fabriquerClasseurEssai, serie as d, PLAN_ESSAI, entete } from './_classeur-reprise.js';

const AUJ = '2026-12-15';
let n = 0;
const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01',
    montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
/** Une ligne à payer, une ligne client à encaisser, une ligne client encaissée en décembre, une à encaisser sans date. */
const LIGNES = () => [
  ligne({ nom: 'Société A', numero: 'FA-1' }),
  ligne({ nom: 'Société B', sens: 'client', numero: 'FC-1', montant_signe: 10000, date_echeance: '2026-12-18', date_saisie: '2026-12-18' }),
  ligne({ nom: 'Société C', sens: 'client', numero: 'FC-2', montant_signe: 10000, date_echeance: '2026-12-05', date_saisie: '2026-12-05', regle_le: '2026-12-06' }),
  ligne({ nom: 'Société D', sens: 'client', numero: 'FC-3', montant_signe: 10000, date_echeance: null, date_saisie: null }),
];
const RESUME = {
  solde_saisi: '1000.00', date_solde: '2026-12-08', saisi_jour: '2026-12-08', paye_depuis: '100.00', recu_depuis: '100.00', solde_calcule: '1000.00', a_payer_fin_mois: '100.00', nb_sans_date: 0,
  a_recevoir_fin_mois: '100.00', dont_en_retard: '0.00', va_rester: '1000.00', fin_mois: '2026-12-31',
};
const SEMAINES = [{ rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '100.00', a_recevoir: '100.00', solde_fin: '1000.00' }];
const brute = (id, nom, montant, date) => ({ echeance_id: id, nom, numero: id, montant, date_echeance: date, est_regle: false, delegation: false, regle_le: null });
const prevision = (resume = RESUME) => construirePrevision({ aujourdhui: AUJ, resume, semaines: resume.solde_saisi ? SEMAINES : [], lignes: [brute('sans-date', 'Société D', '100.00', null)] }, enCentimes);
const SANS_SOLDE = { ...RESUME, solde_saisi: null, date_solde: null, saisi_jour: null, paye_depuis: null, recu_depuis: null, solde_calcule: null, va_rester: null };

/** Toutes les chaînes d'un classeur (chaînes partagées et chaînes en ligne de chaque onglet) et les noms des onglets. */
function textesDuClasseur(octets) {
  const cl = ouvrirClasseur(octets);
  const brut = [cl.texte('xl/sharedStrings.xml') ?? '', ...cl.feuilles.map((f) => cl.texte(f.chemin))].join('\n');
  return { noms: cl.feuilles.map((f) => f.nom), textes: [...brut.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]) };
}

describe('E3 le fichier Excel', () => {
  test('E3 onglet « Solde à venir », titre « Trésorerie : Solde à venir », états « à encaisser » et « ENCAISSÉ » ; aucun « recevoir », « REÇU » ni « Prévision »', () => {
    assert.equal(NOM_ONGLET_PREVISION, 'Solde à venir');
    assert.equal(MOT_ETAT_EXCEL.a_recevoir, 'à encaisser');
    assert.equal(MOT_ETAT_EXCEL.recu, 'ENCAISSÉ');
    assert.equal(TEXTES_EXCEL.aRecevoir, 'À encaisser');
    assert.equal(mentionExcel({ etat: 'recu', paye_en: '2026-12' }), 'encaissée en déc.');
    for (const resume of [RESUME, SANS_SOLDE]) {
      const f = fabriquerClasseurTresorerie({ lignes: LIGNES(), prevision: prevision(resume), aujourdhui: AUJ });
      const { noms, textes } = textesDuClasseur(f.octets);
      assert.equal(noms.at(-1), 'Solde à venir');
      const tout = textes.join('\n');
      assert.ok(tout.includes('Trésorerie : Solde à venir'), 'titre de l’onglet');
      assert.ok(textes.includes('à encaisser'), 'état « à encaisser »');
      assert.ok(textes.includes('ENCAISSÉ'), 'état « ENCAISSÉ »');
      if (resume.solde_saisi) assert.ok(tout.includes('Encaissé depuis cette saisie'));
      assert.ok(tout.includes('Encore à encaisser d’ici la fin du mois'));
      for (const interdit of [/recevoir/i, /REÇU/, /Reçu/, /Prévision/, /PRÉVISION/]) assert.doesNotMatch(tout, interdit, String(interdit));
    }
  });
});

describe('E4 l’e-mail du lundi', () => {
  test('E4 aucun « recevoir » ni « Prévision » dans le texte et le HTML ; « Solde à venir » à la place ; « À encaisser » dans les rubriques', () => {
    assert.equal(PHRASE_SANS_SOLDE, 'Aucun solde tapé : tape le solde lu à la banque dans le Solde à venir.');
    assert.match(RAISON_SOLDE_ABSENT, /Solde à venir/);
    assert.match(RUBRIQUES.find((r) => r.id === 'a_recevoir').titre, /^À encaisser sous 7 jours/);
    assert.match(RUBRIQUES.find((r) => r.id === 'a_recevoir').vide, /^Rien à encaisser sous 7 jours/);
    for (const p of [{ saisie: null, fin_mois: null }, { saisie: { montant: 100000 }, va_rester: null, solde_calcule: null, fin_mois: null }]) {
      for (const lignes of [LIGNES(), []]) {
        const c = construireCourriel({ lignes, prevision: p, aujourdhui: AUJ, lien: 'https://app.exemple.test/#/tresorerie/tableau' });
        for (const [quoi, s] of [['texte', c.texte], ['html', c.html]]) {
          assert.doesNotMatch(s, /recevoir/i, quoi);
          assert.doesNotMatch(s, /Prévision|PRÉVISION/, quoi);
          assert.match(s, /encaisser/, quoi);
          assert.match(s, /Solde à venir/, quoi);
        }
      }
    }
    // Une ligne client sans date dit « (à encaisser) » ; le total des sans date dit « à encaisser ».
    const c = construireCourriel({ lignes: LIGNES(), prevision: { saisie: null, fin_mois: null }, aujourdhui: AUJ, lien: '' });
    assert.match(c.texte, /Société D, facture FC-3, .*\(à encaisser\)/);
    assert.match(c.texte, /Sans date : \d+ factures?, dont à payer /);
  });
});

describe('E5 la fenêtre « Retirées » et l’historique', () => {
  test('E5 une ligne retirée par le pont : « Retirée automatiquement (facture rejetée dans les Achats) »', () => {
    assert.equal(resumeHistorique({ action: 'retrait_auto' }), 'Retirée automatiquement (facture rejetée dans les Achats)');
    // « Retirée » est gardé (Jérôme, Q7 du 16/12).
    assert.match(resumeHistorique({ action: 'retirer', apres: { commentaire_retrait: 'doublon' } }), /^Retirée : doublon$/);
  });
});

// E6 : le garde-fou. Le code des fichiers de la Trésorerie (écran et serveur), SANS les commentaires : aucune chaîne affichée ne dit encore les anciens mots.
const RACINE = fileURLToPath(new URL('..', import.meta.url));
const FICHIERS = [
  ...readdirSync(`${RACINE}js/modules/tresorerie`).filter((f) => f.endsWith('.js')).map((f) => `js/modules/tresorerie/${f}`),
  ...readdirSync(`${RACINE}functions/src/base`).filter((f) => /^tresorerie-.*\.js$/.test(f) || f === 'pont-tresorerie.js').map((f) => `functions/src/base/${f}`),
];
/** Le code sans ses commentaires (« /* … *\/ » et « // » en début de ligne ou après un blanc ; « https:// » n'est pas un commentaire). */
const sansCommentaires = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
/** Les anciens mots, tels que l'utilisateur les lisait. Liste blanche : « reçue par les Achats » (une facture REÇUE par courrier, pas un encaissement) et « reçue en double » (mots du dessin validé « Reporter le paiement », lot B). */
// Une seule exception (30/12/2026) : les mots d'une recette découpée en échéances, « à recevoir en N fois », écrits sur cette ligne et nulle part ailleurs.
const DECOUPAGE_RECETTE = "const VERBE_DECOUPAGE_RECETTE = 'à recevoir';";
const INTERDITS = [/[àÀ] recevoir/, /REÇU\b/, /Reçu depuis/, /\breçue\b(?! par les Achats| en double)/i, /Prévision(?!nel)/, /PRÉVISION/, /refusée dans les Achats/, /Elle est reçue/];

describe('E6 le garde-fou des anciens mots', () => {
  test('E6 aucun fichier de la Trésorerie n’écrit « à recevoir », « REÇU », « Prévision » ni « refusée dans les Achats » hors commentaire', () => {
    assert.ok(FICHIERS.length > 20, `fichiers lus : ${FICHIERS.length}`);
    const trouves = [];
    for (const f of FICHIERS) {
      const lignes = sansCommentaires(readFileSync(`${RACINE}${f}`, 'utf8')).split('\n');
      lignes.forEach((l, i) => { if (l.trim() === DECOUPAGE_RECETTE) return; for (const re of INTERDITS) if (re.test(l)) trouves.push(`${f}:${i + 1} ${re} → ${l.trim().slice(0, 120)}`); });
    }
    assert.deepEqual(trouves, []);
  });
  test('E6 le garde-fou voit bien un ancien mot (essai sur un faux fichier)', () => {
    const essai = sansCommentaires("// à recevoir dans un commentaire : permis\nconst X = 'À recevoir';\nconst Y = 'reçue par les Achats';");
    const touches = essai.split('\n').filter((l) => INTERDITS.some((re) => re.test(l)));
    assert.deepEqual(touches, ["const X = 'À recevoir';"]);
  });
});

describe('E7 les identifiants n’ont pas bougé', () => {
  test('E7 clés a_recevoir et recu, bouton a_recevoir, légende a_recevoir : seuls les mots changent', () => {
    assert.equal(MOT_ETAT.a_recevoir, 'à encaisser');
    assert.equal(MOT_ETAT.recu, 'ENCAISSÉ');
    assert.equal(VUES_TABLEAU.find((v) => v.id === 'a_recevoir')?.libelle, 'À encaisser en');   // PR C : les boutons sont devenus des vues (« À encaisser en décembre 26 »)
    assert.equal(TEXTES.totalRecevoir, 'À encaisser');
    assert.deepEqual(LEGENDE.map((l) => [l.etat, l.texte]), [['impaye', 'IMPAYÉ (date passée)'], ['a_payer', 'à payer'], ['paye', 'PAYÉ / ENCAISSÉ'], ['a_recevoir', 'à encaisser'], ['delegation', 'DÉLÉGATION']]);
    assert.equal(mentionEtat({ etat: 'recu', paye_en: '2026-12' }), 'encaissée en déc.');
    assert.equal(actionsPossibles({ ...ligne(), sens: 'client', montant_signe: 10000, solde: false })[0].libelle, 'Elle est encaissée');
    // La réponse du serveur garde ses clés (le faux réseau et l'écran les lisent).
    const p = prevision();
    assert.ok('a_recevoir_fin_mois' in p && 'recu_depuis' in p && 'nb_a_recevoir_sans_date' in p);
  });
});

describe('E8 la reprise d’un ancien classeur', () => {
  test('E8 un classeur avec un onglet « Prévision » (ancien) et un « Solde à venir » (nouveau) : les deux sont mis de côté, le mois est lu', () => {
    const octets = fabriquerClasseurEssai([
      { nom: 'Janvier 2026', lignes: [...entete(), ['Société A', 'FA-1', d('2026-01-02'), -100, d('2026-01-20')]] },
      { nom: 'Prévision', lignes: [['Solde', 100]] },
      { nom: 'Solde à venir', lignes: [['Solde', 100]] },
    ]);
    const lu = R.lireClasseurReprise(octets, PLAN_ESSAI());
    assert.deepEqual(lu.onglets.map((o) => o.mois), ['2026-01']);
    assert.deepEqual(lu.onglets_ignores, ['Prévision', 'Solde à venir']);
    assert.equal(lu.lignes.length, 1);
  });
});
