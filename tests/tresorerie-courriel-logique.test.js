// Module Trésorerie, PR 9 : la logique PURE de l'e-mail du lundi (contenu, règles de rubriques) et de la section des réglages. Aucune base, aucun réseau, aucun envoi.
// Données INVENTÉES (« Société A », 100 / 1 000 €). Préfixe T-PR9.L.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { construireProchaines } from '../functions/src/base/tresorerie-onglets.js';
import { construireCourriel, euros, OBJET_COURRIEL, TEXTE_MONTANT_ABSENT, PHRASE_SANS_SOLDE, PIECE_ABSENTE, textePieceJointe } from '../functions/src/base/tresorerie-courriel-contenu.js';
import { etatCourriel, TEXTES_COURRIEL } from '../js/modules/tresorerie/logique-courriel.js';

const AUJOURDHUI = '2026-12-15';
let n = 0;
/** Une ligne brute (forme de la vue). Par défaut : 100 € à payer le 20/12/2026. */
const ligne = (sur = {}) => {
  n += 1;
  return {
    echeance_id: `e${n}`, ligne_id: `l${n}`, societe_id: 's1', origine: 'saisie', nom: 'Société A', sens: 'fournisseur', famille: 'normal', numero: `F-${n}`, date_piece: '2026-12-01',
    montant_signe: -10000, avoir: false, date_lue: null, date_saisie: '2026-12-20', date_echeance: '2026-12-20', regle_le: null, moyen: 'virement', delegation: false, delegation_payee_le: null,
    urgent: false, a_confirmer: false, rang: 1, nb_parts: 1, ...sur,
  };
};
const LIGNES = () => [
  ligne({ nom: 'Société A', numero: 'FA-101', date_echeance: '2026-09-30', date_saisie: '2026-09-30', montant_signe: -10000 }),
  ligne({ nom: 'Société B', numero: 'FA-202', date_echeance: '2026-12-20', date_saisie: '2026-12-20', montant_signe: -100000 }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-77', montant_signe: 100000, date_echeance: '2026-12-27', date_saisie: '2026-12-27' }),
  ligne({ nom: 'Société F', numero: 'FA-303', delegation: true, date_echeance: '2026-12-28', date_saisie: '2026-12-28' }),
  ligne({ nom: 'Société G', numero: 'FA-404', date_echeance: '2026-12-02', date_saisie: '2026-12-02', regle_le: '2026-12-03' }),
  ligne({ nom: 'Société H', numero: null, date_echeance: null, date_saisie: null, montant_signe: null, moyen: null }),
  ligne({ nom: 'Société A', numero: 'FA-505', date_echeance: '2026-09-15', date_saisie: '2026-09-15', regle_le: '2026-12-05', moyen: 'cheque' }),
];
const previsionDe = (_l, { saisie } = {}) => (saisie ? { saisie, va_rester: 5000000, solde_calcule: 9000000, fin_mois: null } : { saisie: null, fin_mois: null });

const prevision = (saisie = null) => previsionDe(LIGNES(), { saisie });
const contenu = (sur = {}) => construireCourriel({ lignes: LIGNES(), prevision: prevision(), aujourdhui: AUJOURDHUI, lien: 'https://app.exemple.test/#/tresorerie/tableau', ...sur });
const rub = (c, id) => c.rubriques.find((r) => r.id === id);

describe('T-PR9.L1 les rubriques', () => {
  test('T-PR9.L1 cinq rubriques dans l\'ordre, chacune avec sa phrase quand elle est vide', () => {
    const c = construireCourriel({ lignes: [], prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.deepEqual(c.rubriques.map((r) => r.id), ['en_retard', 'lettres', 'a_payer', 'a_recevoir', 'sans_date']);
    assert.ok(c.rubriques.every((r) => r.nb === 0 && r.lignes.length === 0 && typeof r.vide === 'string' && r.vide !== ''));
    assert.match(c.texte, /Rien en retard/);
    assert.equal(c.objet, OBJET_COURRIEL);
  });
  test('T-PR9.L1 « En retard » reprend le nombre et le total de l\'écran : la facture de 100 € du 30/09 est en retard, le reste ne l\'est pas', () => {
    const c = contenu();
    assert.equal(rub(c, 'en_retard').nb, 1);
    assert.equal(rub(c, 'en_retard').total, 10000);
    assert.match(rub(c, 'en_retard').lignes[0].nom, /Société A/);
  });
  test('T-PR9.L1 chaque facture est dans UNE seule rubrique ; la délégation n\'est dans aucune rubrique à payer ; une facture réglée n\'apparaît nulle part', () => {
    const c = contenu();
    const numeros = c.rubriques.flatMap((r) => r.lignes.map((l) => l.numero)).filter(Boolean);
    assert.equal(new Set(numeros).size, numeros.length, 'aucun doublon');
    assert.ok(!numeros.includes('FA-303'), 'délégation absente des rubriques');
    assert.ok(!numeros.includes('FA-404') && !numeros.includes('FA-505'), 'réglées absentes');
    assert.equal(c.delegation.nb, 1);
    assert.match(c.texte, /Délégation de paiement/);
  });
  test('T-PR9.L1 une facture sans date entre dans « Date à compléter », son montant absent s\'écrit « – montant à confirmer » et n\'entre dans aucun total', () => {
    const c = contenu();
    const r = rub(c, 'sans_date');
    assert.equal(r.nb, 1);
    assert.equal(r.lignes[0].montant, null);
    assert.match(c.texte, new RegExp(TEXTE_MONTANT_ABSENT));
    assert.equal(r.totaux.a_payer + r.totaux.a_recevoir, 0);
  });
  test('T-PR9.L1 « À recevoir » contient le client à échéance proche, retards compris, jamais dans « À payer »', () => {
    const proches = construireProchaines([
      ligne({ nom: 'Société E', sens: 'client', numero: 'FC-1', montant_signe: 100000, date_echeance: '2026-12-17', date_saisie: '2026-12-17' }),
      ligne({ nom: 'Société E', sens: 'client', numero: 'FC-2', montant_signe: 100000, date_echeance: '2026-12-01', date_saisie: '2026-12-01' }),
      ligne({ nom: 'Société B', numero: 'FA-1', date_echeance: '2026-12-17', date_saisie: '2026-12-17' }),
    ], { aujourdhui: AUJOURDHUI });
    assert.deepEqual(proches.a_recevoir.map((x) => x.numero).sort(), ['FC-1', 'FC-2']);
    assert.deepEqual(proches.a_payer.map((x) => x.numero), ['FA-1']);
  });
});

describe('T-PR9.L2 le solde, la pièce jointe, le rendu', () => {
  test('T-PR9.L2 aucun solde tapé : la phrase le dit avec « – » et la raison ; avec un solde, les deux chiffres de la Prévision', () => {
    assert.match(contenu().texte, new RegExp(PHRASE_SANS_SOLDE.slice(0, 20)));
    assert.equal(contenu().solde.saisi, false);
    const c = contenu({ prevision: prevision({ montant: 10000000, date: AUJOURDHUI, saisi_jour: AUJOURDHUI }) });
    assert.equal(c.solde.saisi, true);
    assert.match(c.texte, /Solde prévu à la fin du mois/);
  });
  test('T-PR9.L2 la pièce jointe : nom cité si jointe, phrase de repli si absente, rien dans l\'aperçu', () => {
    assert.match(contenu({ piece: { nom: '2026-12-15 tresorerie.xlsx' } }).texte, new RegExp(textePieceJointe('2026-12-15 tresorerie.xlsx').slice(0, 30)));
    assert.ok(contenu({ piece: null }).texte.includes(PIECE_ABSENTE));
    assert.ok(!contenu().texte.includes('joint à cet e-mail') && !contenu().texte.includes(PIECE_ABSENTE));
  });
  test('T-PR9.L2 le HTML : bouton vers l\'écran, tout est échappé, aucune image distante ni script, euros seulement', () => {
    const c = contenu({ lignes: [ligne({ nom: '<script>x</script>', date_echeance: '2026-09-01', date_saisie: '2026-09-01' })] });
    assert.ok(!c.html.includes('<script>'));
    assert.match(c.html, /&lt;script&gt;/);
    assert.match(c.html, /href="https:\/\/app\.exemple\.test\/#\/tresorerie\/tableau"/);
    assert.doesNotMatch(c.html, /<img|<script|src=|http:\/\//i);
    assert.doesNotMatch(c.texte + c.html, /\$|dollar/i);
    assert.match(euros(100000), /1\s?000,00\s?€/);
  });
});

describe('T-PR9.L3 l\'état de la section des réglages', () => {
  const rep = (sur = {}) => ({ ok: true, destinataires: 2, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: true, ...sur });
  test('T-PR9.L3 prêt : « Chaque lundi vers 7 h, à 2 personnes. »', () => {
    const e = etatCourriel(rep());
    assert.equal(e.pret, true);
    assert.equal(e.phrase, 'Chaque lundi vers 7 h, à 2 personnes.');
  });
  test('T-PR9.L3 aucune adresse = rien ne part, avec une bulle qui dit pourquoi ; envoi pas branché = dit aussi', () => {
    const a = etatCourriel(rep({ destinataires: 0 }));
    assert.equal(a.pret, false); assert.equal(a.phrase, TEXTES_COURRIEL.aucuneAdresse); assert.ok(a.bulle);
    const b = etatCourriel(rep({ envoi_branche: false, copie: 1 }));
    assert.equal(b.pret, false); assert.match(b.phrase, /plus 1 personne en copie/); assert.match(b.phrase, /pas encore branché/); assert.ok(b.bulle);
  });
  test('T-PR9.L3 une réponse illisible ou incomplète : « non lue » (– ⓘ), jamais une phrase inventée', () => {
    for (const mauvais of [null, undefined, {}, { ok: false }, { ok: true, destinataires: 'x' }]) assert.deepEqual(etatCourriel(mauvais), { nonLue: true });
  });
  test('T-PR9.L3 jour et heure réglés se lisent (mardi 9 h)', () => {
    assert.equal(etatCourriel(rep({ jour: 2, heure: 9 })).phrase, 'Chaque mardi vers 9 h, à 2 personnes.');
  });
});
