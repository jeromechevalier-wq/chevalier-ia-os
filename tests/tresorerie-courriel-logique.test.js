// Module Trésorerie, PR 9 : la logique PURE de l'e-mail du lundi (contenu, règles de rubriques) et de la section des réglages. Aucune base, aucun réseau, aucun envoi.
// Données INVENTÉES (« Société A », 100 / 1 000 €). Préfixe T-PR9.L.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { construireProchaines } from '../functions/src/base/tresorerie-onglets.js';
import { construireCourriel, euros, OBJET_COURRIEL, TEXTE_MONTANT_ABSENT, PHRASE_SANS_SOLDE, PIECE_ABSENTE, textePieceJointe, RAISON_SOLDE_ABSENT } from '../functions/src/base/tresorerie-courriel-contenu.js';
import { construireTableau } from '../functions/src/base/tresorerie-onglets.js';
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
const L = (sur) => ligne({ date_saisie: sur.date_echeance, ...sur });
const dans = (jours) => { const d = new Date(`${AUJOURDHUI}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + jours); return d.toISOString().slice(0, 10); };
const ou = (lignes, numero) => construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' }).rubriques.filter((r) => r.lignes.some((l) => l.numero === numero)).map((r) => r.id);

describe('T-PR9.L1 « En retard » = la vue de l\'écran', () => {
  test('T-PR9.L1 mêmes lignes, même nombre, même total que le bandeau de l\'écran', () => {
    const e = construireTableau(LIGNES(), { aujourdhui: AUJOURDHUI, vue: 'en_retard' });
    const c = contenu();
    assert.equal(rub(c, 'en_retard').nb, e.bandeau.nb);
    assert.equal(rub(c, 'en_retard').total, e.bandeau.total);
    assert.equal(rub(c, 'en_retard').nb, 1);
    assert.equal(rub(c, 'en_retard').total, 10000);
  });
  test('T-PR9.L1 une facture coupée en parts ne compte qu\'une fois', () => {
    const lignes = [
      ligne({ numero: 'P-1', ligne_id: 'lp', echeance_id: 'ep1', date_echeance: '2026-11-01', date_saisie: '2026-11-01', montant_signe: -5000, rang: 1, nb_parts: 2 }),
      ligne({ numero: 'P-1', ligne_id: 'lp', echeance_id: 'ep2', date_echeance: '2026-11-15', date_saisie: '2026-11-15', montant_signe: -5000, rang: 2, nb_parts: 2 }),
    ];
    const c = construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    const e = construireTableau(lignes, { aujourdhui: AUJOURDHUI, vue: 'en_retard' });
    assert.equal(rub(c, 'en_retard').nb, 1);
    assert.equal(rub(c, 'en_retard').nb, e.bandeau.nb);
    assert.equal(rub(c, 'en_retard').total, e.bandeau.total);
  });
});

describe('T-PR9.L2 chaque ligne dans UNE seule rubrique', () => {
  test('T-PR9.L2 aucun doublon ; délégation et réglées absentes des rubriques ; l\'ordre des rubriques est fixe', () => {
    const c = contenu();
    assert.deepEqual(c.rubriques.map((r) => r.id), ['a_encaisser_en_retard', 'en_retard', 'a_payer', 'a_recevoir', 'lettres', 'sans_date']);
    const numeros = c.rubriques.flatMap((r) => r.lignes.map((l) => l.numero)).filter(Boolean);
    assert.equal(new Set(numeros).size, numeros.length);
    assert.ok(!numeros.includes('FA-303') && !numeros.includes('FA-404') && !numeros.includes('FA-505'));
    assert.equal(c.delegation.nb, 1);
  });
  test('T-PR9.L2 une lettre de change à 5 jours est dans « À payer » (comme dans la barre), jamais dans une rubrique à part', () => {
    assert.deepEqual(ou([L({ numero: 'LC-1', moyen: 'traite', date_echeance: dans(5) })], 'LC-1'), ['a_payer']);
    assert.deepEqual(ou([L({ numero: 'V-1', moyen: 'virement', date_echeance: dans(5) })], 'V-1'), ['a_payer']);
  });
  test('T-PR9.L2 une délégation sans date est dans « Sans date » comme dans la barre (nombre compris), et dans la phrase Délégation', () => {
    const lignes = [ligne({ numero: 'D-1', delegation: true, date_echeance: null, date_saisie: null }), ligne({ numero: 'S-1', date_echeance: null, date_saisie: null, montant_signe: -2000 })];
    const c = construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.deepEqual(rub(c, 'sans_date').lignes.map((l) => l.numero).sort(), ['D-1', 'S-1']);
    assert.equal(rub(c, 'sans_date').nb, 2);
    assert.equal(rub(c, 'sans_date').total, 2000, 'le montant ne compte que la part à payer (hors délégation)');
    assert.equal(c.delegation.nb, 1);
  });
  test('T-PR9.L2 le total Délégation de l\'e-mail est NET : un avoir en délégation se retire (même règle que l\'écran, 16/12/2026)', () => {
    const lignes = [ligne({ numero: 'D-1', delegation: true, montant_signe: -100000 }), ligne({ numero: 'D-2', delegation: true, avoir: true, montant_signe: 30000 })];
    const c = construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.equal(c.delegation.total, 70000, '1 000 € − 300 € d\'avoir = 700 €');
  });
  test('T-PR9.L2 la phrase Délégation (texte ET HTML) donne le total NET avec un avoir ; une ligne client marquée délégation n\'y compte pas', () => {
    const lignes = [ligne({ numero: 'D-1', delegation: true, montant_signe: -100000 }), ligne({ numero: 'D-2', delegation: true, avoir: true, montant_signe: 30000 }),
      ligne({ numero: 'D-3', nom: 'Client B', sens: 'client', delegation: true, montant_signe: 50000 })];
    const c = construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.equal(c.delegation.total, 70000);
    const net = /700,00\s€/;
    const phrase = c.texte.split('\n').find((x) => x.startsWith('Délégation de paiement'));
    assert.ok(phrase, 'la phrase est dans le texte');
    assert.match(phrase, net, phrase);
    assert.doesNotMatch(phrase, /1\s?300,00|1\s?800,00|1\s?000,00/, 'ni la somme brute, ni la ligne client');
    const html = /Délégation de paiement[^<]*/.exec(c.html)?.[0] ?? '';
    assert.match(html, net, html);
  });
});

describe('T-PR9.L3 les bornes (aujourd\'hui, +7, +8, +21, +22 jours, sans date)', () => {
  test('T-PR9.L3 à payer : aujourd\'hui et +7 dedans, +8 dehors (lettres de change comprises : même seuil que la barre) ; sans date à part', () => {
    const lignes = [
      L({ numero: 'J0', date_echeance: dans(0) }), L({ numero: 'J7', date_echeance: dans(7) }), L({ numero: 'J8', date_echeance: dans(8) }),
      L({ numero: 'T7', moyen: 'traite', date_echeance: dans(7) }), L({ numero: 'T8', moyen: 'traite', date_echeance: dans(8) }), L({ numero: 'T21', moyen: 'traite', date_echeance: dans(21) }), L({ numero: 'T30', moyen: 'traite', date_echeance: dans(30) }), L({ numero: 'T31', moyen: 'traite', date_echeance: dans(31) }),
      ligne({ numero: 'SD', date_echeance: null, date_saisie: null }),
    ];
    for (const [n, attendu] of [['J0', ['a_payer']], ['J7', ['a_payer']], ['J8', []], ['T7', ['a_payer']], ['T8', ['lettres']], ['T21', ['lettres']], ['T30', ['lettres']], ['T31', []], ['SD', ['sans_date']]]) assert.deepEqual(ou(lignes, n), attendu, n);
  });
  test('T-PR9.L3 à encaisser : +7 dedans, +8 dehors ; un retard est dans « À encaisser en retard » (comme la barre), jamais dans « À encaisser d\'ici 7 jours »', () => {
    const lignes = [L({ numero: 'R1', sens: 'client', montant_signe: 1000, date_echeance: dans(7) }), L({ numero: 'R2', sens: 'client', montant_signe: 1000, date_echeance: dans(8) }), L({ numero: 'R3', sens: 'client', montant_signe: 1000, date_echeance: dans(-30) })];
    assert.deepEqual(ou(lignes, 'R1'), ['a_recevoir']); assert.deepEqual(ou(lignes, 'R2'), []); assert.deepEqual(ou(lignes, 'R3'), ['a_encaisser_en_retard']);
  });
});

const c0 = (lignes) => construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' }).texte;
describe('T-PR9.L4 « Sans date » = la vue sans_date de l\'écran (délégations comprises)', () => {
  test('T-PR9.L4 les lignes de la vue, le nombre et un seul montant « dont à payer »', () => {
    const lignes = [ligne({ numero: 'A', date_echeance: null, date_saisie: null, montant_signe: -3000 }), ligne({ numero: 'B', sens: 'client', date_echeance: null, date_saisie: null, montant_signe: 4000 })];
    const e = construireTableau(lignes, { aujourdhui: AUJOURDHUI, vue: 'sans_date' });
    const r = rub(construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' }), 'sans_date');
    assert.equal(r.nb, e.boutons.sans_date.nb);
    assert.equal(r.total, e.vues.sans_date.total);
    assert.match(c0(lignes), /Sans date : 2 factures, dont à payer 30,00/);
  });
});

describe('T-PR9.L5 le solde', () => {
  test('T-PR9.L5 aucun solde tapé : « – » + la phrase ; avec un solde, les deux chiffres de la Prévision en euros', () => {
    assert.match(contenu().texte, new RegExp(PHRASE_SANS_SOLDE.slice(0, 20)));
    assert.equal(contenu().solde.saisi, false);
    const c = contenu({ prevision: prevision({ montant: 10000000, date: AUJOURDHUI, saisi_jour: AUJOURDHUI }) });
    assert.equal(c.solde.saisi, true);
    assert.match(c.texte, /Solde prévu à la fin du mois : 50\s?000,00\s?€/);
    assert.match(c.texte, /Solde calculé aujourd'hui : 90\s?000,00\s?€/);
  });
  test('T-PR9.L5 un solde tapé mais un chiffre non calculable : « – » avec sa raison, jamais une case vide', () => {
    const c = contenu({ prevision: { saisie: { montant: 0 }, va_rester: null, solde_calcule: null, fin_mois: null } });
    assert.match(c.texte, new RegExp(`Solde prévu à la fin du mois : – \\(${RAISON_SOLDE_ABSENT.slice(0, 15)}`));
  });
});

describe('T-PR9.L6 rubrique vide', () => {
  test('T-PR9.L6 chaque rubrique vide dit « Rien… » ; l\'e-mail existe sans aucune ligne', () => {
    const c = construireCourriel({ lignes: [], prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.ok(c.rubriques.every((r) => r.nb === 0 && r.lignes.length === 0 && r.vide));
    assert.match(c.texte, /Rien à payer en retard/); assert.match(c.texte, /Rien à payer sous 7 jours/);
    assert.equal(c.objet, OBJET_COURRIEL);
  });
});

describe('T-PR9.L7 montant absent', () => {
  test('T-PR9.L7 « – montant à confirmer », hors de tout total', () => {
    const c = contenu();
    const r = rub(c, 'sans_date');
    assert.equal(r.lignes[0].montant, null);
    assert.match(c.texte, new RegExp(TEXTE_MONTANT_ABSENT));
    assert.equal(r.total, 0);
  });
});

describe('T-PR9.L8 euros, échappement, texte et HTML', () => {
  test('T-PR9.L8 aucune image ni script, tout est échappé, euros seulement, bouton vers l\'écran', () => {
    const c = contenu({ lignes: [ligne({ nom: '<script>x</script>', date_echeance: '2026-09-01', date_saisie: '2026-09-01' })] });
    assert.ok(!c.html.includes('<script>'));
    assert.match(c.html, /&lt;script&gt;/);
    assert.match(c.html, /href="https:\/\/app\.exemple\.test\/#\/tresorerie\/tableau"/);
    assert.doesNotMatch(c.html, /<img|<script|src=|http:\/\//i);
    assert.doesNotMatch(c.texte + c.html, /\$|dollar/i);
    assert.match(euros(100000), /1\s?000,00\s?€/);
  });
  test('T-PR9.L8 le texte et le HTML disent la même chose : chaque titre, ligne et montant du texte est dans le HTML', () => {
    const c = contenu({ piece: { nom: 'x.xlsx' } });
    const brut = c.html.replace(/<[^>]*>/g, '\n').replace(/&#9679;/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<');
    const normaliser = (t) => t.replace(/\s+/g, ' ');
    const html = normaliser(brut);
    for (const morceau of c.texte.split('\n').map((l) => l.replace(/^\s*- /, '').trim()).filter((l) => l && !l.startsWith('Ouvrir la trésorerie :'))) {
      for (const bout of morceau.split(/ : (?=\d|–)/)) assert.ok(html.includes(normaliser(bout.trim())), `absent du HTML : ${bout}`);
    }
  });
});

describe('T-PR9.L9 les mots de l\'écran', () => {
  const rep = (sur = {}) => ({ ok: true, destinataires: 2, copie: 0, refusees: 0, jour: 1, heure: 7, envoi_branche: true, ...sur });
  test('T-PR9.L9 prêt : « Chaque lundi vers 7 h, à 2 personnes. »', () => {
    const e = etatCourriel(rep());
    assert.equal(e.pret, true);
    assert.equal(e.phrase, 'Chaque lundi vers 7 h, à 2 personnes.');
  });
  test('T-PR9.L9 aucune adresse = rien ne part (bulle) ; envoi pas branché = dit aussi', () => {
    const a = etatCourriel(rep({ destinataires: 0 }));
    assert.equal(a.pret, false); assert.equal(a.phrase, TEXTES_COURRIEL.aucuneAdresse); assert.ok(a.bulle);
    const b = etatCourriel(rep({ envoi_branche: false, copie: 1 }));
    assert.equal(b.pret, false); assert.match(b.phrase, /plus 1 personne en copie/); assert.match(b.phrase, /pas encore branché/); assert.ok(b.bulle);
  });
  test('T-PR9.L9 réponse illisible : « non lue » (– ⓘ) ; jour et heure réglés se lisent ; la pièce jointe est dite', () => {
    for (const mauvais of [null, undefined, {}, { ok: false }, { ok: true, destinataires: 'x' }]) assert.deepEqual(etatCourriel(mauvais), { nonLue: true });
    assert.equal(etatCourriel(rep({ jour: 2, heure: 9 })).phrase, 'Chaque mardi vers 9 h, à 2 personnes.');
    assert.match(contenu({ piece: { nom: '2026-12-15 tresorerie.xlsx' } }).texte, new RegExp(textePieceJointe('2026-12-15 tresorerie.xlsx').slice(0, 30)));
    assert.ok(contenu({ piece: null }).texte.includes(PIECE_ABSENTE));
    assert.ok(!contenu().texte.includes(PIECE_ABSENTE));
    assert.doesNotMatch(Object.values(TEXTES_COURRIEL).join(' '), /Jérôme|Gilles|Jana/);
  });
});

describe('T-PR9.L5 barre et e-mail du lundi : les MÊMES nombres sur les mêmes données (18/12/2026)', () => {
  const jeu = () => [
    L({ numero: 'P0', date_echeance: dans(0) }), L({ numero: 'P7', date_echeance: dans(7) }), L({ numero: 'P8', date_echeance: dans(8) }), L({ numero: 'PR', date_echeance: dans(-3) }),
    L({ numero: 'LC7', moyen: 'traite', montant_signe: -20000, date_echeance: dans(7) }), L({ numero: 'LC8', moyen: 'traite', date_echeance: dans(8) }), L({ numero: 'LC20', moyen: 'traite', date_echeance: dans(20) }),
    L({ numero: 'E0', sens: 'client', montant_signe: 30000, date_echeance: dans(0) }), L({ numero: 'E7', sens: 'client', montant_signe: 40000, date_echeance: dans(7) }), L({ numero: 'E8', sens: 'client', montant_signe: 1000, date_echeance: dans(8) }),
    L({ numero: 'ER', sens: 'client', montant_signe: 50000, date_echeance: dans(-30) }), L({ numero: 'AV', avoir: true, montant_signe: 7000, date_echeance: dans(-2) }),
    L({ numero: 'PM', montant_signe: null, date_echeance: dans(3) }),
    L({ numero: 'D', delegation: true, date_echeance: dans(2) }),
    L({ numero: 'SD', date_echeance: null, date_saisie: null }),
    L({ numero: 'SDP', ligne_id: 'lsdp', echeance_id: 'esdp1', rang: 1, nb_parts: 2, montant_signe: -4000, date_echeance: null, date_saisie: null }), L({ numero: 'SDP', ligne_id: 'lsdp', echeance_id: 'esdp2', rang: 2, nb_parts: 2, montant_signe: -6000, date_echeance: null, date_saisie: null }),
    L({ numero: 'DSD', delegation: true, date_echeance: null, date_saisie: null }),
    L({ numero: 'LP5', moyen: 'traite', montant_signe: -9000, date_echeance: dans(5) }), L({ numero: 'LR5', moyen: 'traite', sens: 'client', montant_signe: 8000, date_echeance: dans(5) }),
    L({ numero: 'LP15', moyen: 'traite', montant_signe: -15000, date_echeance: dans(15) }), L({ numero: 'LR15', moyen: 'traite', sens: 'client', montant_signe: 16000, date_echeance: dans(15) }),
    L({ numero: 'LP29', ligne_id: 'llp29', echeance_id: 'elp29a', rang: 1, nb_parts: 2, moyen: 'traite', montant_signe: -3000, date_echeance: dans(29) }), L({ numero: 'LP29', ligne_id: 'llp29', echeance_id: 'elp29b', rang: 2, nb_parts: 2, moyen: 'traite', montant_signe: -4000, date_echeance: dans(29) }),
    L({ numero: 'LR31', moyen: 'traite', sens: 'client', montant_signe: 5000, date_echeance: dans(31) }), L({ numero: 'LP-3', moyen: 'traite', montant_signe: -2000, date_echeance: dans(-3) }),
    L({ numero: 'RG', date_echeance: dans(1), regle_le: dans(0) }),
  ];
  test('T-PR9.L5 les 4 rubriques ont, vue par vue, le même nombre et le même total que la barre', () => {
    const lignes = jeu();
    const c = construireCourriel({ lignes, prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    const { vues } = construireTableau(lignes, { aujourdhui: AUJOURDHUI, vue: 'mois' });
    for (const [rubrique, vue] of [['en_retard', 'en_retard'], ['sans_date', 'sans_date'], ['lettres', 'lettres_30j'], ['a_encaisser_en_retard', 'a_encaisser_en_retard'], ['a_payer', 'a_payer_7j'], ['a_recevoir', 'a_encaisser_7j']]) {
      assert.deepEqual({ nb: rub(c, rubrique).nb, total: rub(c, rubrique).total }, { nb: vues[vue].nb, total: vues[vue].total }, `${rubrique} = ${vue}`);
      const deLaVue = construireTableau(lignes, { aujourdhui: AUJOURDHUI, vue }).lignes.map((x) => x.numero).sort();
      assert.deepEqual(rub(c, rubrique).lignes.map((x) => x.numero).sort(), deLaVue, `${rubrique} : mêmes lignes que la vue ${vue}`);
    }
    assert.ok(vues.a_payer_7j.nb >= 4 && vues.a_encaisser_7j.nb === 3 && vues.a_encaisser_en_retard.nb === 2, JSON.stringify([vues.a_payer_7j.nb, vues.a_encaisser_7j.nb, vues.a_encaisser_en_retard.nb]));
    // Lettres de change : 8 à 30 jours, deux sens ; à 5 jours dans « sous 7 jours » (avec le mot), à 31 jours dehors, en retard dans « en retard », une facture en 2 parts = 1.
    assert.deepEqual(rub(c, 'lettres').lignes.map((x) => x.numero).sort(), ['LC8', 'LC20', 'LP15', 'LP29', 'LP29', 'LR15'].sort(), 'lettres 8 à 30 jours');
    assert.equal(vues.lettres_30j.nb, 5, 'LP29 en 2 parts = 1 facture');
    assert.deepEqual(rub(c, 'lettres').lignes.filter((x) => ['LR15'].includes(x.numero)).map((x) => x.cote), ['recevoir']);
    assert.match(c.texte, /LR15, prévue le \d\d\/\d\d \(à encaisser\)/);
    assert.match(c.texte, /LP5, prévue le \d\d\/\d\d \(lettre de change\)/);
    assert.match(c.texte, /LR5, prévue le \d\d\/\d\d \(à encaisser\) \(lettre de change\)/, 'le mot « lettre de change » aussi côté encaisser');
    assert.match(c.texte, /LP-3, prévue le \d\d\/\d\d \(lettre de change\)/, 'et en retard');
    assert.doesNotMatch(c.texte, /LP15[^\n]*lettre de change/, 'inutile dans la rubrique des lettres elle-même');
    // Les deux sens ne s'additionnent pas : à payer et à encaisser séparés ; `total` = la part à payer, comme « dont à payer » de la barre.
    assert.deepEqual(rub(c, 'lettres').totaux, { a_payer: 42000, a_recevoir: 16000 });
    assert.equal(rub(c, 'lettres').total, vues.lettres_30j.total);
    assert.match(c.texte, /Lettres de change à 30 jours : 5 factures, à payer 420,00\s€, à encaisser 160,00\s€/);
  });
  test('T-PR9.L5 l\'e-mail lit les appartenances de la barre : mêmes nombres de lignes, vue par vue', () => {
    const lignes = jeu();
    const p = construireProchaines(lignes, { aujourdhui: AUJOURDHUI });
    const tableau = construireTableau(lignes, { aujourdhui: AUJOURDHUI, vue: 'mois' });
    assert.equal(p.a_payer.length, tableau.vues.a_payer_7j.nb_lignes);
    assert.equal(p.a_recevoir.length, tableau.vues.a_encaisser_7j.nb_lignes);
    assert.equal(p.a_encaisser_en_retard.length, tableau.vues.a_encaisser_en_retard.nb_lignes);
  });
});

describe('T-PR9.L9 lettre de change et mots de la barre', () => {
  test('T-PR9.L9 une lettre de change dans « À payer sous 7 jours » le dit sur sa ligne ; les titres sont ceux de la barre', () => {
    const c = construireCourriel({ lignes: [L({ numero: 'LC-9', moyen: 'traite', date_echeance: dans(5) }), L({ numero: 'V-9', date_echeance: dans(5) })], prevision: prevision(), aujourdhui: AUJOURDHUI, lien: '' });
    assert.match(c.texte, /LC-9, prévue le \d\d\/\d\d \(lettre de change\)/);
    assert.doesNotMatch(c.texte, /V-9[^\n]*lettre de change/);
    assert.deepEqual(c.rubriques.map((r) => r.titre), ['À encaisser en retard', 'À payer en retard', 'À payer sous 7 jours', 'À encaisser sous 7 jours', 'Lettres de change à 30 jours', 'Sans date']);
  });
});
