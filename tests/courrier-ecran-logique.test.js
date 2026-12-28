// Courrier, PR 8 (03/12/2026) : la logique pure de l'écran (textes de la spec §9, dates de Paris, tri, loupe, navigateur, réponses de la porte, bandeau) et les ajouts du gabarit.
// Données inventées (exemple-…test). Aucun réseau, aucun DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEXTES, dateCourte, heureCourte, dateLongue, depuisTexte, adresseDe, deLecteur, nomExpediteur, texteNonGardee, modeOuverture, cheminPiece, pieceDeLigne,
  resultatDeReponse, actionSuivante, messageValidation, compter, filtrer, trier, triApresClic, sousTitre, texteListeVide, navigationCourrier, navigationApresTri,
  bandeauxBoites, routeInterne, lienDeRangement, corpsAffiche, mentionPiece, TRI_DEFAUT, apercuPiece, regleDeProposition, lignesDetail, motifAEnvoyer, MOTIF_MAX, TEXTES_MOTIF,
} from '../js/modules/courrier/logique.js';
import { etatNavigation } from '../js/modules/achatscommun/document-etiquettes-logique.js';
import { idsAValider, navigationAutour } from '../js/modules/achatsfactures/navigateur.js';

const ETIQ = [{ code: 'facture', libelle: 'Facture', module: 'achats' }, { code: 'sans_suite', libelle: 'Sans suite', module: 'courrier' }];
const ligne = (id, x = {}) => ({ piece_id: id, courriel_id: `m-${id}`, boite_id: 'b1', rang: 1, nom_fichier: `${id}.pdf`, type_mime: 'application/pdf', taille_octets: 2048, fichier_path: `courrier/m-${id}/${id}`,
  raison_non_gardee: null, recu_le: '2026-12-01T08:12:00Z', expediteur_brut: 'Béton Sud <ventes@exemple-beton.test>', expediteur_nom: 'Béton Sud', objet: `Objet ${id}`, proposition: null, tri_id: null, ...x });
const p = (id, x) => pieceDeLigne(ligne(id, x), ETIQ);

test('8.2 les textes de la spec §9 : au « tu », apostrophes typographiques, aucun mot interdit', () => {
  assert.equal(TEXTES.titre, 'Courrier de l’assistant');
  assert.equal(TEXTES.corpsCoupe, 'Texte coupé : l’e-mail complet est dans la boîte.');
  const tout = JSON.stringify(Object.values(TEXTES).filter((v) => typeof v !== 'function'));
  assert.doesNotMatch(tout, /\bscore\b|confiance|pré-étiquette|\bvous\b|\bvotre\b/i);
  assert.doesNotMatch(tout, /'/); // aucune apostrophe droite
  assert.equal(TEXTES.validationImpossible('panne'), 'Impossible de valider pour l’instant : panne. Réessaie.');
});

test('8.4 dates en heure de Paris : jour/mois, heure, date longue ; une date illisible donne null', () => {
  assert.equal(dateCourte('2026-12-01T08:12:00Z'), '01/12');
  assert.equal(heureCourte('2026-12-01T08:12:00Z'), '09:12');
  assert.equal(dateLongue('2026-07-01T08:12:00Z'), '01/07/2026 à 10:12'); // heure d'été
  assert.equal(dateCourte('pas une date'), null);
  assert.equal(dateLongue(null), null);
});

test('8.16 « depuis » : l’heure seule le même jour, la date en plus après plus d’un jour', () => {
  const maintenant = new Date('2026-12-03T10:00:00+01:00');
  assert.equal(depuisTexte('2026-12-03T08:45:00Z', maintenant), '9 h 45');
  assert.equal(depuisTexte('2026-11-30T09:15:00Z', maintenant), 'le 30/11 à 10 h 15');
  assert.equal(depuisTexte('x', maintenant), null);
});

test('8.16 bandeau : une entrée par boîte marquée par la base, rien quand tout va bien', () => {
  const maintenant = new Date('2026-12-03T10:00:00+01:00');
  assert.deepEqual(bandeauxBoites([{ boite_id: 'b1', adresse: 'a@exemple-espace.test', bandeau: false }], maintenant), []);
  const b = bandeauxBoites([{ boite_id: 'b1', adresse: 'a@exemple-espace.test', bandeau: true, depuis: '2026-12-03T08:45:00Z', derniere_reussie_le: '2026-12-03T07:30:00Z', derniere_raison: 'Refusée.' }], maintenant);
  assert.equal(b.length, 1);
  assert.equal(b[0].texte, 'La boîte a@exemple-espace.test n’a pas pu être lue depuis 9 h 45. Les nouveaux e-mails arriveront dès que la lecture reprendra.');
  assert.deepEqual(bandeauxBoites(null, maintenant), []);
});

test('8.4 expéditeur : nom, sinon adresse ; « De : » du lecteur = l’adresse seule', () => {
  assert.equal(adresseDe('Béton Sud <ventes@exemple-beton.test>'), 'ventes@exemple-beton.test');
  assert.equal(deLecteur({ expediteur_brut: 'Béton Sud <ventes@exemple-beton.test>' }), 'ventes@exemple-beton.test');
  assert.equal(nomExpediteur({ expediteur_nom: 'Béton Sud' }), 'Béton Sud');
  assert.equal(deLecteur({ expediteur_brut: null }), null);
});

test('8.5 pièces non gardées : un texte pour chaque raison, jamais de lien ; seule « Sans suite » reste possible', () => {
  assert.match(texteNonGardee(ligne('a', { nom_fichier: 'photos.zip', type_mime: 'application/zip', raison_non_gardee: 'trop_lourde', taille_octets: 14680064 })), /trop lourde \(14 Mo, au-delà de 10 Mo\) : non enregistrée/);
  assert.equal(texteNonGardee(ligne('a', { raison_non_gardee: 'email_illisible' })), 'E-mail illisible, gardé brut');
  assert.equal(texteNonGardee(ligne('a', { raison_non_gardee: 'type_refuse' })), 'Type de fichier non enregistré');
  assert.equal(modeOuverture(ligne('a', { raison_non_gardee: 'trop_lourde' })), null);
});

test('8.14 ouverture : PDF et image dans un onglet, le reste se télécharge, jamais un .eml ; chemin d’un fichier de Courrier seulement', () => {
  assert.equal(modeOuverture(ligne('a')), 'onglet');
  assert.equal(modeOuverture(ligne('a', { type_mime: 'image/png', nom_fichier: 'a.png' })), 'onglet');
  assert.equal(modeOuverture(ligne('a', { type_mime: 'text/xml', nom_fichier: 'a.xml' })), 'telechargement');
  assert.equal(modeOuverture(ligne('a', { type_mime: 'image/svg+xml', nom_fichier: 'a.svg' })), 'telechargement', 'un SVG ne s’ouvre jamais dans un onglet');
  for (const t of ['png', 'jpeg', 'webp', 'gif', 'tiff', 'heic']) assert.equal(modeOuverture(ligne('a', { type_mime: `image/${t}`, nom_fichier: `a.${t}` })), 'onglet');
  assert.equal(modeOuverture(ligne('a', { type_mime: 'message/rfc822', nom_fichier: 'a.eml' })), null);
  assert.equal(cheminPiece('courrier/m1/p1'), 'm1/p1');
  assert.equal(cheminPiece('factures/x.pdf'), null);
  assert.equal(cheminPiece('courrier/../secret'), null);
});

test('8.6/8.7 pièce : à valider sans tri, rangée avec son texte court, rangement en échec = à valider', () => {
  assert.equal(p('a').aValider, true);
  const rangee = p('b', { tri_id: 't', tri_etiquette: 'sans_suite' });
  assert.equal(rangee.aValider, false);
  assert.equal(rangee.etatTexte, 'Rangé dans Sans suite');
  const court = p('c', { tri_id: 't', tri_etiquette: 'facture', rangement_texte_court: 'Rangé dans Factures' });
  assert.equal(court.etatTexte, 'Rangé dans Factures');
  const echec = p('d', { tri_id: 't', tri_etiquette: 'facture', rangement_erreur: 'Panne.' });
  assert.equal(echec.aValider, true);
  assert.equal(echec.rangementErreur, 'Panne.');
});

test('8.8 réponse de la porte : Sans suite, Achats avec lien, Achats en échec (erreur), BL sans lien', () => {
  assert.equal(resultatDeReponse({ ok: true }, { etiquette: 'sans_suite', libelleEtiquette: 'Sans suite' }).texte, 'Rangé dans Sans suite');
  const r = resultatDeReponse({ rangement: { ok: true, texte: 'Rangé dans Factures › À valider', lien_libelle: 'Voir la facture →', lien_cible: 'achatsfactures/examiner/f1' } }, { etiquette: 'facture', libelleEtiquette: 'Facture' });
  assert.equal(r.lien.libelle, 'Voir la facture');
  assert.equal(r.lien.route, 'achatsfactures/examiner/f1');
  assert.equal(r.bloquerCorriger, TEXTES.corrigerAchatsFacture);
  assert.equal(resultatDeReponse({ rangement: { ok: true, texte: 'Rangé comme BL' } }, { etiquette: 'bl', libelleEtiquette: 'BL' }).bloquerCorriger, TEXTES.corrigerAchatsBl);
  assert.throws(() => resultatDeReponse({ rangement: { ok: false, erreur: 'Achats est indisponible' } }, { etiquette: 'bl' }), (e) => /Rangement comme BL en échec/.test(e.message));
  assert.throws(() => resultatDeReponse({ rangement: { ok: false, erreur: 'Achats est indisponible' } }, { etiquette: 'facture' }), (e) => e.rangementEchoue && /Rangement dans Factures en échec : Achats est indisponible/.test(e.message));
});

test('8.10 liens du rangement : seulement des routes de l’application, jamais une adresse externe', () => {
  assert.equal(routeInterne('achatsfactures/examiner/f1'), 'achatsfactures/examiner/f1');
  assert.equal(routeInterne('https://exemple-externe.test/x'), null);
  assert.equal(routeInterne('//exemple-externe.test'), null);
  assert.equal(routeInterne('javascript:alert(1)'), null);
  assert.equal(lienDeRangement('Voir la facture →', 'https://exemple-externe.test/x'), null);
});

test('8.26 seconde action : seulement si Achats la rend, nom sûr, fiche ajoutée ; rien pour un BL, Sans suite ou un échec', () => {
  assert.deepEqual(actionSuivante({ rangement: { ok: true, fiche_id: 'f1', action_suivante: { action: 'achats_lancer_lecture_courrier', corps: {} } } }), { nom: 'achats_lancer_lecture_courrier', corps: { fiche_id: 'f1' } });
  assert.equal(actionSuivante({ rangement: { ok: true, action_suivante: null } }), null);
  assert.equal(actionSuivante({ ok: true }), null);
  assert.equal(actionSuivante({ rangement: { ok: false, erreur: 'x', action_suivante: { action: 'abc' } } }), null);
  assert.equal(actionSuivante({ rangement: { ok: true, action_suivante: { action: '../hack' } } }), null);
});

test('8.24 message d’une erreur de « Valider » : la phrase de la porte telle quelle, sinon « Impossible de valider… Réessaie. »', () => {
  assert.equal(messageValidation({ code: 'refus', statut: 409, codeServeur: 'deja_trie', message: TEXTES.dejaTriee }), TEXTES.dejaTriee);
  assert.equal(messageValidation({ messageServeur: TEXTES.etiquetteInactive }), TEXTES.etiquetteInactive);
  assert.equal(messageValidation({ code: 'reseau', message: 'Connexion à la base impossible, réessaie.' }), 'Impossible de valider pour l’instant : connexion à la base impossible, réessaie. Réessaie.');
  assert.equal(messageValidation({ code: 'refus', statut: 500, message: 'Panne.' }), 'Impossible de valider pour l’instant : panne. Réessaie.');
  assert.match(messageValidation(null), /Impossible de valider pour l’instant/);
});

test('8.3 compteurs, pastilles et loupe (expéditeur, objet, nom de pièce)', () => {
  const l = [p('a', { objet: 'Facture bleue' }), p('b', { tri_id: 't', tri_etiquette: 'sans_suite', nom_fichier: 'scan.pdf' }), p('c', { expediteur_nom: 'Matériaux Bleu' })];
  assert.deepEqual(compter(l), { aValider: 2, ranges: 1, tous: 3 });
  assert.deepEqual(filtrer(l, { pastille: 'a_valider' }).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(filtrer(l, { pastille: 'tous', recherche: 'bleu' }).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(filtrer(l, { pastille: 'tous', recherche: 'SCAN' }).map((x) => x.id), ['b']);
  assert.equal(sousTitre({ aValider: 1, tous: 1 }), '1 pièce à valider · 1 pièce');
  assert.equal(sousTitre({ aValider: 7, tous: 10 }), '7 pièces à valider · 10 pièces');
});

test('8.3 tri : « Reçu » le plus récent d’abord, un clic inverse, une autre colonne repart du sens naturel, ex æquo stables', () => {
  const l = [p('a', { recu_le: '2026-12-01T08:00:00Z' }), p('b', { recu_le: '2026-12-02T08:00:00Z' }), p('c', { recu_le: '2026-12-02T08:00:00Z' })];
  assert.deepEqual(trier(l, TRI_DEFAUT).map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(trier(l, triApresClic(TRI_DEFAUT, 'recu')).map((x) => x.id), ['a', 'b', 'c']);
  assert.deepEqual(triApresClic(TRI_DEFAUT, 'expediteur'), { col: 'expediteur', asc: true });
  assert.deepEqual(triApresClic(TRI_DEFAUT, 'inconnue'), TRI_DEFAUT);
});

test('8.4 cas vides : rien du tout, rien à valider, recherche sans résultat', () => {
  assert.equal(texteListeVide({ recherche: '', pastille: 'tous', total: 0 }), TEXTES.aucunePiece);
  assert.equal(texteListeVide({ recherche: '', pastille: 'a_valider', total: 4 }), TEXTES.rienAValider);
  assert.equal(texteListeVide({ recherche: 'zzz', pastille: 'tous', total: 4 }), TEXTES.rechercheVide);
  assert.equal(texteListeVide({ recherche: '', pastille: 'ranges', total: 4 }), 'Aucune pièce rangée pour l’instant.');
});

test('8.9 navigateur : seulement les pièces à valider, dans l’ordre de la liste ; aucun pour une pièce rangée ; après « Valider » le total baisse et la suivante prend la place', () => {
  const l = [p('a', { recu_le: '2026-12-03T08:00:00Z' }), p('b', { recu_le: '2026-12-02T08:00:00Z' }), p('c', { recu_le: '2026-12-01T08:00:00Z' }), p('r', { tri_id: 't', tri_etiquette: 'sans_suite' })];
  const nav = navigationCourrier(l, 'b');
  assert.deepEqual({ position: nav.position, total: nav.total, ids: nav.ids }, { position: 2, total: 3, ids: ['a', 'b', 'c'] });
  assert.equal(navigationCourrier(l, 'r'), null);
  assert.equal(navigationCourrier(l, 'inconnue'), null);
  const apres = navigationApresTri(nav, 'b');
  assert.deepEqual({ position: apres.position, total: apres.total, precedentId: apres.precedentId, suivantId: apres.suivantId }, { position: 2, total: 2, precedentId: 'a', suivantId: 'c' });
  assert.equal(navigationApresTri({ ids: ['a'] }, 'a'), null);
  // La loupe de la liste est respectée ; si elle exclut la pièce ouverte, toute la liste des pièces à valider.
  assert.deepEqual(navigationCourrier(l, 'a', { recherche: 'Objet a' }).ids, ['a']);
  assert.deepEqual(navigationCourrier(l, 'a', { recherche: 'Objet c' }).ids, ['a', 'b', 'c']);
});

test('8.9 gabarit : les drapeaux precedentPossible / suivantPossible l’emportent sur la position (après un « Valider »)', () => {
  assert.equal(etatNavigation({ position: 2, total: 5, precedent() {}, suivant() {} }).suivant, true);
  const n = etatNavigation({ position: 2, total: 2, precedentPossible: true, suivantPossible: false, precedent() {}, suivant() {} });
  assert.equal(n.texte, '2 sur 2');
  assert.equal(n.precedent, true);
  assert.equal(n.suivant, false);
  assert.equal(etatNavigation({ position: 1, total: 3, precedent() {}, suivant() {} }, { enCours: true }).suivant, false);
  assert.equal(etatNavigation({ position: 4, total: 3 }), null);
});

test('8.17 Examiner : les factures à valider, dans l’ordre de la liste ; une facture décidée n’a pas de navigateur', () => {
  const liste = [{ id: 'f1', statut: 'a_valider', date_facture: '2026-11-01' }, { id: 'f2', statut: 'acceptee' }, { id: 'f4', statut: 'a_valider', date_facture: '2026-11-05' }];
  const ids = idsAValider(liste, '');
  assert.deepEqual([...ids].sort(), ['f1', 'f4']);
  const appels = [];
  const nav = navigationAutour(ids, 'f4', (id) => appels.push(id));
  assert.equal(nav.total, 2);
  assert.equal(navigationAutour(ids, 'f2', () => {}), null);
  nav.precedent();
  assert.equal(appels.length, 1);
});

test('8.19/8.25 corps : au plus 2 000 caractères, la mention seulement si le serveur a coupé ; « pièce 2 sur 2 de cet e-mail »', () => {
  const long = 'a'.repeat(2500);
  assert.ok(corpsAffiche({ corps_texte: long, corps_coupe: true }).texte.length <= 2000);
  assert.equal(corpsAffiche({ corps_texte: long, corps_coupe: true }).coupe, true);
  assert.equal(corpsAffiche({ corps_texte: 'Court', corps_coupe: false }).coupe, false);
  const a = p('a', { courriel_id: 'm', rang: 1 }); const b = p('b', { courriel_id: 'm', rang: 2 });
  assert.equal(mentionPiece(b, [a, b]), '(pièce 2 sur 2 de cet e-mail)');
  assert.equal(mentionPiece(p('s', { courriel_id: 'seul' }), [a, b]), '');
});

test('PJ3 aperçu de la pièce : PDF et images lus dans la page ; le reste a un message, jamais une lecture ; sans pièce, rien', () => {
  const g = (x) => apercuPiece(ligne('a', x))?.genre ?? null;
  assert.equal(g({}), 'pdf');
  assert.equal(g({ type_mime: null, nom_fichier: 'a.pdf' }), 'pdf');
  assert.equal(g({ type_mime: 'image/jpeg', nom_fichier: 'a.jpg' }), 'image');
  for (const [type_mime, nom_fichier] of [['image/heic', 'a.heic'], ['image/svg+xml', 'a.svg'], ['text/html', 'a.html'], ['text/xml', 'a.xml'], ['application/octet-stream', 'a.pdf'], ['message/rfc822', 'a.eml']]) {
    assert.equal(g({ type_mime, nom_fichier }), 'message', type_mime);
  }
  assert.equal(g({ fichier_path: 'factures/ailleurs' }), 'message'); // hors du dossier de Courrier : jamais de lien
  assert.equal(g({ raison_non_gardee: 'type_refuse', fichier_path: null }), 'message');
  assert.equal(g({ fichier_path: null, nom_fichier: null, type_mime: null }), null);
});

test('RG une règle en mots (ceux des Réglages) ; retirée, non lue ou inconnue : une raison, jamais un texte', () => {
  const regles = [{ numero: 3, debut_objet: 'FA-' }];
  assert.deepEqual(regleDeProposition(3, regles), { mots: 'l’objet commence par « FA- »' });
  assert.equal(regleDeProposition(4, regles).texte, 'Règle retirée depuis');
  assert.equal(regleDeProposition(3, null).texte, undefined);
  for (const r of [regleDeProposition(4, regles), regleDeProposition(3, null), regleDeProposition(null, regles)]) {
    assert.equal(r.mots, undefined);
    assert.ok(r.manque);
  }
});

test('M.5 « Détail » : la ligne « Motif » juste après « Dernier tri » et avant « Corrigé » ; sans phrase, aucune ligne', () => {
  const trie = { tri_id: 't', tri_etiquette: 'sans_suite', tri_par: 'lea@exemple.test', tri_le: '2026-12-24T09:32:00Z', tri_juste: false, tri_etiquette_proposee: 'facture', proposition: 'facture' };
  const lignes = lignesDetail(p('a', { ...trie, tri_motif: 'Relevé de compte.' }), ETIQ);
  const i = lignes.indexOf('Motif : « Relevé de compte. »');
  assert.match(lignes[i - 1], /^Dernier tri : Sans suite/);
  assert.equal(lignes[i + 1], 'Corrigé : la proposition était Facture.');
  for (const x of [{}, { tri_motif: null }, { tri_motif: '' }]) assert.ok(!lignesDetail(p('a', { ...trie, ...x }), ETIQ).some((l) => /Motif/.test(l)));
});

test('M.7 tri automatique : jamais de ligne « Motif », même si la base en rendait un', () => {
  const lignes = lignesDetail(p('a', { tri_id: 't', tri_etiquette: 'sans_suite', tri_par: 'robot:courrier', tri_le: '2026-12-24T09:32:00Z', tri_juste: true, tri_motif: 'x' }), ETIQ);
  assert.ok(!lignes.some((l) => /Motif/.test(l)));
});

test('M.3/M.4 la phrase tapée : sauts de ligne et tabulations en espace, bords retirés, vide = pas de motif ; compteur « N sur 500 »', () => {
  assert.equal(motifAEnvoyer('  un\n\ndeux\ttrois '), 'un deux trois');
  for (const vide of ['', '  ', '\n\t', null, undefined]) assert.equal(motifAEnvoyer(vide), null);
  assert.equal(TEXTES_MOTIF.compteur(53, MOTIF_MAX), '53 sur 500');
  assert.equal(p('a').motifPossible, false);
  assert.equal(p('a', { motif_possible: true, tri_motif: 'x' }).triMotif, 'x');
});

test('8.9 navigateur : un second « Valider » sur la même pièce (« Corriger ») ne déplace pas le navigateur', () => {
  const apres = navigationApresTri({ ids: ['a', 'b', 'c'] }, 'b');
  assert.deepEqual(navigationApresTri(apres, 'b'), apres);
});
