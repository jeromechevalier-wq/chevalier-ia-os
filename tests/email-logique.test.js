// Brique « e-mail » du socle (gabarit « fenêtre e-mail », PR E1) : la logique pure (js/os/email-logique.js) et les verrous de structure.
// Chaque test commence par le numéro du critère de la spec (§ 14, critères 1 à 13). L'écran lui-même est rejoué dans tests/e2e/email-brique.spec.js.
// Exemples inventés : adresses en « .test », montants à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as L from '../js/os/email-logique.js';
import { MAX_ADRESSES_PAR_CHAMP } from '../js/modules/devis/email-brouillon.js';
import { ajouterPlusieurs } from '../js/os/saisie-adresses-logique.js';
import * as Ancien from '../js/modules/devis/saisie-adresses-logique.js';

const racine = join(dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f) => readFileSync(join(racine, f), 'utf8');
const sansCommentaires = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const Mo = 1024 * 1024;
const ETAT = () => ({
  a: ['commercial@exemple.test'], cc: [], copieAMoi: true, objet: 'Hausse de prix : demande d’avoir de 116,00 € HT', message: 'Bonjour,\nNous avons relevé une hausse.',
  proposees: [{ id: 'f1', nom: 'FA-2026-0031 du 12/03/26', taille: 410 * 1024 }, { id: 'f2', nom: 'FA-2026-0088 du 03/07/26', taille: 380 * 1024 }, { id: 'f3', nom: 'FA-2026-0142 du 31/10/26', taille: 420 * 1024 }],
  ajoutees: [],
});

describe('1 la brique : fichiers, imports, ordre des champs', () => {
  test('1 email-logique.js est pur : aucun import, aucun navigateur', () => {
    const t = sansCommentaires(lire('js/os/email-logique.js'));
    assert.ok(!/\bimport\b/.test(t), 'aucun import');
    assert.ok(!/\b(document|window|navigator|localStorage)\b/.test(t), 'aucun objet du navigateur');
  });
  test('1 l’écran pose ses champs dans l’ordre : De, adresses (À, Cc), copie à soi, Objet, Message, Pièces jointes ; puis « Envoyer » avant « Copier »', () => {
    const t = lire('js/os/email-brique.js');
    assert.match(t, /ligneDe, adresses\.element, aideAdresse, erreurAdresses, ligneCopie, ligneObjet, message, erreurTexte, blocPieces\)/);
    assert.match(t, /class: 'email-actions' \}, boutonEnvoyer, boutonCopier, boutonFermer\)/);
  });
  test('1 la brique n’importe que le socle (ui.js, la saisie d’adresses, sa logique) et reçoit ses appels à la porte par l’option `donnees`', () => {
    const t = sansCommentaires(lire('js/os/email-brique.js'));
    assert.deepEqual([...t.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort(), ['./email-logique.js', './saisie-adresses.js', './ui.js']);
    assert.match(t, /donnees = await import\('\.\/email-donnees\.js'\)/);
    const d = sansCommentaires(lire('js/os/email-donnees.js'));
    assert.match(d, /clientBase\(\)\.action\('courriel_etat', \{\}\)/);
    assert.match(d, /clientBase\(\)\.action\('courriel_envoyer', demande\)/);
  });
  test('1 la brique n’est montée nulle part dans l’appli (cette PR ne livre que la brique)', () => {
    const liste = lire('js/os/prechargement-liste.js');
    for (const f of ['email-brique.js', 'email-donnees.js', 'email-logique.js']) assert.ok(!liste.includes(`js/os/${f}`), `${f} n’est chargé par aucun écran`);
  });
  test('1 aucun fichier de la brique n’écrit un appel réseau, le mot « CRM », un prénom d’exemple ni un mot du serveur d’envoi', () => {
    for (const f of ['js/os/email-logique.js', 'js/os/email-brique.js', 'js/os/email-donnees.js', 'js/os/saisie-adresses.js', 'js/os/saisie-adresses-logique.js']) {
      const brut = lire(f);
      assert.ok(!/smtp(?:\.|:)|\bsendMail\b|nodemailer|messages\.send/i.test(brut), `${f} : mot réservé au fichier d’envoi du serveur`);
      assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|n8n|webhook/i.test(brut), `${f} : aucun appel réseau`);
      assert.ok(!/CRM/.test(sansCommentaires(brut)), `${f} : pas le mot « CRM »`);
    }
  });
  test('1 css/email.css n’utilise que les variables de tokens.css : aucune couleur, taille de texte ni graisse en dur', () => {
    const css = lire('css/email.css');
    const tokens = lire('css/tokens.css');
    assert.ok(!/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i.test(css), 'aucune couleur en dur');
    assert.ok(!/font-size: *\d|font-weight: *\d/.test(css), 'aucune taille ni graisse en dur');
    for (const v of new Set([...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]))) {
      if (v === '--email-colonne') continue; // la largeur de la colonne des libellés, déclarée dans la brique elle-même
      assert.ok(tokens.includes(`${v}:`), `${v} existe dans tokens.css`);
    }
  });
});

describe('2 « À » vide', () => {
  test('2 sans adresse : « Envoyer » est gris avec « Ajoute au moins une adresse. » ; une adresse l’allume', () => {
    const e = ETAT();
    assert.equal(L.raisonEnvoyerGris({ ...e, a: [] }), 'Ajoute au moins une adresse.');
    assert.equal(L.raisonEnvoyerGris(e), null);
  });
  test('2 la raison de l’appelant passe d’abord ; puis l’objet et le message vides ont chacun leur phrase', () => {
    const e = ETAT();
    assert.equal(L.raisonEnvoyerGris({ ...e, a: [] }, 'Coche au moins un article.'), 'Coche au moins un article.');
    assert.equal(L.raisonEnvoyerGris({ ...e, objet: '  ' }), 'Écris un objet.');
    assert.equal(L.raisonEnvoyerGris({ ...e, message: '\n ' }), 'Écris un message.');
    assert.match(L.raisonEnvoyerGris({ ...e, objet: 'x'.repeat(201) }), /200 caractères au plus/);
    assert.match(L.raisonEnvoyerGris({ ...e, message: 'x'.repeat(20001) }), /20 000 caractères au plus/);
  });
});

describe('3 adresses', () => {
  test('3 la règle d’adresse est celle de la base (`est_email`, ASCII) et 254 caractères au plus', () => {
    const migration = lire('outils/base/migrations/009_listes_fermees.sql');
    const forme = /p ~\* '(\^[^\n]+\$)' \$\$/.exec(migration)[1].replaceAll("''", "'"); // l'apostrophe est doublée dans le SQL
    const deLaBase = new RegExp(forme, 'i');
    const cas = ['commercial@exemple.test', 'Achats.Nord+hausse@sous.exemple.test', "o'neil@exemple.test", 'a@b.fr', 'sans-arobase.test', 'deux@@exemple.test', 'espace dans@exemple.test',
      'josé@exemple.test', 'a@exemple', 'a@exemple.t', 'a@-.test', '<a@exemple.test>', 'a@exemple.test\nBcc: x@exemple.test', '', ' a@exemple.test'];
    for (const c of cas) assert.equal(L.adresseValide(c), deLaBase.test(c), c);
    assert.equal(L.adresseValide(`${'a'.repeat(242)}@exemple.test`), false, '255 caractères : refusée');
    assert.equal(L.adresseValide(`${'a'.repeat(241)}@exemple.test`), true, '254 caractères : acceptée');
    assert.equal(L.adresseValide(null), false);
  });
  test('3 une adresse mal formée est refusée avec sa phrase et reste dans le champ ; la 11ᵉ aussi', () => {
    const refus = (a, courante) => L.refusAdresse('destinataires', a, courante, []);
    const r = ajouterPlusieurs([], 'bon@exemple.test pas-une-adresse autre@exemple.test', refus);
    assert.deepEqual(r.liste, ['bon@exemple.test']);
    assert.equal(r.erreur, '« pas-une-adresse » n’est pas une adresse e-mail valide.');
    assert.equal(r.reste, 'pas-une-adresse autre@exemple.test');
    const onze = Array.from({ length: 11 }, (_, i) => `a${i + 1}@exemple.test`).join(', ');
    const s = ajouterPlusieurs([], onze, refus);
    assert.equal(s.liste.length, 10);
    assert.equal(s.erreur, '10 adresses : c’est le maximum.');
    assert.equal(s.reste, 'a11@exemple.test');
  });
  test('3 le maximum est celui des devis (10 par champ) ; un doublon et une adresse déjà dans l’autre champ sont refusés', () => {
    assert.equal(L.MAX_ADRESSES, MAX_ADRESSES_PAR_CHAMP);
    assert.equal(L.refusAdresse('destinataires', 'A@Exemple.test', ['a@exemple.test'], []), 'Cette adresse est déjà dans la liste.');
    assert.equal(L.refusAdresse('copie', 'a@exemple.test', [], ['a@exemple.test']), 'Cette adresse est déjà dans « À ».');
    assert.equal(L.refusAdresse('destinataires', 'a@exemple.test', [], ['a@exemple.test']), 'Cette adresse est déjà en copie.');
    assert.equal(L.refusAdresse('copie', 'b@exemple.test', [], ['a@exemple.test']), null);
  });
});

describe('4 objet et message', () => {
  test('4 l’objet et le message retouchés partent tels quels dans la demande ; l’expéditeur n’y est jamais', () => {
    const e = { ...ETAT(), cc: ['compta@exemple.test'], objet: 'Mon objet à moi', message: 'Bonjour,\n\nMon texte.\n' };
    const d = L.construireDemande({ usage: 'hausse_fournisseur', cible: { fournisseur_id: 'four-1', negociations: ['n1'] }, demandeId: 'd-1', etat: e });
    assert.deepEqual(d, {
      usage: 'hausse_fournisseur', cible: { fournisseur_id: 'four-1', negociations: ['n1'] }, demande_id: 'd-1',
      a: ['commercial@exemple.test'], cc: ['compta@exemple.test'], copie_a_moi: true, objet: 'Mon objet à moi', message: 'Bonjour,\n\nMon texte.\n',
      pieces_proposees: ['f1', 'f2', 'f3'], pieces_ajoutees: [], renvoyer: false,
    });
    assert.ok(!('de' in d) && !('expediteur' in d) && !('bcc' in d) && !('replyTo' in d));
  });
  test('4 l’objet tient sur une ligne : un retour à la ligne collé devient un espace, un caractère de contrôle est retiré', () => {
    assert.equal(L.objetSurUneLigne('Hausse\r\nBcc: x@exemple.test'), 'Hausse Bcc: x@exemple.test');
    assert.equal(L.objetSurUneLigne('a\u0000b\tc'), 'ab c');
    assert.equal(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: { ...ETAT(), objet: ' Objet\n ' } }).objet, 'Objet');
  });
  test('4 l’objet nettoyé par l’écran ne garde AUCUN caractère que le serveur refuse (la même règle, CONTROLE_OBJET)', () => {
    const tous = [...Array(0x2100).keys()].map((c) => String.fromCharCode(c));
    const refuses = tous.filter((c) => L.CONTROLE_OBJET.test(c));
    assert.equal(refuses.length, 32 + 33 + 2, 'U+0000 à U+001F, U+007F à U+009F, U+2028, U+2029');
    assert.ok(!L.CONTROLE_OBJET.test(L.objetSurUneLigne(tous.join(''))));
    assert.equal(L.objetSurUneLigne('a\u0080b\u0085c\u009fd\u2028e\u2029f'), 'abcd e f');
    const serveur = readFileSync(new URL('../functions/src/base/courriel-app.js', import.meta.url), 'utf8');
    assert.match(serveur, /import \{ CONTROLE_OBJET \} from '\.\.\/\.\.\/partage\/email-logique\.js';/);
    assert.doesNotMatch(serveur, /const CONTROLE_OBJET/);
  });
  test('4 limites : 200 caractères pour l’objet, 20 000 pour le message', () => {
    assert.equal(L.MAX_OBJET, 200);
    assert.equal(L.MAX_MESSAGE, 20000);
  });
});

describe('5 pièces proposées', () => {
  test('5 une pièce retirée n’est plus dans la demande ; remise, elle y revient', () => {
    const e = ETAT();
    e.proposees[1].retiree = true;
    assert.deepEqual(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: e }).pieces_proposees, ['f1', 'f3']);
    assert.equal(L.bilanPieces(e.proposees, []).titre, 'Pièces jointes (2) · total 830 Ko');
    e.proposees[1].retiree = false;
    assert.deepEqual(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: e }).pieces_proposees, ['f1', 'f2', 'f3']);
    assert.equal(L.bilanPieces(e.proposees, []).titre, 'Pièces jointes (3) · total 1,2 Mo');
  });
  test('5 une facture sans fichier n’est jamais jointe ; une taille inconnue donne « total : au moins … », jamais un chiffre inventé', () => {
    const p = [{ id: 'f1', nom: 'FA-1', taille: 1.2 * Mo }, { id: 'f2', nom: 'FA-2', taille: null }, { id: 'f3', nom: 'FA-3', sansFichier: true }];
    assert.deepEqual(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: { ...ETAT(), proposees: p } }).pieces_proposees, ['f1', 'f2']);
    const b = L.bilanPieces(p, []);
    assert.equal(b.titre, 'Pièces jointes (2) · total : au moins 1,2 Mo');
    assert.equal(b.inconnu, true);
    assert.equal(L.bilanPieces([{ id: 'f2', nom: 'FA-2', taille: null }], []).titre, 'Pièces jointes (1)');
    assert.equal(L.bilanPieces([], []).titre, 'Pièces jointes (0)');
  });
});

describe('6 pièces ajoutées', () => {
  test('6 deux fichiers permis : le total est recompté ; ils partent avec leur nom et leur contenu', () => {
    const e = { ...ETAT(), ajoutees: [{ cle: 'x', nom: 'photo-bon-de-livraison.jpg', taille: 1.3 * Mo, contenu: 'AAAA' }, { cle: 'y', nom: 'releve.xlsx', taille: 200 * 1024, contenu: 'BBBB' }] };
    assert.equal(L.bilanPieces(e.proposees, e.ajoutees).titre, 'Pièces jointes (5) · total 2,7 Mo');
    assert.deepEqual(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: e }).pieces_ajoutees, [{ nom: 'photo-bon-de-livraison.jpg', contenu: 'AAAA' }, { nom: 'releve.xlsx', contenu: 'BBBB' }]);
  });
  test('6 types permis : PDF, JPG, PNG, Excel, Word, CSV, texte ; un .zip, un programme ou une page web sont refusés avec la phrase', () => {
    for (const nom of ['a.pdf', 'a.PDF', 'photo.jpg', 'photo.jpeg', 'plan.png', 'tableau.xlsx', 'lettre.docx', 'liste.csv', 'note.txt']) assert.equal(L.refusFichier({ nom, taille: 1000 }), null, nom);
    for (const nom of ['archive.zip', 'programme.exe', 'page.html', 'macro.xlsm', 'ancien.doc', 'image.svg', 'script.js', 'sans-extension', 'double.pdf.zip']) assert.equal(L.refusFichier({ nom, taille: 1000 }), 'Ce type de fichier ne peut pas être joint.', nom);
  });
  test('6 un fichier vide, ou au nom illisible, est refusé : « Ce fichier est vide. »', () => {
    assert.equal(L.refusFichier({ nom: 'a.pdf', taille: 0 }), 'Ce fichier est vide.');
    assert.equal(L.refusFichier({ nom: '', taille: 10 }), 'Ce fichier est vide.');
    assert.equal(L.refusFichier({ nom: '\u0001\u0002', taille: 10 }), 'Ce fichier est vide.');
  });
  test('6 le nom est nettoyé : pas de chemin, pas de caractère de contrôle, 100 caractères au plus, l’extension gardée', () => {
    assert.equal(L.nomPropre('C:\\Bureau\\..\\photo bon.jpg'), 'photo bon.jpg');
    assert.equal(L.nomPropre('../../etc/passwd'), 'passwd');
    assert.equal(L.nomPropre('fac\u0000ture\n.pdf'), 'fac ture .pdf');
    const long = L.nomPropre(`${'x'.repeat(150)}.pdf`);
    assert.equal(long.length, 100);
    assert.ok(long.endsWith('.pdf'));
  });
  test('6 tailles lisibles en français', () => {
    assert.equal(L.tailleLisible(410 * 1024), '410 Ko');
    assert.equal(L.tailleLisible(1.2 * Mo), '1,2 Mo');
    assert.equal(L.tailleLisible(12), '1 Ko');
    assert.equal(L.tailleLisible(null), '');
    assert.equal(L.tailleLisible(NaN), '');
  });
});

describe('7 trop lourd, trop de pièces', () => {
  test('7 au-delà de 10 Mo : « Envoyer » est gris, la phrase donne le poids ; une pièce retirée le rallume', () => {
    const e = { ...ETAT(), ajoutees: [{ cle: 'x', nom: 'gros-1.pdf', taille: 6.2 * Mo, contenu: 'A' }, { cle: 'y', nom: 'gros-2.pdf', taille: 5 * Mo, contenu: 'B' }] };
    assert.equal(L.raisonEnvoyerGris(e), 'Trop lourd : 12,4 Mo, 10 Mo au plus. Retire une pièce.');
    assert.equal(L.raisonEnvoyerGris({ ...e, ajoutees: [e.ajoutees[1]] }), null);
    assert.equal(L.POIDS_MAX, 10 * Mo);
  });
  test('7 exactement 10 Mo passe ; avec une taille inconnue la phrase dit « au moins »', () => {
    assert.equal(L.bilanPieces([], [{ nom: 'a.pdf', taille: 10 * Mo }]).tropLourd, false);
    assert.equal(L.bilanPieces([{ id: 'f', nom: 'FA', taille: null }], [{ nom: 'a.pdf', taille: 10 * Mo + 1024 * 200 }]).phrase, 'Trop lourd : au moins 10,2 Mo, 10 Mo au plus. Retire une pièce.');
  });
  test('7 plus de 10 pièces : « 10 pièces : c’est le maximum. »', () => {
    const onze = Array.from({ length: 11 }, (_, i) => ({ id: `f${i}`, nom: `FA-${i}`, taille: 1000 }));
    assert.equal(L.raisonEnvoyerGris({ ...ETAT(), proposees: onze }), '10 pièces : c’est le maximum.');
    assert.equal(L.raisonEnvoyerGris({ ...ETAT(), proposees: onze.slice(0, 10) }), null);
  });
});

describe('8 pas de double envoi', () => {
  test('8 le numéro de demande ne change qu’après un échec certain : un refus au code fermé ; une coupure sans code le garde', () => {
    for (const code of L.CODES_DE_REFUS) assert.equal(L.lireRefus(code).certain, true, code);
    assert.equal(L.lireRefus(undefined).certain, false);
    assert.equal(L.lireRefus('code_inconnu').certain, false);
  });
  test('8 réponse perdue : on ne dit pas « pas parti », on dit qu’on ne sait pas, en orange', () => {
    for (const code of [undefined, null, 'code_inconnu']) {
      const r = L.lireRefus(code);
      assert.equal(r.certain, false);
      assert.equal(r.code, 'sans_reponse');
      assert.equal(r.ton, 'attention');
      assert.equal(r.texte, 'On ne sait pas si l’e-mail est parti. Réessaie sans fermer cette fenêtre : il ne partira pas deux fois.');
    }
  });
  test('8 « Renvoyer quand même » : la demande porte l’accord ; sans lui, jamais', () => {
    assert.equal(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: ETAT() }).renvoyer, false);
    assert.equal(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: ETAT(), renvoyer: true }).renvoyer, true);
    assert.equal(L.construireDemande({ usage: 'essai', demandeId: 'd', etat: ETAT(), renvoyer: 'oui' }).renvoyer, false);
  });
  test('8 la question des 10 minutes', () => {
    const r = L.lireReponse({ ok: true, etat: 'a_confirmer', minutes: 3 }, ['commercial@exemple.test']);
    assert.equal(r.sorte, 'a_confirmer');
    assert.equal(r.parti, false);
    assert.equal(r.lignes[0].texte, 'Un e-mail est déjà parti à cette adresse il y a 3 minutes. Renvoyer quand même ?');
    assert.match(L.lireReponse({ etat: 'a_confirmer', minutes: 1 }).lignes[0].texte, /il y a 1 minute\./);
    assert.match(L.lireReponse({ etat: 'a_confirmer', minutes: 0 }).lignes[0].texte, /il y a moins d’une minute/);
  });
});

describe('9 réponse « parti »', () => {
  const maintenant = new Date(2026, 11, 27, 15, 0);
  const partiLe = new Date(2026, 11, 27, 14, 2).toISOString();
  test('9 « ✓ E-mail envoyé à …, aujourd’hui à 14 h 02. » en vert', () => {
    const r = L.lireReponse({ ok: true, etat: 'parti', parti_le: partiLe, refusees: [], metier: 'fait' }, ['commercial@exemple.test'], maintenant);
    assert.deepEqual(r.lignes, [{ ton: 'bon', texte: '✓ E-mail envoyé à commercial@exemple.test, aujourd’hui à 14 h 02.' }]);
    assert.equal(r.parti, true);
    assert.deepEqual(r.recues, ['commercial@exemple.test']);
  });
  test('9 parti sauf pour une adresse : phrase orange, et cette adresse n’est pas proposée en contact', () => {
    const r = L.lireReponse({ etat: 'parti', parti_le: partiLe, refusees: ['x@exemple.test'], metier: 'fait' }, ['commercial@exemple.test', 'x@exemple.test'], maintenant);
    assert.deepEqual(r.lignes, [{ ton: 'attention', texte: '✓ E-mail envoyé. Refusé par le serveur pour : x@exemple.test.' }]);
    assert.deepEqual(r.recues, ['commercial@exemple.test']);
  });
  test('9 un autre jour : la date est écrite ; une date illisible n’invente pas d’heure', () => {
    assert.equal(L.quandFr(new Date(2026, 11, 26, 9, 5).toISOString(), maintenant), 'le 26/12/2026 à 9 h 05');
    assert.equal(L.lireReponse({ etat: 'parti', parti_le: 'n’importe quoi' }, ['a@exemple.test'], maintenant).lignes[0].texte, '✓ E-mail envoyé à a@exemple.test.');
  });
  test('9 l’écran n’écrit jamais « Annuler » à côté d’un e-mail parti', () => {
    assert.ok(!/Annuler/.test(sansCommentaires(lire('js/os/email-brique.js'))));
    assert.ok(!Object.values(L.T).some((v) => typeof v === 'string' && /Annuler/.test(v)));
  });
});

describe('10 échecs', () => {
  test('10 chaque code de refus du contrat a sa phrase, son ton et sa place', () => {
    const attendu = {
      pas_branche: ['limite', null, 'L’envoi depuis l’appli n’est pas branché dans cet espace.'],
      boite_refusee: ['erreur', null, 'La boîte d’envoi refuse la connexion : le mot de passe a peut-être changé. Préviens l’administrateur de ton espace.'],
      boite_injoignable: ['erreur', null, 'La boîte d’envoi ne répond pas. Rien n’est parti : réessaie dans un instant.'],
      envoi_refuse: ['erreur', null, 'Le serveur d’envoi a refusé l’e-mail (adresse inconnue ou pièce trop lourde). Rien n’est parti.'],
      plafond: ['limite', null, 'Le maximum d’e-mails du jour est atteint pour cet espace. Utilise « Copier », ou réessaie demain.'],
      adresse_refusee: ['erreur', 'adresses', null],
      piece_refusee: ['erreur', 'pieces', null],
      trop_lourd: ['erreur', 'pieces', null],
      texte_refuse: ['erreur', 'texte', null],
      usage_refuse: ['erreur', null, null],
      autre: ['erreur', null, 'L’e-mail n’a pas pu partir. Ton texte est gardé : réessaie dans un instant.'],
    };
    assert.deepEqual([...L.CODES_DE_REFUS].sort(), Object.keys(attendu).sort());
    for (const [code, [ton, champ, texte]] of Object.entries(attendu)) {
      const r = L.lireRefus(code);
      assert.equal(r.code, code);
      assert.equal(r.ton, ton, code);
      assert.equal(r.champ, champ, code);
      assert.ok(r.texte.length > 20, code);
      if (texte) assert.equal(r.texte, texte, code);
    }
  });
  test('10 une limite (plafond du jour, pas branché) est grise, jamais rouge ; « Copier » devient le bouton jaune quand l’envoi n’est pas possible d’ici (plafond, boîte refusée, pas branché, usage refusé)', () => {
    assert.deepEqual(L.CODES_DE_REFUS.filter((c) => L.lireRefus(c).ton === 'limite').sort(), ['pas_branche', 'plafond']);
    assert.deepEqual(L.CODES_DE_REFUS.filter((c) => L.lireRefus(c).repli).sort(), ['boite_refusee', 'pas_branche', 'plafond', 'usage_refuse']);
  });
  test('10 « incertain » : phrase orange, on ne dit ni « envoyé » ni « rien n’est parti » ; une réponse incomprise se lit pareil', () => {
    const r = L.lireReponse({ ok: true, etat: 'incertain' }, ['a@exemple.test']);
    assert.deepEqual(r.lignes, [{ ton: 'attention', texte: 'On ne sait pas si l’e-mail est parti. Regarde dans ta boîte si tu as reçu la copie avant de renvoyer.' }]);
    assert.equal(r.parti, false);
    assert.equal(L.lireReponse({ ok: true }, ['a@exemple.test']).sorte, 'incertain');
    assert.equal(L.lireReponse(null, []).sorte, 'incertain');
  });
  test('10 « déjà parti » : une information grise ; geste métier refusé : « ✓ E-mail envoyé. Le contact n’a pas pu être noté… » en orange', () => {
    const partiLe = new Date(2026, 11, 27, 14, 2).toISOString();
    assert.deepEqual(L.lireReponse({ etat: 'deja_parti', parti_le: partiLe }, []).lignes, [{ ton: 'limite', texte: 'Cet e-mail est déjà parti à 14 h 02.' }]);
    assert.deepEqual(L.lireReponse({ etat: 'parti', parti_le: partiLe, refusees: [], metier: 'refuse' }, ['a@exemple.test']).lignes,
      [{ ton: 'attention', texte: '✓ E-mail envoyé. Le contact n’a pas pu être noté : note-le avec « Noter un appel ».' }]);
    assert.equal(L.lireReponse({ etat: 'parti', parti_le: partiLe, refusees: ['x@exemple.test'], metier: 'refuse' }, ['a@exemple.test', 'x@exemple.test']).lignes.length, 2);
  });
});

describe('11 boîte pas branchée', () => {
  test('11 `courriel_etat` : branchée seulement avec une adresse nue ; jamais « Nom <adresse> »', () => {
    assert.deepEqual(L.lireEtat({ ok: true, branche: true, de: 'achats@entreprise-exemple.test', restant_aujourd_hui: 50 }), { branche: true, de: 'achats@entreprise-exemple.test', restant: 50 });
    assert.deepEqual(L.lireEtat({ ok: true, branche: false, de: null, restant_aujourd_hui: null }), { branche: false, de: null, restant: null });
    assert.equal(L.lireEtat({ branche: true, de: 'Achats <achats@entreprise-exemple.test>' }).branche, false);
    assert.equal(L.lireEtat(undefined).branche, false);
  });
  test('11 la phrase du repli est celle du § 8 de la spec', () => {
    assert.equal(L.T.pasBranche, 'L’envoi depuis l’appli n’est pas branché dans cet espace.');
    assert.equal(L.T.indisponible, 'Pas disponible pour l’instant.');
  });
});

describe('12 deux habillages, un seul code', () => {
  test('12 la fenêtre pose la même brique : `ouvrirFenetreEmail` appelle `creerBriqueEmail` et `dialogue` sans bouton à elle', () => {
    const t = sansCommentaires(lire('js/os/email-brique.js'));
    const fenetre = t.slice(t.indexOf('export function ouvrirFenetreEmail'));
    assert.match(fenetre, /creerBriqueEmail\(\{ \.\.\.o, focusAuDepart: true, fermer:/);
    assert.match(fenetre, /boutons: \[\]/);
    assert.match(fenetre, /peutFermer: \(\) => !element\.brique\.occupe\(\)/);
    assert.equal((t.match(/h\('textarea'/g) || []).length, 1, 'un seul champ Message dans le fichier');
  });
  test('12 proposition de contact : la phrase cite l’agence seulement si l’appelant la donne', () => {
    assert.equal(L.phraseGarderContact('achats@exemple.test', { nom: 'MATERIAUX EXEMPLE', agence: 'Ville-Exemple' }), 'Garder achats@exemple.test dans les contacts de MATERIAUX EXEMPLE (agence de Ville-Exemple) ?');
    assert.equal(L.phraseGarderContact('achats@exemple.test', { nom: 'MATERIAUX EXEMPLE' }), 'Garder achats@exemple.test dans les contacts de MATERIAUX EXEMPLE ?');
  });
});

describe('13 la saisie d’adresses est montée dans le socle, l’écran des devis ne change pas', () => {
  test('13 à l’ancien endroit, un renvoi d’une ligne : aucun import des devis n’est réécrit', () => {
    assert.equal(sansCommentaires(lire('js/modules/devis/saisie-adresses.js')).trim(), "export * from '../../os/saisie-adresses.js';");
    assert.equal(sansCommentaires(lire('js/modules/devis/saisie-adresses-logique.js')).trim(), "export * from '../../os/saisie-adresses-logique.js';");
    assert.match(lire('js/modules/devis/email-preparer-ecran.js'), /from '\.\/saisie-adresses\.js'/);
    assert.match(lire('js/modules/devis/editeur-ecran.js'), /from '\.\/saisie-adresses\.js'/);
    assert.equal(Ancien.ajouterPlusieurs, ajouterPlusieurs, 'le renvoi rend les mêmes fonctions');
  });
  test('13 les styles des puces sont dans css/email.css, mot pour mot, et plus dans css/devis.css', () => {
    const email = lire('css/email.css');
    const devis = lire('css/devis.css');
    const REGLES = [
      '.saisie-adresses { display: flex; flex-direction: column; gap: var(--esp-3); min-width: 0; align-self: stretch; }',
      '.bloc-ligne-adresses { display: flex; flex-direction: column; gap: var(--esp-2); min-width: 0; }',
      '.bloc-ligne-adresses[hidden] { display: none; }',
      '.ligne-adresses { display: flex; align-items: flex-start; gap: var(--esp-4); min-width: 0; }',
      '.etiquette-adresses { min-width: 24px; min-height: var(--h-ctrl-petit); display: flex; align-items: center; flex: none; }',
      '.zone-adresses { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--esp-2); padding: var(--esp-1) var(--esp-3); border: 1px solid var(--bordure-champ); border-radius: var(--rayon-petit); background: var(--panneau2); }',
      '.zone-adresses:focus-within { border-color: var(--accent-trait); }',
      '.puces-adresses { display: contents; list-style: none; margin: 0; padding: 0; }',
      '.puce-adresse { display: inline-flex; align-items: center; gap: var(--esp-1); max-width: 100%; padding: 0 var(--esp-1) 0 var(--esp-4); min-height: var(--h-ctrl-petit); border: 1px solid var(--bordure); border-radius: 999px; background: var(--panneau2); }',
      '.puce-adresse span { overflow-wrap: anywhere; min-width: 0; }',
      '.puce-adresse-croix { min-height: var(--h-ctrl-petit); min-width: var(--h-ctrl-petit); }',
      // Le même nom sert à l'adresse postale des fiches : la règle s'écrit sous `.zone-adresses`, avec les mêmes déclarations.
      '.zone-adresses .champ-adresse { flex: 1 1 140px; min-width: 120px; min-height: var(--h-ctrl-petit); border: 0; outline: 0; background: transparent; color: var(--texte); font-family: inherit; padding: 0; }',
      '.zone-adresses .champ-adresse[hidden] { display: none; }',
      '.lien-cc { flex: none; min-height: var(--h-ctrl-petit); min-width: var(--h-ctrl-petit); border: 0; background: transparent; color: var(--texte2); font-family: inherit; font-size: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }',
      '.lien-cc:hover, .lien-cc:focus-visible { color: inherit; }',
      '.lien-cc[hidden] { display: none; }',
      '@media (max-width: 767px), (pointer: coarse) { .puce-adresse, .puce-adresse-croix, .lien-cc, .zone-adresses .champ-adresse, .etiquette-adresses { min-height: 44px; } .puce-adresse-croix, .lien-cc { min-width: 44px; } }',
    ];
    for (const r of REGLES) assert.ok(email.includes(`\n${r}\n`), r);
    assert.ok(!/saisie-adresses|ligne-adresses|etiquette-adresses|zone-adresses|puces?-adresses?|champ-adresse|lien-cc|plafond-adresses/.test(devis), 'plus aucune règle des puces dans devis.css');
    // Le gris de la phrase de plafond : celui de `.texte-discret` des devis, porté par la règle elle-même (un espace sans Devis n'a pas cette classe).
    assert.ok(email.includes('\n.plafond-adresses { margin: 0; color: var(--texte2); font-size: var(--fs-menu); }\n'));
    assert.ok(devis.includes('.texte-discret { margin: 0; color: var(--texte2); font-size: var(--fs-menu); }'), '`.texte-discret` reste dans devis.css');
    assert.ok(!/(^|[\s,}])\.champ-adresse\b/m.test(email.replace(/\.zone-adresses \.champ-adresse/g, '')), '`.champ-adresse` seul n’est jamais visé : l’adresse postale des fiches n’est pas touchée');
  });
  test('13 la feuille est posée par la saisie d’adresses ET par le module Devis au montage : pas de premier affichage sans style, pas de doublon', () => {
    const saisie = lire('js/os/saisie-adresses.js');
    assert.match(saisie, /poserFeuilleEmail\(\)/);
    // Les deux passent par la brique commune `chargerFeuille` (test anti-copie), avec le même repère : jamais de doublon.
    const pose = /chargerFeuille\('email', \{ repere: 'feuille-email' \}\)/;
    assert.match(saisie, pose);
    assert.match(saisie, /import \{ chargerFeuille \} from '\.\/outils-ecran\.js'/);
    const devis = lire('js/modules/devis/index.js');
    // Le module Devis garde son chargeur à lui (il démarre avec l'appli : aucun fichier de plus au démarrage), avec le même repère.
    assert.match(devis, /link\[data-feuille-email\]/);
    assert.match(devis, /new URL\('\.\.\/\.\.\/\.\.\/css\/email\.css', import\.meta\.url\)/);
    const outils = lire('js/os/outils-ecran.js');
    assert.match(outils, /link\[data-\$\{repere\}\]/);
    assert.match(outils, /new URL\(`\.\.\/\.\.\/css\/\$\{nom\}\.css`, import\.meta\.url\)/);
    assert.match(lire('js/os/email-brique.js'), /import \{ saisieAdresses, poserFeuilleEmail \} from '\.\/saisie-adresses\.js'/);
  });
  test('13 les fichiers de l’ancien endroit existent toujours (rien n’est supprimé)', () => {
    for (const f of ['js/modules/devis/saisie-adresses.js', 'js/modules/devis/saisie-adresses-logique.js', 'js/os/saisie-adresses.js', 'js/os/saisie-adresses-logique.js', 'css/email.css']) assert.ok(existsSync(join(racine, f)), f);
  });
});
