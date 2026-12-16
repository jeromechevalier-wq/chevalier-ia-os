// Spec 10, PR 10c (16/12/2026) : la logique du geste « Rejeter » une facture (rejet-logique.js), le contrôle « Doublon » qui rend la facture trouvée (C6),
// la facture ouverte après un rejet (C7), le corps envoyé à la porte, et un contrôle statique des mots (C13). Données inventées (dépôt public).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MOTIFS_REJET, TEXTES_REJET, raisonRejetGrise, avertissementsRejet, corpsRejet, motifEnTexte, messageErreurRejet, factureApresRejet, nomFactureRejetee,
  texteVignetteRejet, texteOuvrir } from '../js/modules/achatsfactures/rejet-logique.js';
import { controleDoublon } from '../js/modules/achatsfactures/controles.js';
import { navigationAutour } from '../js/modules/achatsfactures/navigateur.js';
import { ACTIONS_PAR_LA_PORTE, ACTIONS_PORTE_SEULEMENT } from '../js/os/actions-metier.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');

describe('Rejeter une facture (spec 10, PR 10c)', () => {
  test('C2 les 4 motifs dans l’ordre du dessin, avec leurs aides ; phrase obligatoire pour Fraude et Erreur seulement', () => {
    assert.deepEqual(MOTIFS_REJET.map((m) => m.libelle), ['Fraude', 'Erreur', 'Ce n’est pas une facture', 'Doublon']);
    assert.deepEqual(MOTIFS_REJET.map((m) => m.code), ['fraude', 'erreur', 'pas_une_facture', 'doublon']);
    assert.deepEqual(MOTIFS_REJET.map((m) => m.aide), [null, null, '(relevé, attestation, situation de travaux…)', '(la même facture reçue deux fois)']);
    assert.deepEqual(MOTIFS_REJET.map((m) => m.phraseObligatoire), [true, true, false, false]);
    assert.equal(TEXTES_REJET.titre, 'Rejeter la facture');
    assert.equal(TEXTES_REJET.explicationAide, '(obligatoire pour Fraude et Erreur, au moins 3 caractères)');
  });

  test('C3 bouton grisé tant que le motif (ou la phrase pour Fraude et Erreur) manque, avec la raison', () => {
    assert.equal(raisonRejetGrise(null, ''), 'Choisis pourquoi tu rejettes la facture.');
    assert.equal(raisonRejetGrise(null, 'une phrase'), 'Choisis pourquoi tu rejettes la facture.');
    for (const code of ['fraude', 'erreur']) {
      assert.equal(raisonRejetGrise(code, ''), 'Explique en quelques mots (au moins 3 caractères).');
      assert.equal(raisonRejetGrise(code, '  ab  '), 'Explique en quelques mots (au moins 3 caractères).');
      assert.equal(raisonRejetGrise(code, 'abc'), null);
    }
    for (const code of ['pas_une_facture', 'doublon']) {
      assert.equal(raisonRejetGrise(code, ''), null, 'phrase facultative');
      assert.equal(raisonRejetGrise(code, 'ab'), 'Explique en quelques mots (au moins 3 caractères).', 'une phrase écrite fait au moins 3 caractères (la base la refuserait)');
      assert.equal(raisonRejetGrise(code, 'relevé'), null);
    }
    assert.equal(raisonRejetGrise('fraude', 'x'.repeat(501)), 'Explique en quelques mots (au moins 3 caractères).');
    assert.equal(raisonRejetGrise('inconnu', 'abc'), 'Choisis pourquoi tu rejettes la facture.');
  });

  test('C4 avertissements orange, jamais bloquants : chiffré (agence choisie et chantier relié), chiffres des achats (agence choisie sans chantier), original d’un doublon, « Doublon » suggéré', () => {
    const traitee = { id: 'f1', statut: 'acceptee', chantier_id: 'c1', chantiers: { nom: 'Chantier 1' }, montant_ht: 100 };
    const [chiffre] = avertissementsRejet({ f: traitee });
    assert.match(chiffre, /^Cette facture comptait pour 100,00\s€ dans le chantier « Chantier 1 » ; elle n’y comptera plus\.$/);
    assert.deepEqual(avertissementsRejet({ f: { ...traitee, chantier_id: null, chantiers: null } }), ['Cette facture comptait dans les chiffres des achats ; elle n’y comptera plus.']);
    assert.deepEqual(avertissementsRejet({ f: { ...traitee, montant_ht: null } }), ['Cette facture comptait dans le chantier « Chantier 1 » ; elle n’y comptera plus.']);
    assert.deepEqual(avertissementsRejet({ f: { id: 'f2', statut: 'a_valider', chantier_id: 'c1', chantiers: { nom: 'Chantier 1' }, montant_ht: 100 } }), [], 'agence pas choisie : elle ne comptait nulle part');
    assert.deepEqual(avertissementsRejet({ f: { id: 'f2', statut: 'a_valider' }, numeroOriginalDe: '2026-118' }), ['Cette facture est l’original d’un doublon déjà rejeté (facture 2026-118).']);
    const doublon = (code) => avertissementsRejet({ f: { id: 'f2', statut: 'a_valider' }, doublonVu: true, code });
    assert.deepEqual(doublon('fraude'), ['Une facture identique existe déjà : tu veux peut-être choisir « Doublon ».']);
    assert.deepEqual(doublon('doublon'), [], 'motif « Doublon » coché : rien à suggérer');
    assert.deepEqual(doublon(null), [], 'aucun motif coché : rien à suggérer');
  });

  test('C5 erreurs rouges : « recharge la page » si la facture a changé ; sinon la phrase générale suivie de celle du serveur', () => {
    const e = (message, code) => Object.assign(new Error(message), { code });
    assert.equal(messageErreurRejet(e('Cette facture vient de changer : recharge la page.', 'a_change')), 'Cette facture vient de changer : recharge la page.');
    assert.equal(messageErreurRejet(e('Cette facture est déjà rejetée.', 'deja_rejetee')), 'Le rejet n’a pas pu être enregistré. Réessaie. Cette facture est déjà rejetée.');
    assert.equal(messageErreurRejet(e('', 'reseau')), 'Le rejet n’a pas pu être enregistré. Réessaie.');
    assert.equal(messageErreurRejet(null), 'Le rejet n’a pas pu être enregistré. Réessaie.');
  });

  test('C6 le contrôle « Doublon » rend aussi la facture trouvée (autreId), sans changer état ni phrase ; l’écran l’envoie comme original avec le motif « Doublon » seulement', () => {
    const moi = { id: 'f1', fournisseur_siren: '123456789', numero: 'FA-1', numero_normalise: 'FA-1', statut: 'a_valider', montant_ttc: 120, date_facture: '2026-12-01' };
    const autre = (x) => ({ id: 'f9', fournisseur_siren: '123456789', numero: 'FA-1', numero_normalise: 'FA-1', statut: 'a_valider', montant_ttc: 120, date_facture: '2026-12-01', ...x });
    const rouge = controleDoublon(moi, [autre({ statut: 'acceptee' })]);
    assert.deepEqual([rouge.etat, rouge.phrase, rouge.autreId], ['anomalie', 'N° FA-1 déjà accepté', 'f9']);
    const orange = controleDoublon(moi, [autre({})]);
    assert.deepEqual([orange.etat, orange.phrase, orange.autreId], ['alerte', 'Doublon possible : n° FA-1 aussi à valider', 'f9']);
    const sansNumero = controleDoublon({ ...moi, numero: null, numero_normalise: null }, [autre({ numero: 'X', numero_normalise: 'X' })]);
    assert.deepEqual([sansNumero.etat, sansNumero.autreId], ['alerte', 'f9']);
    assert.equal(controleDoublon(moi, [autre({ numero: 'Z', numero_normalise: 'Z' })]).autreId, undefined, 'rien trouvé : pas de facture');
    // Le corps de la porte rejeter_facture
    const f = { id: 'f1', statut: 'acceptee' };
    assert.deepEqual(corpsRejet({ f, code: 'doublon', phrase: '  ', autreId: 'f9' }), { facture_id: 'f1', motif_type: 'doublon', phrase: null, original_id: 'f9', ancien_statut_vu: 'acceptee' });
    assert.deepEqual(corpsRejet({ f, code: 'fraude', phrase: ' IBAN changé ', autreId: 'f9' }), { facture_id: 'f1', motif_type: 'fraude', phrase: 'IBAN changé', ancien_statut_vu: 'acceptee' }, 'pas d’original pour un autre motif');
    assert.deepEqual(corpsRejet({ f, code: 'doublon', phrase: '', autreId: 'f1' }), { facture_id: 'f1', motif_type: 'doublon', phrase: null, ancien_statut_vu: 'acceptee' }, 'jamais la facture elle-même');
    assert.deepEqual(corpsRejet({ f: { id: 'f2', statut: 'a_valider' }, code: 'doublon', phrase: '' }), { facture_id: 'f2', motif_type: 'doublon', phrase: null, ancien_statut_vu: 'a_valider' });
    // Base Supabase (maison d'avant) : l'ancien refus, motif écrit en texte
    assert.equal(motifEnTexte('fraude', 'IBAN changé'), 'Fraude : IBAN changé');
    assert.equal(motifEnTexte('pas_une_facture', ''), 'Ce n’est pas une facture');
  });

  test('C7 après un rejet : la facture suivante de la liste d’où l’on vient ; la première qui reste si c’était la dernière ; sinon la liste ; vignette et lien nomment la facture', () => {
    assert.equal(factureApresRejet(['a', 'b', 'c'], 'a'), 'b');
    assert.equal(factureApresRejet(['a', 'b', 'c'], 'b'), 'c');
    assert.equal(factureApresRejet(['a', 'b', 'c'], 'c'), 'a', 'dernière : la première qui reste');
    assert.equal(factureApresRejet(['a'], 'a'), null, 'plus rien : la liste');
    assert.equal(factureApresRejet(['a', 'b'], 'z'), null, 'pas venue de cette liste : la liste');
    assert.equal(factureApresRejet(null, 'a'), null, 'pas venue d’une liste : la liste');
    const nav = navigationAutour(['a', 'b', 'c'], 'b', () => {});
    assert.deepEqual([...nav.ids], ['a', 'b', 'c'], 'le navigateur « n sur N » garde la liste dans son ordre');
    assert.equal(nomFactureRejetee('Fournisseur B', '2026-118'), 'Fournisseur B 2026-118');
    assert.equal(nomFactureRejetee('', null), '');
    assert.equal(texteVignetteRejet('Fournisseur B 2026-118'), 'Facture Fournisseur B 2026-118 rejetée');
    assert.equal(texteVignetteRejet(''), 'Facture rejetée');
    assert.equal(texteOuvrir('Fournisseur B 2026-118'), 'Ouvrir Fournisseur B 2026-118');
    assert.equal(TEXTES_REJET.annulationPhrase, 'Rejet annulé tout de suite après');
    assert.equal(TEXTES_REJET.annulationErreur, 'Le rejet n’a pas pu être annulé. Ouvre la facture et clique « Annuler le rejet ».');
    // Les deux gestes passent par la porte (jamais un webhook n8n) : l'écriture est annoncée par la couche des actions (instantanés des écrans oubliés).
    assert.equal(ACTIONS_PAR_LA_PORTE.rejeter, 'rejeter_facture');
    assert.equal(ACTIONS_PAR_LA_PORTE.annuler_rejet, 'annuler_rejet_facture');
    assert.ok(ACTIONS_PORTE_SEULEMENT.includes('rejeter') && ACTIONS_PORTE_SEULEMENT.includes('annuler_rejet'));
  });

  test('C13 aucun mot retiré (spec 10) ni prénom dans la fenêtre « Rejeter », sa logique et les textes ajoutés de la fiche', () => {
    const interdits = /\b(Accepter|acceptée|Refuser|refusée|Archiver|archivée|Archives|Kanban|Nouvelles factures|à valider)\b/;
    for (const fichier of ['js/modules/achatsfactures/fenetre-rejet.js', 'js/modules/achatsfactures/rejet-logique.js']) {
      const texte = lire(fichier);
      assert.doesNotMatch(texte, interdits, fichier);
    }
    // Dans examiner.js : le bouton, la fonction de rejet et la vignette (les blocs ajoutés par cette PR).
    const examiner = lire('js/modules/achatsfactures/examiner.js');
    const bloc = (debut, fin) => { const i = examiner.indexOf(debut); assert.ok(i >= 0, debut); return examiner.slice(i, examiner.indexOf(fin, i)); };
    for (const morceau of [bloc('export function vignetteRejet', '\n}\n'), bloc('const boutonRejeter', 'async function rouvrir()')]) {
      assert.doesNotMatch(morceau.replace(/'refusee'/g, '').replace(/ecritRefusee/g, ''), interdits);
    }
    assert.doesNotMatch(examiner, /'Refuser : c’est un doublon'|dataset: \{ action: 'refuser' \}|dataset: \{ action: 'refuser-doublon' \}/, 'les deux anciens boutons sont retirés');
    // Aucun prénom : les textes de la fenêtre ne nomment personne (seuls ces mots commencent par une majuscule).
    const majuscules = new Set([...Object.values(TEXTES_REJET), ...MOTIFS_REJET.flatMap((m) => [m.libelle, m.aide ?? ''])].join(' ').match(/\b[A-ZÉ][a-zé]+/g));
    assert.deepEqual([...majuscules].sort(), ['Annuler', 'Ce', 'Cette', 'Choisis', 'Doublon', 'Erreur', 'Explique', 'Fraude', 'Le', 'Ouvre', 'Pourquoi', 'Rejet', 'Rejeter', 'Réessaie', 'Une'].sort());
  });
});
