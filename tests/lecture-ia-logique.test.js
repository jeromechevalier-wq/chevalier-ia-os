// PR R-C2 (16/12/2026) : la logique pure de l'écran « Taux de réussite de la lecture IA » (js/os/lecture-ia-logique.js) et le refus « réservé » des actions ecarts_* / erreurs_*
// (js/os/supabase.js). Données INVENTÉES : aucun nom réel, aucun prénom.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NIVEAUX, LEGENDE, texteTaux, repere, couperNom, trierParFournisseur, jourMois, lireJourSaisi, jourSaisi, periodePour, texteSuivi, texteNonCompte, texteStatut, lignesBandeau, frise,
  raisonPasPriseEnCompte, peutRouvrir, reference, texteParOu,
} from '../js/os/lecture-ia-logique.js';
import { refusReserve, REFUS_RESERVES } from '../js/os/supabase.js';
import { ROUTE_FACTURE } from '../js/os/lecture-ia-logique.js';
import { DECLARATIONS } from '../functions/src/base/ecarts-lecture-declarations.js';

const manquant = (raison, message = 'Une raison.') => ({ valeur: null, raison, message });

test('RC2-L1 les taux s’écrivent avec une décimale et une virgule ; jamais un nombre inventé', () => {
  assert.equal(texteTaux(99.6), '99,6 %');
  assert.equal(texteTaux(94), '94,0 %');
  assert.equal(texteTaux(100), '100,0 %');
  assert.equal(texteTaux(null), null);
  assert.equal(texteTaux(manquant('pas_assez_de_donnees')), null);
});

test('RC2-L2 chaque repère a un mot ET un symbole (la couleur n’est jamais seule)', () => {
  for (const n of Object.values(NIVEAUX)) { assert.ok(n.mot.length > 1); assert.ok(n.symbole.length >= 1); }
  assert.deepEqual([repere('vert').symbole, repere('orange').symbole, repere('rouge').symbole], ['✓', '●', '▲']);
  assert.equal(repere('insuffisant'), null);
  assert.match(LEGENDE, /✓ bon 95 % et plus · ● à surveiller 90 à 95 % · ▲ trop bas moins de 90 % · – ⓘ moins de 5 lectures/);
});

test('RC2-L3 vrais noms coupés avec « … » ; jamais de lettre à la place', () => {
  const long = 'Établissements d’exemple du négoce des matériaux du Sud-Est réunis';
  const c = couperNom(long);
  assert.ok(c.endsWith('…'));
  assert.ok(c.length <= 34);
  assert.ok(long.startsWith(c.slice(0, -1)));
  assert.equal(couperNom('Dépôt court'), 'Dépôt court');
});

test('RC2-L4 tri par fournisseur : plus d’écarts d’abord, puis le nom ; non reconnu en dernier ; l’ordre des champs est gardé ; rien n’est retiré', () => {
  const L = (id, nom, champ, n) => ({ entite: id ? { id, libelle: nom } : manquant('entite_inconnue'), champ, nb_ecarts: n });
  const lignes = [L('b', 'Bois exemple', 'numero', 0), L(null, null, 'numero', 9), L('a', 'Alpha exemple', 'fournisseur', 1), L('a', 'Alpha exemple', 'siren', 0),
    L('c', 'Carrelage exemple', 'fournisseur', 2), L('b', 'Bois exemple', 'siren', 1)];
  const r = trierParFournisseur(lignes);
  assert.equal(r.length, lignes.length);
  assert.deepEqual(r.map((l) => `${l.entite.id ?? '?'}:${l.champ}`), ['c:fournisseur', 'a:fournisseur', 'a:siren', 'b:numero', 'b:siren', '?:numero']);
});

test('RC2-L5 dates jj/mm (jour de Paris) et saisie jj/mm/aaaa', () => {
  assert.equal(jourMois('2026-12-05'), '05/12');
  assert.equal(jourMois('2026-12-04T23:30:00Z'), '05/12'); // minuit passé à Paris
  assert.equal(jourMois('n’importe quoi'), null);
  assert.equal(lireJourSaisi('5/12/2026'), '2026-12-05');
  assert.equal(lireJourSaisi(''), null);
  assert.equal(lireJourSaisi('31/02/2026'), undefined);
  assert.equal(jourSaisi('2026-12-05'), '05/12/2026');
});

test('RC2-L6 période : 3 mois = celle du serveur (rien envoyé) ; sinon mois civils de Paris', () => {
  const maintenant = Date.parse('2026-12-16T10:00:00Z');
  assert.deepEqual(periodePour(3, maintenant), {});
  assert.deepEqual(periodePour(1, maintenant), { du: '2026-11-30T23:00:00.000Z', au: '2026-12-31T23:00:00.000Z' });
  assert.equal(periodePour(12, maintenant).du, '2025-12-31T23:00:00.000Z');
});

test('RC2-L7 textes de statut : « Revenue (1 fois) », « Ignorée » (jamais « Classée sans suite »), suivi d’un écart', () => {
  assert.equal(texteStatut({ statut: { code: 'reapparue', mot: 'Revenue', symbole: '▲' }, nb_recidives: 1 }), '▲ Revenue (1 fois)');
  const ignoree = texteStatut({ statut: { code: 'classee_sans_suite', mot: 'Ignorée', symbole: '–' } });
  assert.equal(ignoree, '– Ignorée');
  assert.doesNotMatch(ignoree, /Classée/);
  assert.equal(texteSuivi({ geste: 'ignore', le: '2026-12-14T09:00:00Z' }), '– Ignoré le 14/12');
  assert.equal(texteSuivi({ geste: 'resolu', le: '2026-12-14T09:00:00Z' }), '✓ Résolu le 14/12');
  assert.equal(texteSuivi({ geste: 'pris_en_compte', le: null }), '◆ Pris en compte');
  assert.equal(texteSuivi({ geste: 'remis_a_regarder' }), null);
  assert.equal(texteNonCompte('non_en_vigueur'), 'ne compte pas : correction annulée ensuite');
  assert.equal(texteNonCompte(null), null);
  assert.equal(reference('12345678-aaaa-4bbb-8ccc-000000000000'), 'réf. 12345678');
  assert.equal(texteParOu('ecran'), 'à l’écran');
  assert.equal(texteParOu('assistant:claude'), 'par l’assistant');
});

test('RC2-L8 bandeau : 3 lignes au plus puis « et N autres », libellé et dates du registre', () => {
  const erreurs = [1, 2, 3, 4].map((n) => ({ numero: n, libelle: `Erreur ${n}`, mis_en_ligne_le: '2026-12-05', nb_cas_apres_correctif: n }));
  const b = lignesBandeau({ numeros: [1, 2, 3, 4] }, erreurs);
  assert.equal(b.lignes.length, 3);
  assert.equal(b.autres, 1);
  assert.equal(b.lignes[1].texte, '▲ E2 « Erreur 2 » est revenue après sa correction du 05/12 : 2 cas lus après le 05/12.');
  assert.deepEqual(lignesBandeau(undefined, []), { lignes: [], autres: 0 });
});

test('RC2-L9 frise : détectée, corrigée, revenue, prise en compte ; correctif sans date = « – ⓘ » + « Noter la date »', () => {
  const fiche = {
    erreur: { detectee_le: '2026-12-02', nb_cas: 3, mis_en_ligne_le: '2026-12-05', statut: { code: 'reapparue' } },
    cycles: [{ cycle: 1, mis_en_ligne_le: '2026-12-05', nb_cas_reapparus: 2 }, { cycle: 2, mis_en_ligne_le: manquant('cycle_sans_correctif'), nb_cas_reapparus: manquant('cycle_sans_correctif') }],
    gestes: [
      { geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', correctif_ref: 'PR 1200', description: 'le destinataire est ignoré', mis_en_ligne_le: '2026-12-05' },
      { geste: 'reapparue', quand: '2026-12-11T08:00:00Z' },
      { geste: 'pris_en_compte', quand: '2026-12-12T08:00:00Z', description: 'on attend' },
    ],
  };
  assert.deepEqual(frise(fiche).map((x) => `${x.symbole} ${x.texte}`), [
    '● Détectée le 02/12 · 3 cas',
    '✓ Corrigée, en ligne le 05/12 · PR 1200 · « le destinataire est ignoré »',
    '▲ Revenue le 11/12 · 2 cas lus après le 05/12',
    '◆ Prise en compte le 12/12 · « on attend »',
  ]);
  const sansDate = frise({ erreur: { detectee_le: '2026-12-02', nb_cas: 1, mis_en_ligne_le: manquant('mise_en_ligne_inconnue', 'Date non notée.') },
    gestes: [{ geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', mis_en_ligne_le: null, description: 'x' }, { geste: 'classee_sans_suite', quand: '2026-12-06T08:00:00Z' }] });
  assert.equal(sansDate[1].manque, 'Date non notée.');
  assert.equal(sansDate[1].noterDate, true);
  assert.equal(sansDate[2].texte, 'Ignorée le 06/12');
  // « Noter la date » seulement si le serveur dit « mise_en_ligne_inconnue » ; le texte est toujours le sien ; un correctif plus ancien sans date : ni « – ⓘ » ni bouton.
  const autreRaison = frise({ erreur: { detectee_le: '2026-12-02', nb_cas: 1, mis_en_ligne_le: manquant('correctif_non_note', 'Aucun correctif noté.') },
    gestes: [{ geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', mis_en_ligne_le: null }] });
  assert.equal(autreRaison[1].manque, 'Aucun correctif noté.');
  assert.equal(autreRaison[1].noterDate, false);
  const deux = frise({ erreur: { detectee_le: '2026-12-02', nb_cas: 1, mis_en_ligne_le: manquant('mise_en_ligne_inconnue', 'Date non notée.') },
    gestes: [{ geste: 'correctif_note', quand: '2026-12-04T08:00:00Z', mis_en_ligne_le: null }, { geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', mis_en_ligne_le: null }] });
  assert.equal(deux[1].texte, 'Correctif noté le 04/12');
  assert.equal(deux[1].manque, undefined);
  assert.equal(deux[1].noterDate, undefined);
  assert.equal(deux[2].noterDate, true);
  const corrige = frise({ erreur: { detectee_le: '2026-12-02', nb_cas: 1, mis_en_ligne_le: '2026-12-05' }, gestes: [{ geste: 'correctif_note', quand: '2026-12-05T08:00:00Z', mis_en_ligne_le: null }] });
  assert.equal(corrige[1].manque, undefined);
});

test('RC2-L13 la route « Voir » écrite dans l’écran est celle que déclare le serveur pour une facture', () => {
  assert.equal(ROUTE_FACTURE, DECLARATIONS.facture_achat.ouvrir.route);
});

test('RC2-L10 « Pris en compte » grisé avec sa raison ; « Rouvrir » seulement si ignorée ou corrigée', () => {
  assert.equal(raisonPasPriseEnCompte({ statut: { code: 'reapparue' } }), null);
  assert.match(raisonPasPriseEnCompte({ statut: { code: 'corrigee' } }), /corrigée/);
  assert.match(raisonPasPriseEnCompte({ statut: { code: 'classee_sans_suite' } }), /ignorée/);
  assert.match(raisonPasPriseEnCompte({ statut: { code: 'reapparue' }, prise_en_compte_le: '2026-12-12T08:00:00Z' }), /Déjà/);
  assert.equal(peutRouvrir({ statut: { code: 'classee_sans_suite' } }), true);
  assert.equal(Boolean(peutRouvrir({ statut: { code: 'ouverte' }, correctif: manquant('correctif_non_note') })), false);
});

test('RC2-12 un 403 des actions ecarts_* / erreurs_* dit « réservé » ; ailleurs, le même code garde son sens d’avant', () => {
  assert.ok(REFUS_RESERVES.includes('alias_reserve'));
  assert.equal(refusReserve('ecarts_acquitter', 'voie_refusee'), true);
  assert.equal(refusReserve('erreurs_prendre_en_compte', 'profil_insuffisant'), true);
  assert.equal(refusReserve('achats_valider', 'voie_refusee'), false);
  assert.equal(refusReserve('ecarts_lire', 'acces_refuse'), false);
  assert.equal(refusReserve('alias_client_ajouter', 'alias_reserve'), true);
});

test('RC2-L11 l’écran : aucune couleur de texte en dur, aucun mot interdit, aucune lettre A/B/C pour les fournisseurs', () => {
  const ecran = readFileSync(new URL('../js/os/lecture-ia-ecran.js', import.meta.url), 'utf8');
  const logique = readFileSync(new URL('../js/os/lecture-ia-logique.js', import.meta.url), 'utf8');
  for (const t of [ecran, logique]) {
    assert.doesNotMatch(t, /#[0-9a-f]{3,6}\b/i);
    assert.doesNotMatch(t, /taux d'erreur|taux d’erreur|Où l'IA se trompe|Où l’IA se trompe|Kanban|CRM/);
  }
  const css = readFileSync(new URL('../css/os.css', import.meta.url), 'utf8');
  const bloc = css.slice(css.indexOf('/* Réglages > Lecture IA'));
  assert.doesNotMatch(bloc, /color:\s*#/);
});
