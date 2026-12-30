// Module Trésorerie, PR 7 : LE fabricant du fichier Excel (functions/src/base/tresorerie-excel.js). Aucune base, aucun réseau, aucune horloge. Le fichier produit est ROUVERT avec le lecteur de classeur
// du Prévisionnel (functions/src/excel-commun/classeur.js + feuille.js) : on lit les valeurs, pas le texte du fabricant. Données INVENTÉES (« Société A », 100 / 1 000 €), « aujourd'hui » = 15/12/2026.
// Préfixe T-PR7.X : le fichier (la porte est T-PR7.P, l'écran T-PR7.n).
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync } from 'node:fs';
import { ouvrirClasseur } from '../functions/src/excel-commun/classeur.js';
import { lireZip } from '../functions/src/excel-commun/zip-classeur.js';
import { decoderEntites } from '../functions/src/excel-commun/xml.js';
import { colVersNum } from '../functions/src/excel-commun/formules.js';
import { cellule } from '../functions/src/excel-commun/feuille.js';
import { construireTableau, construireTousLesMois } from '../functions/src/base/tresorerie-onglets.js';
import { construirePrevision } from '../functions/src/base/tresorerie-prevision.js';
import { enCentimes } from '../functions/src/base/tresorerie-base.js';
import {
  fabriquerClasseurTresorerie, texteSur, nomFichierExcel, MOT_ETAT, LIBELLES_MOYENS, BULLES, COLONNES, TEXTES, etiquetteLue, mentionEtat, NOM_ONGLET_PREVISION,
} from '../functions/src/base/tresorerie-excel.js';
import { phraseEcartPaye } from '../functions/src/base/tresorerie-excel.js';
import * as ecran from '../js/modules/tresorerie/logique.js';
import { TEXTES_PREVISION, BULLES_PREVISION } from '../js/modules/tresorerie/logique-prevision.js';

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
/** Un jeu qui contient un peu de tout (voir le dessin 1) : impayée de septembre, urgente, cotisation, TVA, cliente, délégation, payée, sans date ni montant, payée en retard. */
const JEU = () => [
  ligne({ nom: 'Société A', numero: 'FA-101', date_echeance: '2026-09-30', date_saisie: '2026-09-30' }),
  ligne({ nom: 'Société B', numero: 'FA-202', date_echeance: '2026-12-20', urgent: true, montant_signe: -100000 }),
  ligne({ nom: 'Société C', numero: 'COT-12', famille: 'cotisations', date_echeance: '2026-12-25', moyen: 'prelevement' }),
  ligne({ nom: 'Société D', numero: 'TVA-11', famille: 'tva', date_echeance: '2026-12-26', moyen: 'prelevement' }),
  ligne({ nom: 'Société E', sens: 'client', numero: 'FC-77', montant_signe: 100000, date_echeance: '2026-12-27' }),
  ligne({ nom: 'Société F', numero: 'FA-303', delegation: true, date_echeance: '2026-12-28' }),
  ligne({ nom: 'Société G', numero: 'FA-404', date_echeance: '2026-12-02', regle_le: '2026-12-03' }),
  ligne({ nom: 'Société H', numero: null, date_piece: null, date_echeance: null, date_saisie: null, montant_signe: null, moyen: null }),
  ligne({ nom: 'Société A', numero: 'FA-505', date_echeance: '2026-09-15', regle_le: '2026-12-05', moyen: 'cheque' }),
  ligne({ nom: 'Société I', numero: 'FA-606', a_confirmer: true, date_echeance: '2027-02-10' }),
];
const SAISIE = { montant: 10000000, date: '2026-12-08', saisi_jour: '2026-12-08' };
const centimes = (c) => (c === null ? null : `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`);
function previsionDe(lignes, { saisie = SAISIE, prevLignes = [] } = {}) {
  const resume = saisie ? {
    solde_saisi: centimes(saisie.montant), date_solde: saisie.date, saisi_jour: saisie.saisi_jour, paye_depuis: '100.00', recu_depuis: '50.00', solde_calcule: '99950.00', a_payer_fin_mois: '2000.00', nb_sans_date: 1,
    a_recevoir_fin_mois: '1000.00', dont_en_retard: '200.00', va_rester: '98950.00', fin_mois: '2026-12-31',
  } : { solde_saisi: null, date_solde: null, saisi_jour: null, paye_depuis: null, recu_depuis: null, solde_calcule: null, a_payer_fin_mois: '2000.00', nb_sans_date: 1, a_recevoir_fin_mois: '1000.00', dont_en_retard: '0.00', va_rester: null, fin_mois: '2026-12-31' };
  const semaines = saisie ? [
    { rang: 0, debut: '2026-12-14', fin: '2026-12-20', a_payer: '1000.00', a_recevoir: '0.00', solde_fin: '98950.00' },
    { rang: 1, debut: '2026-12-21', fin: '2026-12-27', a_payer: '120000.00', a_recevoir: '0.00', solde_fin: '-21050.00' },
  ] : [];
  return construirePrevision({ aujourdhui: AUJ, resume, semaines, lignes: prevLignes }, enCentimes);
}

// ————— Le lecteur : ce que contient le fichier, case par case —————
function ouvrir(octets) {
  const cl = ouvrirClasseur(octets);
  const feuille = (nom) => {
    const f = cl.feuilles.find((x) => x.nom === nom);
    assert.ok(f, `onglet « ${nom} » absent (présents : ${cl.feuilles.map((x) => x.nom).join(', ')})`);
    const modele = cl.modeleDe(f);
    const brut = cl.texte(f.chemin);
    const lire = (ref) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const c = cellule(modele, colVersNum(m[1]), Number(m[2]));
      if (!c) return null;
      if (c.f) return { formule: c.f.texte };
      if (c.t === 'inlineStr') return { texte: decoderEntites(/<t[^>]*>([\s\S]*?)<\/t>/.exec(c.is ?? '')?.[1] ?? '') };
      if (c.v === null) return null;
      return { nombre: c.v, brut: c };
    };
    const ligneDe = (numero) => 'ABCDEFGHIJ'.split('').map((l) => lire(`${l}${numero}`));
    const texte = (ref) => lire(ref)?.texte ?? null;
    const nombre = (ref) => { const x = lire(ref); return x && x.nombre !== undefined ? Number(x.nombre) : null; };
    const derniere = Number(/<dimension ref="A1:[A-Z]+(\d+)"/.exec(brut)?.[1] ?? 0);
    return { lire, ligneDe, texte, nombre, derniere, brut };
  };
  return { cl, noms: cl.feuilles.map((f) => f.nom), feuille };
}
/** Un numéro de série Excel → « AAAA-MM-JJ ». */
const jourDeSerie = (s) => new Date(Date.UTC(1899, 11, 30) + Number(s) * 86_400_000).toISOString().slice(0, 10);
const fichier = (lignes = JEU(), options = {}) => fabriquerClasseurTresorerie({ lignes, prevision: previsionDe(lignes, options), aujourdhui: options.aujourdhui ?? AUJ });
const EN_TETE = 4;   // la ligne des colonnes
/** Le numéro de la ligne d'un onglet dont la colonne B (n° de facture) vaut `texte`. */
const rangDe = (feuille, texte) => { for (let r = EN_TETE + 1; r <= feuille.derniere; r += 1) if (feuille.texte(`B${r}`) === texte) return r; throw new Error(`ligne « ${texte} » introuvable`); };

describe('T-PR7.X1 les onglets', () => {
  test('T-PR7.X1 un onglet par mois de janvier de l\'année en cours au mois de la dernière échéance, puis « Prévision »', () => {
    const f = fichier();
    const x = ouvrir(f.octets);
    assert.deepEqual(x.noms, ['Janvier 2026', 'Février 2026', 'Mars 2026', 'Avril 2026', 'Mai 2026', 'Juin 2026', 'Juillet 2026', 'Août 2026', 'Septembre 2026', 'Octobre 2026', 'Novembre 2026', 'Décembre 2026', 'Janvier 2027', 'Février 2027', NOM_ONGLET_PREVISION]);
    assert.deepEqual(f.onglets, x.noms);
    assert.equal(f.mois, 14);
    assert.equal(f.nom, '2026-12-15 tresorerie.xlsx');
    assert.equal(nomFichierExcel('2027-01-02'), '2027-01-02 tresorerie.xlsx');
  });
  test('T-PR7.X1 au moins le mois en cours ; en 2027 les onglets de 2026 ne sont plus dans le fichier', () => {
    const vide = fabriquerClasseurTresorerie({ lignes: [], prevision: previsionDe([]), aujourdhui: AUJ });
    assert.deepEqual(ouvrir(vide.octets).noms.at(-2), 'Décembre 2026');
    const en2027 = fabriquerClasseurTresorerie({ lignes: [ligne({ date_echeance: '2027-03-10' })], prevision: previsionDe([]), aujourdhui: '2027-01-05' });
    assert.deepEqual(ouvrir(en2027.octets).noms, ['Janvier 2027', 'Février 2027', 'Mars 2027', NOM_ONGLET_PREVISION]);
  });
  test('T-PR7.X1 les noms d\'onglets : 31 caractères au plus, sans caractère interdit, uniques', () => {
    const { noms } = ouvrir(fichier().octets);
    for (const nom of noms) { assert.ok(nom.length <= 31, nom); assert.ok(!/[[\]:*?/\\]/.test(nom), nom); }
    assert.equal(new Set(noms.map((x) => x.toLowerCase())).size, noms.length);
  });
  test('T-PR7.X1 l\'onglet ouvert est le mois en cours', () => {
    const f = fichier();
    const wb = ouvrir(f.octets).cl.texte('xl/workbook.xml');
    assert.match(wb, /activeTab="11"/);
  });
});

describe('T-PR7.X2 des valeurs, pas de formules', () => {
  test('T-PR7.X2 aucune balise <f> dans aucune feuille ; montants et dates sont de vrais nombres', () => {
    const f = fichier();
    const zip = lireZip(f.octets);
    for (const e of zip.entrees.filter((x) => x.nom.startsWith('xl/worksheets/'))) assert.ok(!/<f[\s>/]/.test(zip.lire(e.nom).toString('utf8')), `${e.nom} contient une formule`);
    const dec = ouvrir(f.octets).feuille('Décembre 2026');
    const r = rangDe(dec, 'FA-404');
    const montant = dec.lire(`E${r}`);
    assert.ok(montant && montant.nombre !== undefined, 'le montant est un nombre');
    assert.equal(jourDeSerie(dec.nombre(`F${r}`)), '2026-12-02');   // date d'échéance : une vraie date
    assert.equal(jourDeSerie(dec.nombre(`H${r}`)), '2026-12-03');   // réglé le : une vraie date
  });
  test('T-PR7.X2 les montants sont exacts au centime (aucune virgule flottante)', () => {
    const lignes = [ligne({ montant_signe: -1234567, date_echeance: '2026-12-20' }), ligne({ montant_signe: 1, date_echeance: '2026-12-21', sens: 'client' }), ligne({ montant_signe: -5, date_echeance: '2026-12-22' })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    const valeurs = [5, 6, 7].map((r) => dec.lire(`E${r}`).nombre).sort();
    assert.deepEqual(valeurs, ['-12345.67', '-0.05', '0.01'].sort());
  });
});

describe('T-PR7.X3 cohérence avec le tableau', () => {
  test('T-PR7.X3 pour chaque mois : mêmes lignes dans le même ordre, mêmes états, mêmes montants, mêmes totaux que `construireTableau`', () => {
    const lignes = JEU();
    const f = fichier(lignes);
    const x = ouvrir(f.octets);
    const tous = construireTousLesMois(lignes, { aujourdhui: AUJ });
    for (const m of tous.mois.filter((o) => o.mois >= '2026-01')) {
      const tableau = construireTableau(lignes, { aujourdhui: AUJ, mois: m.mois });
      assert.deepEqual(m.lignes, tableau.lignes, `lignes du ${m.mois}`);
      assert.deepEqual(m.totaux, tableau.totaux, `totaux du ${m.mois}`);
      const feuille = x.feuille(`${['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'][Number(m.mois.slice(5)) - 1]} ${m.mois.slice(0, 4)}`);
      tableau.lignes.forEach((l, k) => {
        const r = EN_TETE + 1 + k;
        assert.equal(feuille.texte(`G${r}`), MOT_ETAT[l.etat], `état, ${m.mois} ligne ${k}`);
        assert.equal(feuille.texte(`B${r}`) ?? '–', l.numero === null ? '–' : texteSur(l.numero), `numéro, ${m.mois} ligne ${k}`);
        assert.equal(l.montant === null ? feuille.texte(`E${r}`) : feuille.lire(`E${r}`).nombre, l.montant === null ? '–' : centimes(l.montant), `montant, ${m.mois} ligne ${k}`);
        assert.equal(feuille.texte(`A${r}`) ?? '–', l.nom === null ? '–' : texteSur(l.nom));
      });
      const apres = EN_TETE + Math.max(tableau.lignes.length, 1) + 2;   // une ligne vide, puis les trois totaux
      const valeur = (r) => Math.round(feuille.nombre(`E${r}`) * 100);
      assert.equal(feuille.texte(`A${apres}`), TEXTES.aPayer);
      assert.equal(valeur(apres), tableau.totaux.a_payer, `à payer ${m.mois}`);
      assert.equal(valeur(apres + 1), tableau.totaux.a_recevoir, `à recevoir ${m.mois}`);
      assert.equal(valeur(apres + 2), tableau.totaux.delegation, `délégation ${m.mois}`);
    }
  });
  test('T-PR7.X3 la ligne « Délégation » du fichier est NETTE : un avoir se retire, une ligne client marquée délégation ne compte pas (16/12/2026)', () => {
    // Données inventées : facture fournisseur 1 000 € + avoir fournisseur 300 € + facture client 500 € marquée délégation, toutes en délégation en décembre.
    const lignes = [ligne({ numero: 'D-1', delegation: true, montant_signe: -100000 }), ligne({ numero: 'D-2', delegation: true, avoir: true, montant_signe: 30000 }),
      ligne({ numero: 'D-3', nom: 'Client B', sens: 'client', delegation: true, montant_signe: 50000 })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    let r = null;
    for (let k = EN_TETE + 1; k <= dec.derniere; k += 1) if (dec.texte(`A${k}`) === TEXTES.delegation) r = k;
    assert.ok(r, 'la ligne « Délégation » existe');
    assert.equal(Math.round(dec.nombre(`E${r}`) * 100), 70000, '1 000 € − 300 € = 700 € (la ligne client n\'y est pas)');
    const seulAvoir = ouvrir(fichier([ligne({ numero: 'D-4', delegation: true, avoir: true, montant_signe: 30000 })]).octets).feuille('Décembre 2026');
    let r2 = null;
    for (let k = EN_TETE + 1; k <= seulAvoir.derniere; k += 1) if (seulAvoir.texte(`A${k}`) === TEXTES.delegation) r2 = k;
    assert.equal(Math.round(seulAvoir.nombre(`E${r2}`) * 100), -30000, 'un avoir seul : − 300 €, montré tel quel');
  });
  test('T-PR7.X3 une facture impayée de septembre se voit de septembre à décembre, jamais en janvier', () => {
    const x = ouvrir(fichier().octets);
    const a = (nom) => { const f = x.feuille(nom); const lignes = []; for (let r = EN_TETE + 1; r <= f.derniere; r += 1) lignes.push(f.texte(`B${r}`)); return lignes; };
    for (const mois of ['Septembre 2026', 'Octobre 2026', 'Novembre 2026', 'Décembre 2026']) assert.ok(a(mois).includes('FA-101'), mois);
    assert.ok(!a('Janvier 2026').includes('FA-101'));
    assert.ok(!a('Août 2026').includes('FA-101'));
  });
  test('T-PR7.X3 une ligne payée en retard est visible dans le mois de son échéance ET dans celui de son paiement, avec sa mention', () => {
    const x = ouvrir(fichier().octets);
    const trouver = (nom) => { const f = x.feuille(nom); for (let r = EN_TETE + 1; r <= f.derniere; r += 1) if (f.texte(`B${r}`) === 'FA-505') return { f, r }; return null; };
    const sept = trouver('Septembre 2026');
    const dec = trouver('Décembre 2026');
    assert.ok(sept && dec);
    assert.equal(sept.f.texte(`G${sept.r}`), 'PAYÉ');
    assert.match(sept.f.texte(`J${sept.r}`), /payée en déc\./);
    assert.equal(jourDeSerie(dec.f.nombre(`H${dec.r}`)), '2026-12-05');
  });
});

describe('T-PR7.X4 les colonnes et les couleurs du tableau', () => {
  test('T-PR7.X4 les colonnes du tableau dans l\'ordre, puis REMARQUE ; la société sur chaque ligne', () => {
    // 16/12/2026 : « RÉGLÉ PAR » partout (décision 5 du look façon Excel) : l'écran ET le fichier Excel fabriqué par le serveur (l'écart déclaré par la PR du look est corrigé).
    assert.deepEqual(COLONNES.slice(0, 9), Object.values(ecran.TEXTES.colonnes).slice(0, 9));
    assert.equal(ecran.TEXTES.colonnes.par, 'RÉGLÉ PAR');
    assert.equal(COLONNES[2], 'NOTE');
    assert.equal(COLONNES[8], 'RÉGLÉ PAR');
    const dec = ouvrir(fichier().octets).feuille('Décembre 2026');
    assert.deepEqual(dec.ligneDe(EN_TETE).map((c) => c?.texte), COLONNES);
    const noms = []; for (let r = EN_TETE + 1; r <= EN_TETE + 12; r += 1) { const t = dec.texte(`A${r}`); if (t) noms.push(t); }
    assert.equal(noms.filter((t) => t === 'Société A').length, 2, 'le nom est écrit sur chaque ligne de la société (filtre et tri d\'Excel)');
  });
  test('T-PR7.X4 une fonction « filtre automatique » couvre l\'en-tête et les lignes', () => {
    const dec = ouvrir(fichier().octets).feuille('Décembre 2026');
    assert.match(dec.brut, /<autoFilter ref="A4:J\d+"\/>/);
  });
  test('T-PR7.X4 les fonds : impayé gris, payé bleu, client vert, délégation bleu soutenu ; l\'impayé est en italique', () => {
    const x = ouvrir(fichier().octets);
    const dec = x.feuille('Décembre 2026');
    const styles = x.cl.texte('xl/styles.xml');
    const fonds = [...styles.match(/<fills[\s\S]*<\/fills>/)[0].matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map((m) => /fgColor rgb="(\w+)"/.exec(m[1])?.[1] ?? null);
    const cellXfs = styles.match(/<cellXfs[\s\S]*<\/cellXfs>/)[0];
    const xfs = [...cellXfs.matchAll(/<xf numFmtId="\d+" fontId="(\d+)" fillId="(\d+)"/g)].map((m) => ({ police: Number(m[1]), fond: fonds[Number(m[2])] }));
    const fondDe = (numero) => xfs[Number(new RegExp(`<c r="G${rangDe(dec, numero)}" s="(\\d+)"`).exec(dec.brut)[1])];
    assert.equal(fondDe('FA-101').fond, 'FFD9D9D9');   // impayé : gris
    assert.equal(fondDe('FA-404').fond, 'FFD0E2F3');   // payé : bleu
    assert.equal(fondDe('FC-77').fond, 'FFD9EAD3');    // client : vert
    assert.equal(fondDe('FA-303').fond, 'FF9FC5E8');   // délégation : bleu soutenu
    assert.equal(fondDe('FA-202').fond, null);         // à payer : blanc
    assert.notEqual(fondDe('FA-101').police, fondDe('FA-202').police, 'l\'impayé n\'a pas la police des autres lignes (italique)');
  });
});

describe('T-PR7.X5 donnée manquante : « – » et la raison', () => {
  test('T-PR7.X5 une ligne sans date, sans numéro, sans date de facture, sans montant ni moyen reste là : « – » dans la case, la raison en REMARQUE', () => {
    const dec = ouvrir(fichier().octets).feuille('Décembre 2026');
    let r = null;
    for (let k = EN_TETE + 1; k <= dec.derniere; k += 1) if (dec.texte(`A${k}`) === 'Société H') r = k;
    assert.ok(r, 'la ligne sans données existe');
    assert.equal(dec.texte(`C${r}`) ?? '', '', 'sans note : la case NOTE reste vide');
    for (const c of ['B', 'D', 'E', 'F', 'I']) assert.equal(dec.texte(`${c}${r}`), '–', `case ${c}`);
    const remarque = dec.texte(`J${r}`);
    for (const t of [BULLES.numero, BULLES.date, BULLES.montant, BULLES.echeance, BULLES.moyen]) assert.ok(remarque.includes(t), t);
  });
  test('T-PR7.X5 les mots sont ceux de l\'écran (états, moyens, bulles, étiquettes)', () => {
    assert.deepEqual(MOT_ETAT, ecran.MOT_ETAT);
    for (const [valeur, libelle] of Object.entries(LIBELLES_MOYENS)) assert.equal(ecran.libelleMoyen(valeur), libelle);
    for (const cle of Object.keys(BULLES)) assert.equal(BULLES[cle], ecran.BULLES[cle], cle);
    assert.equal(TEXTES.aucuneFacture, ecran.TEXTES.aucuneFacture);
    for (const e of [{ type: 'retard', jours: 5 }, { type: 'retard', jours: 1 }, { type: 'traite', jours: 12 }, { type: 'traite', jours: 12, recevoir: true }, { type: 'traite', jours: 0 }, { type: 'a_venir', jours: 4 }, { type: 'a_venir', jours: 0 }, { type: 'a_venir', jours: 30 }, { type: 'a_venir', jours: 1 }]) {
      assert.equal(etiquetteLue(e), ecran.etiquetteEcheance(e).lu, JSON.stringify(e));
    }
    for (const l of [{ etat: 'paye', paye_en: '2026-12' }, { etat: 'recu', paye_en: '2026-12' }, { etat: 'delegation_reglee', regle_le: '2026-09-30' }, { etat: 'a_payer', paye_en: null }, { etat: 'delegation_reglee', regle_le: null }]) {
      assert.equal(mentionEtat(l), ecran.mentionEtat(l), JSON.stringify(l));
    }
  });
  test('T-PR7.X5 les mots de l\'onglet « Prévision » et des totaux sont ceux de l\'écran (TEXTES_PREVISION, BULLES_PREVISION, totaux du tableau)', () => {
    assert.equal(TEXTES.aPayer, ecran.TEXTES.totalPayer);
    assert.equal(TEXTES.aRecevoir, ecran.TEXTES.totalRecevoir);
    assert.equal(TEXTES.delegation, ecran.VUE_DELEGATION.libelle);
    assert.equal(TEXTES.aucunSolde, BULLES_PREVISION.aucunSolde);
    const prev = ouvrir(fichier().octets).feuille(NOM_ONGLET_PREVISION);
    assert.ok(prev.texte('A5').startsWith(TEXTES_PREVISION.soldeBanque), prev.texte('A5'));
    assert.equal(prev.texte('A6'), TEXTES_PREVISION.paye);
    assert.equal(prev.texte('A7'), TEXTES_PREVISION.recu);
    assert.equal(prev.texte('A8'), TEXTES_PREVISION.soldeCalcule);
    assert.equal(prev.texte('A9'), TEXTES_PREVISION.aPayer);
    assert.equal(prev.texte('A10'), TEXTES_PREVISION.aRecevoir);
    assert.equal(prev.texte('A11'), TEXTES_PREVISION.vaRester);
    assert.equal(prev.texte('A13'), TEXTES_PREVISION.titreSemaines);
    assert.equal(prev.texte('A15'), TEXTES_PREVISION.aujourdhui);
    assert.equal(prev.texte('A16'), TEXTES_PREVISION.cetteSemaine);
    assert.equal(prev.texte('C8'), TEXTES_PREVISION.calcule);
    const dec = ouvrir(fichier().octets).feuille('Décembre 2026');
    const dernier = dec.derniere;
    assert.deepEqual([dec.texte(`A${dernier - 2}`), dec.texte(`A${dernier - 1}`), dec.texte(`A${dernier}`)], [ecran.TEXTES.totalPayer, ecran.TEXTES.totalRecevoir, ecran.VUE_DELEGATION.libelle]);
  });
  test('T-PR7.X5 une facture des Achats non lue dit « La facture n\'a pas pu être lue »', () => {
    const lignes = [ligne({ origine: 'achats', nom: null, numero: null, date_piece: null, montant_signe: null, date_echeance: '2026-12-20' })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    assert.ok(dec.texte(`J${EN_TETE + 1}`).includes(BULLES.nonLue));
    assert.equal(dec.texte(`A${EN_TETE + 1}`), '–');
  });
  test('T-PR7.X5 le montant à confirmer, la date à vérifier, l\'urgence, les parts et le report sont dits en REMARQUE', () => {
    const lignes = [ligne({ numero: 'U-1', urgent: true, a_confirmer: true, date_echeance: '2026-12-22', nb_parts: 3, rang: 2 }), ligne({ numero: 'R-1', date_echeance: '2026-11-10' })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    const remarques = []; for (let r = EN_TETE + 1; r <= EN_TETE + 3; r += 1) remarques.push(dec.texte(`J${r}`));
    const tout = remarques.join(' | ');
    assert.match(tout, /urgent/); assert.match(tout, /montant à confirmer/); assert.match(tout, /2 sur 3/); assert.match(tout, /reportée d’un mois précédent/); assert.match(tout, /à payer dans 7 jours/); assert.match(tout, /35 jours de retard/);
  });
});

describe('T-PR7.X6 injection de formule et XML', () => {
  test('T-PR7.X6 `texteSur` : un texte qui commence par = + - @ tabulation ou retour chariot est précédé d\'une apostrophe', () => {
    for (const t of ['=1+1', '+33', '-100', '@SOMME(A1)', '\tX', '\rX', '=HYPERLINK("x")']) assert.equal(texteSur(t), `'${t}`, JSON.stringify(t));
    for (const t of ['Société A', '100 €', ' =x', 'a=b', '–']) assert.equal(texteSur(t), t, JSON.stringify(t));
    assert.equal(texteSur(null), '');
    assert.equal(texteSur('a\u0000b\u0008c\u000b'), 'abc', 'les caractères interdits en XML sont retirés');
  });
  test('T-PR7.X6 un nom ou un numéro de facture piégé reste un TEXTE dans le fichier (jamais une formule), et le fichier s\'ouvre', () => {
    const lignes = [ligne({ nom: '=CMD|\' /C calc\'!A0', numero: '+1+1', date_echeance: '2026-12-20' }), ligne({ nom: '@A1', numero: '-2', date_echeance: '2026-12-21' }), ligne({ nom: 'A<b>&"c"', numero: 'N°\u0007', date_echeance: '2026-12-22' })];
    const f = fichier(lignes);
    const dec = ouvrir(f.octets).feuille('Décembre 2026');
    const [r1, r2, r3] = [rangDe(dec, '\'+1+1'), rangDe(dec, '\'-2'), rangDe(dec, 'N°')];
    for (const r of [r1, r2, r3]) for (const c of ['A', 'B']) assert.ok(dec.lire(`${c}${r}`).texte !== undefined && !dec.lire(`${c}${r}`).formule, `${c}${r} est un texte`);
    assert.equal(dec.texte(`A${r1}`), '\'=CMD|\' /C calc\'!A0');
    assert.equal(dec.texte(`A${r2}`), '\'@A1');
    assert.equal(dec.texte(`A${r3}`), 'A<b>&"c"');
    const zip = lireZip(f.octets);
    for (const e of zip.entrees) assert.ok(!/=\s*cmd/i.test(zip.lire(e.nom).toString('utf8').replace(/<is><t[^>]*>[^<]*<\/t><\/is>/g, '')), 'aucune formule hors des textes');
  });
  test('T-PR7.X6 aucun nom de société n\'entre dans un nom d\'onglet', () => {
    const { noms } = ouvrir(fichier([ligne({ nom: 'Société [A]:*?/\\' })]).octets);
    assert.ok(noms.every((x) => /^(\p{L}+ \d{4}|Solde à venir)$/u.test(x)), noms.join(', '));
  });
});

describe('T-PR7.X7 l\'onglet « Prévision »', () => {
  test('T-PR7.X7 les mêmes chiffres que la prévision de l\'écran (signes : payé et à payer en moins, reçu et à recevoir en plus)', () => {
    const lignes = JEU();
    const p = previsionDe(lignes);
    const prev = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: p, aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    const v = (r) => Math.round(prev.nombre(`B${r}`) * 100);
    assert.equal(prev.texte('A5'), 'Solde lu à la banque, le 08/12/26');
    assert.equal(v(5), p.saisie.montant);
    assert.equal(v(6), -p.paye_depuis);
    assert.equal(v(7), p.recu_depuis);
    assert.equal(v(8), p.solde_calcule);
    assert.equal(v(9), -p.a_payer_fin_mois);
    assert.equal(v(10), p.a_recevoir_fin_mois);
    assert.equal(v(11), p.va_rester);
    assert.match(prev.texte('D9'), /dont 1 ligne sans date, comptée à payer/);
    assert.match(prev.texte('D10'), /dont en retard : 200 €/);
    assert.equal(prev.texte('C5'), 'à taper dans l’application');
    assert.equal(prev.texte('C8'), 'calculé');
  });
  test('T-PR7.X7 le compte semaine par semaine : « Aujourd\'hui » puis une ligne par semaine, la phrase « il manquera » quand c\'est négatif', () => {
    const p = previsionDe(JEU());
    const prev = ouvrir(fabriquerClasseurTresorerie({ lignes: JEU(), prevision: p, aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    assert.equal(prev.texte('A13'), 'Le compte semaine par semaine');
    assert.equal(prev.texte('A15'), 'Aujourd’hui');
    assert.equal(Math.round(prev.nombre('F15') * 100), p.solde_calcule);
    assert.equal(prev.texte('A16'), 'Cette semaine');
    assert.equal(Math.round(prev.nombre('F16') * 100), p.semaines[0].solde_fin);
    assert.equal(prev.texte('A17'), 'Sem. du 21/12');
    assert.equal(Math.round(prev.nombre('F17') * 100), -2105000);
    assert.equal(Math.round(prev.nombre('D17') * 100), -12000000);
    assert.equal(prev.texte('G17'), 'il manquera 21 050 €');
    assert.equal(prev.texte('G16'), null);
    assert.equal(jourDeSerie(prev.nombre('B17')), '2026-12-21');
  });
  test('T-PR7.X7 sans solde saisi : « – » et la phrase « Tape le solde lu à la banque. », aucune semaine ; « à payer » et « à recevoir » restent calculés', () => {
    const lignes = JEU();
    const prev = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: previsionDe(lignes, { saisie: null }), aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    for (const r of [5, 6, 7, 8, 11]) { assert.equal(prev.texte(`B${r}`), '–', `ligne ${r}`); assert.equal(prev.texte(`D${r}`), TEXTES.aucunSolde); }
    assert.equal(prev.texte('A5'), 'Solde lu à la banque');
    assert.equal(Math.round(prev.nombre('B9') * 100), -200000);
    assert.equal(Math.round(prev.nombre('B10') * 100), 100000);
    assert.equal(prev.texte('A14'), '–');
    assert.equal(prev.texte('B14'), TEXTES.aucunSolde);
    assert.equal(prev.texte('A15'), null);
    assert.equal(prev.texte('A16'), null);
  });
});

describe('T-PR7.X7 accords et raisons de l\'onglet « Prévision »', () => {
  const clienteSansDate = (n) => ({ echeance_id: `c${n}`, nom: `Société E${n}`, numero: `FC-${n}`, montant_signe: '100.00', date_echeance: null, est_regle: false, delegation: false, urgent: false, a_confirmer: false, depuis_saisie: false });
  test('T-PR7.X7 la remarque « à recevoir sans date » s\'accorde : « 1 ligne … non comptée » puis « 2 lignes … non comptées »', () => {
    for (const [n, attendu] of [[1, '1 ligne à encaisser sans date, non comptée'], [2, '2 lignes à encaisser sans date, non comptées']]) {
      const lignes = JEU();
      const prevLignes = Array.from({ length: n }, (_, k) => clienteSansDate(k));
      const p = previsionDe(lignes, { prevLignes });
      assert.equal(p.nb_a_recevoir_sans_date, n);
      const prev = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: p, aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
      assert.ok(prev.texte('D10').includes(attendu), prev.texte('D10'));
    }
  });
  test('T-PR7.X7 la raison « Tape le solde » n\'est donnée que pour les cinq cases qui dépendent du solde ; une autre case sans valeur dit « Calcul indisponible. »', () => {
    const lignes = JEU();
    const p = { ...previsionDe(lignes), a_payer_fin_mois: null, a_recevoir_fin_mois: null, nb_sans_date: 0, nb_a_recevoir_sans_date: 0, dont_en_retard: 0 };
    const prev = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: p, aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    assert.equal(prev.texte('B9'), '–'); assert.equal(prev.texte('D9'), TEXTES.indisponible);
    assert.equal(prev.texte('B10'), '–'); assert.equal(prev.texte('D10'), TEXTES.indisponible);
    assert.notEqual(TEXTES.indisponible, TEXTES.aucunSolde);
    const sans = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: previsionDe(lignes, { saisie: null }), aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    for (const rang of [5, 6, 7, 8, 11]) assert.equal(sans.texte(`D${rang}`), TEXTES.aucunSolde, `ligne ${rang}`);
  });
  test('T-PR7.X7 une semaine dont un montant manque : « – » dans la case et « Calcul indisponible. » sur SA ligne seulement', () => {
    const lignes = JEU();
    const p = previsionDe(lignes);
    p.semaines[1] = { ...p.semaines[1], a_recevoir: null };
    const prev = ouvrir(fabriquerClasseurTresorerie({ lignes, prevision: p, aujourdhui: AUJ }).octets).feuille(NOM_ONGLET_PREVISION);
    assert.equal(prev.texte('E17'), '–');
    assert.equal(prev.texte('G17'), TEXTES.indisponible);
    assert.equal(prev.texte('G16'), null);
  });
});

describe('T-PR7.X5 valeurs illisibles : jamais une case vide sans raison', () => {
  test('T-PR7.X5 une date illisible ou un moyen inconnu : la valeur brute en texte sûr et « Valeur illisible. » en REMARQUE', () => {
    const lignes = [ligne({ nom: 'Société Z', numero: 'FA-900', date_echeance: '2026-12-20', date_piece: 'hier', moyen: 'troc' })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    const r = rangDe(dec, 'FA-900');
    assert.equal(dec.texte(`D${r}`), 'hier');
    assert.equal(dec.texte(`I${r}`), 'troc');
    assert.match(dec.texte(`J${r}`), /Valeur illisible\./);
  });
  test('T-PR7.X5 une date illisible qui commence par « = » reste un texte (apostrophe) avec sa raison', () => {
    const lignes = [ligne({ nom: 'Société Z', numero: 'FA-901', date_echeance: '2026-12-20', date_piece: '=1+1' })];
    const dec = ouvrir(fichier(lignes).octets).feuille('Décembre 2026');
    const r = rangDe(dec, 'FA-901');
    assert.equal(dec.texte(`D${r}`), '\'=1+1');
    assert.match(dec.texte(`J${r}`), /Valeur illisible\./);
  });
});

describe('T-PR7.X9 limite de lignes et noms', () => {
  test('T-PR7.X9 au-delà de 60 000 lignes placées, la fabrication est refusée AVANT de fabriquer (code trop_de_lignes)', () => {
    const lignes = Array.from({ length: 12 }, (_, k) => ligne({ nom: `S${k}`, numero: `N-${k}`, date_echeance: '2026-12-10' }));
    assert.throws(() => fabriquerClasseurTresorerie({ lignes, prevision: previsionDe(lignes), aujourdhui: AUJ, lignesMax: 5 }), (e) => e.code === 'trop_de_lignes');
    assert.doesNotThrow(() => fabriquerClasseurTresorerie({ lignes, prevision: previsionDe(lignes), aujourdhui: AUJ, lignesMax: 100 }));
  });
  test('T-PR7.X9 le nom d\'onglet est écrit avec `encoderAttribut` (le guillemet est protégé), et le classeur écrit les noms d\'onglet tels que lus', () => {
    const source = readFileSync(new URL('../functions/src/base/tresorerie-excel.js', import.meta.url), 'utf8');
    assert.match(source, /<sheet name="\$\{encoderAttribut\(o\.nom\)\}"/);
    const noms = [...ouvrir(fichier().octets).cl.texte('xl/workbook.xml').matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(noms[0], 'Janvier 2026');
  });
});

describe('T-PR7.X8 cas vides', () => {
  test('T-PR7.X8 aucune ligne du tout : le mois en cours dit « Aucune facture ce mois-ci. », les totaux sont à 0, la Prévision existe, le fichier s\'ouvre', () => {
    const f = fabriquerClasseurTresorerie({ lignes: [], prevision: previsionDe([], { saisie: null }), aujourdhui: AUJ });
    const x = ouvrir(f.octets);
    const dec = x.feuille('Décembre 2026');
    assert.equal(dec.texte(`A${EN_TETE + 1}`), TEXTES.aucuneFacture);
    assert.equal(dec.texte(`A${EN_TETE + 3}`), TEXTES.aPayer);
    assert.equal(Number(dec.lire(`E${EN_TETE + 3}`).nombre), 0);
    assert.ok(!/<autoFilter/.test(dec.brut), 'pas de filtre sur un tableau vide');
    assert.ok(x.noms.includes(NOM_ONGLET_PREVISION));
    assert.equal(x.feuille('Janvier 2026').texte(`A${EN_TETE + 1}`), TEXTES.aucuneFacture);
  });
});

describe('T-PR7.X9 le fabricant est pur et réutilisable', () => {
  test('T-PR7.X9 aucun import de base, de réseau ou d\'horloge ; même entrée = mêmes octets', () => {
    const source = readFileSync(new URL('../functions/src/base/tresorerie-excel.js', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    assert.deepEqual(imports.sort(), ['../excel-commun/xml.js', '../excel-commun/zip-classeur.js', './tresorerie-onglets.js']);
    assert.ok(!/Date\.now|new Date\(\)|process\.env|fetch\(|\.interroger\(/.test(source), 'ni horloge, ni réseau, ni base');
    const a = fichier();
    const b = fichier();
    assert.ok(a.octets.equals(b.octets));
  });
  test('T-PR7.X9 aucune dépendance de plus : functions/package.json garde ses bibliothèques', () => {
    const paquet = JSON.parse(readFileSync(new URL('../functions/package.json', import.meta.url), 'utf8'));
    assert.ok(!Object.keys(paquet.dependencies).some((d) => /xlsx|exceljs|sheetjs|excel/i.test(d)));
  });
  test('T-PR7.X9 le fichier est un zip lisible, de taille raisonnable, avec les pièces d\'un classeur', () => {
    const f = fichier();
    const noms = lireZip(f.octets).entrees.map((e) => e.nom);
    for (const nom of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet15.xml']) assert.ok(noms.includes(nom), nom);
    assert.ok(f.octets.length < 200_000, `${f.octets.length} octets`);
  });
  test('T-PR7.X9 beaucoup de lignes : 5 000 lignes se fabriquent en moins de 20 secondes', () => {
    const lignes = Array.from({ length: 5000 }, (_, k) => ligne({ nom: `Société ${k % 200}`, numero: `N-${k}`, date_echeance: `2026-${String((k % 12) + 1).padStart(2, '0')}-10` }));
    const debut = process.hrtime.bigint();
    const f = fichier(lignes);
    assert.ok(Number(process.hrtime.bigint() - debut) / 1e9 < 20, 'lent');
    assert.ok(f.octets.length > 10_000);
  });
});

describe('T60 (199) le fichier Excel : le montant payé et la remarque', () => {
  test('C18 la ligne payée en écart porte le montant payé et la même phrase que l\'écran', () => {
    const e = { paye: 120000, total: 120000, facture: 110000, ecart: 10000, parts: 1, sens_change: false };
    const l = ligne({ date_echeance: '2026-12-10', regle_le: '2026-12-10', montant_signe: -120000, ecart_paye: e });
    const xlsx = fichier([l]).octets;
    const zip = lireZip(xlsx);
    const textes = zip.entrees.filter((x) => /\.xml$/.test(x.nom)).map((x) => decoderEntites(zip.lire(x.nom).toString('utf8'))).join('\n');
    assert.ok(textes.includes(phraseEcartPaye(e, -120000)), 'la remarque');
    assert.ok(textes.includes('-1200'), 'le montant payé');
  });
});

describe('T60 lot B : le fichier Excel dit « même facture » sur les deux lignes', () => {
  test('B16 la remarque de chaque côté', () => {
    const meme = { role: 'gardee', autre_ligne_id: 'la', payee_le: '2026-12-10', deux_payees: false, report_possible: true, echeance_gardee: '2026-12-20', montant: 10000, moyen: 'cheque' };
    const l = [ligne({ ligne_id: 'lm', date_echeance: '2026-12-20', meme_payee: meme }), ligne({ ligne_id: 'la', date_echeance: '2026-12-10', regle_le: '2026-12-10', meme_payee: { ...meme, role: 'payee', autre_ligne_id: 'lm' } })];
    const zip = lireZip(fichier(l).octets);
    const textes = zip.entrees.filter((x) => /\.xml$/.test(x.nom)).map((x) => decoderEntites(zip.lire(x.nom).toString('utf8'))).join('\n');
    assert.ok(textes.includes('ligne payée le 10/12/2026'), 'sur la ligne gardée');
    assert.ok(textes.includes('ligne à payer le 20/12/2026'), 'sur la ligne payée');
  });
});
