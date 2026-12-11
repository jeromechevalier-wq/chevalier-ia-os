// Prévisionnel PR 1 : écrire les montants d'un mois (critères 1.3, 1.5, 1.6, 1.7, 1.8, 1.11). Aucun appel réseau, aucune base.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fabriquerClasseur, montantDe, casesDe, extraire, retoucher, dec } from './_previsionnel-classeur.js';
import { lireClasseur, ecrireMontants, controlerTotaux, ErreurPrevisionnel } from '../functions/src/previsionnel/index.js';
import { lireZip } from '../functions/src/previsionnel/zip-classeur.js';

const reseau = [];
const fetchOrigine = globalThis.fetch;
before(() => { globalThis.fetch = (...a) => { reseau.push(a[0]); throw new Error('appel réseau interdit'); }; });
after(() => { globalThis.fetch = fetchOrigine; });

const base = fabriquerClasseur();
const SHEET = 'xl/worksheets/sheet1.xml';
const lignesDe = (f) => f.repere.rubriques.flatMap((r) => r.lignes);
// 14 lignes : les 6 des produits et les 8 premières des achats ; montant de chaque ligne = 200 € + 1 € par ligne
const QUATORZE = lignesDe(base).slice(0, 14).map((ligne, i) => ({ ligne, montant: 20000 + 100 * i }));

describe('Prévisionnel PR 1 : écriture des montants', () => {
  test('1.3 écrire 14 montants dans la colonne d\'avril ne change rien d\'autre (comparaison cellule par cellule)', () => {
    const r = ecrireMontants(base.octets, 4, QUATORZE);
    assert.equal(r.ecrites.length, 14); assert.deepEqual(r.refusees, []); assert.ok(r.octets);
    const avant = casesDe(extraire(base.octets).get(SHEET)), apres = casesDe(extraire(r.octets).get(SHEET));
    assert.deepEqual([...apres.keys()], [...avant.keys()], 'mêmes cases, dans le même ordre');
    const cibles = new Map(QUATORZE.map((q) => ['F' + q.ligne, q.montant]));
    let formulesVues = 0;
    for (const [ref, a] of avant) {
      const b = apres.get(ref);
      if (cibles.has(ref)) { // la case écrite : même style, plus de type texte, la valeur en euros décimaux
        assert.equal(b.s, a.s, `${ref} garde son style`); assert.equal(b.t, null); assert.equal(b.f, null);
        assert.equal(b.v, dec(cibles.get(ref)), `${ref} contient le montant`);
      } else if (a.f !== null) { // une formule : le texte et le partage sont identiques ; seule sa valeur gardée peut changer
        formulesVues++;
        assert.equal(b.f, a.f, `${ref} : formule`); assert.deepEqual(b.fa, a.fa, `${ref} : formule partagée`); assert.equal(b.s, a.s);
      } else assert.equal(b.brut, a.brut, `${ref} : case sans formule inchangée`);
    }
    assert.ok(formulesVues > 250);
    // Les valeurs gardées des totaux ont été recalculées : titre des produits (6 lignes) et des achats (8 lignes écrites), colonne « Total », et l'autre onglet
    const somme = (lignes) => QUATORZE.filter((q) => lignes.includes(q.ligne)).reduce((s, q) => s + q.montant, 0);
    const [prod, ach] = base.repere.rubriques;
    assert.equal(apres.get('F4').v, dec(somme(prod.lignes)));
    assert.equal(apres.get('F12').v, dec(somme(ach.lignes)));
    assert.equal(apres.get('O4').v, dec(base.valeurs.get('O4') + somme(prod.lignes)));
    assert.equal(apres.get('F' + base.repere.ligneTotal).v, dec(somme(ach.lignes)));
    const syn = casesDe(extraire(r.octets).get('xl/worksheets/sheet2.xml')), synAvant = casesDe(extraire(base.octets).get('xl/worksheets/sheet2.xml'));
    assert.equal(syn.get('B2').v, dec(base.valeurs.get('O4') + somme(prod.lignes)));
    assert.equal(syn.get('B5').v, synAvant.get('B5').v); // les salaires de janvier ne bougent pas
    for (const [ref, a] of synAvant) assert.equal(syn.get(ref).f, a.f, `autre onglet ${ref} : formule intacte`);
    assert.deepEqual(reseau, []);
  });

  test('1.3 les entrées du zip qu\'on ne touche pas sont recopiées octet pour octet ; la chaîne de calcul disparaît', () => {
    const r = ecrireMontants(base.octets, 4, QUATORZE);
    const avant = lireZip(base.octets), apres = lireZip(r.octets);
    const touchees = new Set([SHEET, 'xl/worksheets/sheet2.xml', 'xl/workbook.xml', '[Content_Types].xml', 'xl/_rels/workbook.xml.rels']);
    assert.deepEqual(apres.entrees.map((e) => e.nom), avant.entrees.map((e) => e.nom).filter((n) => n !== 'xl/calcChain.xml'));
    for (const e of apres.entrees) {
      const o = avant.trouver(e.nom);
      if (touchees.has(e.nom)) { assert.notDeepEqual(Buffer.from(e.brutLocal), Buffer.from(o.brutLocal), `${e.nom} modifiée`); continue; }
      assert.ok(Buffer.from(e.brutLocal).equals(Buffer.from(o.brutLocal)), `${e.nom} recopiée octet pour octet`);
    }
    for (const n of ['xl/styles.xml', 'xl/theme/theme1.xml', 'xl/sharedStrings.xml', 'docProps/app.xml', '_rels/.rels']) assert.ok(apres.trouver(n), n);
  });

  test('1.5 calcChain retiré (pièce, déclaration, relation) et fullCalcOnLoad posé ; la feuille garde ses formules partagées', () => {
    const r = ecrireMontants(base.octets, 4, QUATORZE);
    const x = extraire(r.octets);
    assert.ok(!x.has('xl/calcChain.xml'));
    assert.ok(!/calcChain/.test(x.get('[Content_Types].xml'))); assert.ok(!/calcChain/.test(x.get('xl/_rels/workbook.xml.rels')));
    assert.match(x.get('xl/workbook.xml'), /<calcPr [^>]*fullCalcOnLoad="1"/);
    assert.match(x.get('xl/workbook.xml'), /calcId="191029"/); // le reste de calcPr est gardé
    assert.match(x.get(SHEET), /<f t="shared" si="0"\/>/); // écrire des montants ne déplie rien
    // sans chaîne de calcul au départ : fullCalcOnLoad est quand même posé ; avec un calcPr qui l'a déjà à 0 : il passe à 1
    const sans = fabriquerClasseur({ sansCalcChain: true });
    assert.match(extraire(ecrireMontants(sans.octets, 4, [{ ligne: 5, montant: 10000 }]).octets).get('xl/workbook.xml'), /fullCalcOnLoad="1"/);
    const zero = retoucher(base.octets, (n, t) => (n === 'xl/workbook.xml' ? t.replace('<calcPr calcId="191029"/>', '<calcPr calcId="191029" fullCalcOnLoad="0"/>') : undefined));
    assert.match(extraire(ecrireMontants(zero, 4, [{ ligne: 5, montant: 10000 }]).octets).get('xl/workbook.xml'), /fullCalcOnLoad="1"/);
  });

  test('1.11 100,00 € s\'écrit 100 dans le XML et se relit 10000 ; une case remplie ne change qu\'avec ecraser:true', () => {
    const r = ecrireMontants(base.octets, 4, [{ ligne: 5, montant: 10000 }, { ligne: 6, montant: 123456 }, { ligne: 7, montant: 5 }]);
    const c = casesDe(extraire(r.octets).get(SHEET));
    assert.equal(c.get('F5').v, '100'); assert.equal(c.get('F6').v, '1234.56'); assert.equal(c.get('F7').v, '0.05');
    const L = lireClasseur(r.octets).lignes;
    assert.deepEqual([5, 6, 7].map((n) => L.find((l) => l.ligne === n).valeurs[4]), [10000, 123456, 5]);
    // janvier est rempli : refus qui rend les deux montants, rien n'est écrit
    const sans = ecrireMontants(base.octets, 1, [{ ligne: 5, montant: 99900 }]);
    assert.deepEqual(sans.refusees, [{ ligne: 5, raison: 'case_remplie', actuel: montantDe(1, 1), propose: 99900 }]);
    assert.deepEqual(sans.ecrites, []);
    assert.ok(Buffer.from(sans.octets).equals(Buffer.from(base.octets)), 'aucune écriture : le fichier est rendu tel quel');
    // avec ecraser : la valeur change, et on dit ce qu'il y avait avant
    const avec = ecrireMontants(base.octets, 1, [{ ligne: 5, montant: 99900 }], { ecraser: true });
    assert.deepEqual(avec.ecrites, [{ ligne: 5, montant: 99900, ancien: montantDe(1, 1) }]);
    assert.ok(avec.avertissements.some((a) => a.includes('111,00 €') && a.includes('999,00 €')), avec.avertissements.join(' | '));
    assert.equal(lireClasseur(avec.octets).lignes.find((l) => l.ligne === 4).valeurs[1], base.valeurs.get('C4') - montantDe(1, 1) + 99900);
  });

  test('1.11 montant null + ecraser vide la case (la somme baisse) ; sans ecraser, refus ; sur une case vide, rien à faire', () => {
    const r = ecrireMontants(base.octets, 3, [{ ligne: 5, montant: null }], { ecraser: true });
    assert.equal(r.ecrites.length, 1);
    const c = casesDe(extraire(r.octets).get(SHEET));
    assert.equal(c.get('E5').brut, '<c r="E5" s="4"/>');
    const L = lireClasseur(r.octets).lignes;
    assert.equal(L.find((l) => l.ligne === 5).valeurs[3], null);
    assert.equal(L.find((l) => l.ligne === 4).valeurs[3], base.valeurs.get('E4') - montantDe(1, 3));
    assert.deepEqual(ecrireMontants(base.octets, 3, [{ ligne: 5, montant: null }]).refusees, [{ ligne: 5, raison: 'case_remplie', actuel: montantDe(1, 3), propose: null }]);
    const rien = ecrireMontants(base.octets, 6, [{ ligne: 5, montant: null }], { ecraser: true });
    assert.deepEqual(rien.ecrites, []); assert.deepEqual(rien.refusees, []);
  });

  test('1.11 jamais d\'écriture dans une ligne calculée ni sur une formule ; ligne inconnue, doublon, montant non entier : refusés un par un, le reste s\'écrit', () => {
    const avecFormule = retoucher(base.octets, (n, t) => (n === SHEET ? t.replace('<c r="F6" s="4"/>', '<c r="F6" s="4"><f>1000+200</f><v>12</v></c>') : undefined));
    const r = ecrireMontants(avecFormule, 4, [
      { ligne: 4, montant: 10000 }, { ligne: base.repere.ligneControle, montant: 10000 }, { ligne: 6, montant: 10000 }, { ligne: 11, montant: 10000 }, { ligne: 9999, montant: 10000 },
      { ligne: 5, montant: 10000 }, { ligne: 5, montant: 20000 }, { ligne: 7, montant: 12.5 }, { ligne: 8, montant: 10000 }]);
    const raison = (n) => r.refusees.filter((x) => x.ligne === n).map((x) => x.raison);
    assert.deepEqual(raison(4), ['ligne_calculee']); assert.deepEqual(raison(base.repere.ligneControle), ['ligne_calculee']);
    assert.deepEqual(raison(6), ['case_calculee']); assert.deepEqual(raison(11), ['ligne_introuvable']); assert.deepEqual(raison(9999), ['ligne_introuvable']);
    assert.deepEqual(raison(5), ['ligne_en_double']); assert.deepEqual(raison(7), ['montant_invalide']);
    assert.deepEqual(r.ecrites.map((e) => e.ligne), [5, 8]);
    const c = casesDe(extraire(r.octets).get(SHEET));
    assert.equal(c.get('F6').brut, '<c r="F6" s="4"><f>1000+200</f><v>12</v></c>', 'la formule de la case visée n\'est jamais écrasée');
    assert.deepEqual(c.get('F4').fa, { t: 'shared', si: '0' }, 'une formule partagée d\'un autre mois n\'est pas touchée');
    // case contenant du texte : refus
    const texte = retoucher(base.octets, (n, t) => (n === SHEET ? t.replace('<c r="F7" s="4"/>', '<c r="F7" s="4" t="inlineStr"><is><t>à voir</t></is></c>') : undefined));
    assert.deepEqual(ecrireMontants(texte, 4, [{ ligne: 7, montant: 10000 }]).refusees, [{ ligne: 7, raison: 'case_texte' }]);
  });

  test('1.11 mois invalide, colonnes des mois introuvables, deux onglets candidats : refus en phrase claire ; un seul onglet candidat : les autres restent intacts', () => {
    assert.throws(() => ecrireMontants(base.octets, 13, []), (e) => e.code === 'mois_invalide');
    assert.throws(() => ecrireMontants(fabriquerClasseur({ sansMois: true }).octets, 4, [{ ligne: 5, montant: 10000 }]), (e) => e instanceof ErreurPrevisionnel && e.message === 'Je ne retrouve pas les colonnes des mois : rien n\'a été écrit.');
    assert.throws(() => ecrireMontants(fabriquerClasseur({ deuxCandidats: true }).octets, 4, [{ ligne: 5, montant: 10000 }]), (e) => e.code === 'plusieurs_onglets' && /« Prévisionnel ».*« Synthèse »/.test(e.message));
    // Le second onglet ne contient pas les mois : il n'est pas touché (ses cases sans formule sont identiques ; ses formules aussi)
    const r = ecrireMontants(base.octets, 4, [{ ligne: 5, montant: 10000 }]);
    const a = casesDe(extraire(base.octets).get('xl/worksheets/sheet2.xml')), b = casesDe(extraire(r.octets).get('xl/worksheets/sheet2.xml'));
    for (const [ref, x] of a) { assert.equal(b.get(ref).f, x.f); if (x.f === null) assert.equal(b.get(ref).brut, x.brut); }
  });

  test('1.6 écart déjà présent avant moi : on écrit et on avertit ; écart créé par l\'écriture : refus qui nomme les lignes, aucun fichier rendu', () => {
    const f = fabriquerClasseur({ ligneHorsSomme: 'SALAIRES BRUTS' }); // la somme des salaires oublie la dernière ligne (58)
    const sal = f.repere.rubriques[2];
    const avant = lireClasseur(f.octets);
    assert.ok(avant.ecartsExistants.some((e) => e.type === 'total' && e.rubriqueLigne === sal.ligne && e.mois === 1 && e.ecart === -f.valeurs.get('C' + sal.dernier)));
    // 1. une ligne d'un autre bloc : écriture faite, avec l'avertissement « déjà avant moi »
    const ok = ecrireMontants(f.octets, 4, [{ ligne: 5, montant: 10000 }]);
    assert.equal(ok.ecrites.length, 1); assert.ok(ok.octets);
    assert.ok(ok.avertissements.some((a) => a.startsWith('Déjà avant moi') && a.includes(`ligne ${sal.ligne}`)), ok.avertissements.join(' | '));
    // 2. la ligne oubliée par la somme : l'écriture CRÉE un écart (avril) → cette ligne seule est refusée et nommée ; l'autre ligne du lot s'écrit (on avertit, on ne bloque pas)
    const dernier = sal.dernier;
    const lot = ecrireMontants(f.octets, 4, [{ ligne: dernier, montant: 10000 }, { ligne: 5, montant: 10000 }]);
    assert.ok(lot.octets); assert.deepEqual(lot.ecrites.map((x) => x.ligne), [5]);
    assert.deepEqual(lot.refusees.map((x) => [x.ligne, x.raison]), [[dernier, 'ecart_total']]);
    assert.ok(lot.avertissements.some((a) => a.includes(`ligne ${dernier}`) && a.includes(`ligne ${sal.ligne}`) && a.includes(`${sal.lignes[0]} à ${dernier}`)), lot.avertissements.join(' | '));
    assert.equal(lireClasseur(lot.octets).lignes.find((l) => l.ligne === dernier).valeurs[4], null, 'la ligne refusée n\'a pas été écrite');
    // 2 bis. si TOUT le lot crée l'écart : refus complet (aucun fichier), les lignes sont nommées
    const refus = ecrireMontants(f.octets, 4, [{ ligne: dernier, montant: 10000 }]);
    assert.equal(refus.octets, null); assert.deepEqual(refus.ecrites, []);
    assert.deepEqual(refus.refusees.map((x) => [x.ligne, x.raison]), [[dernier, 'ecart_total']]);
    assert.ok(refus.avertissements.some((a) => a.includes(`ligne ${sal.ligne}`) && a.includes(`${sal.lignes[0]} à ${dernier}`)), refus.avertissements.join(' | '));
    // 3. la même ligne en janvier (déjà remplie, ecraser) change l'écart existant : refus aussi
    assert.equal(ecrireMontants(f.octets, 1, [{ ligne: dernier, montant: 10000 }], { ecraser: true }).octets, null);
  });

  test('1.6 controlerTotaux(avant, après) : nouveaux (ligne hors somme remplie) et existants (déjà là) ; formule changée sans lien avec une case écrite', () => {
    const f = fabriquerClasseur({ ligneHorsSomme: 'SALAIRES BRUTS' });
    const dernier = f.repere.rubriques[2].dernier;
    const apres = retoucher(f.octets, (n, t) => (n === SHEET ? t.replace(`<c r="F${dernier}" s="4"/>`, `<c r="F${dernier}" s="4"><v>200</v></c>`) : undefined));
    const c = controlerTotaux(f.octets, apres);
    assert.ok(c.nouveaux.some((e) => e.type === 'total' && e.rubriqueLigne === f.repere.rubriques[2].ligne && e.mois === 4 && e.somme === 20000 && e.total === 0), JSON.stringify(c.nouveaux));
    assert.ok(c.existants.some((e) => e.type === 'ligne_hors_somme' && e.ligne === dernier));
    assert.ok(c.existants.some((e) => e.type === 'total' && e.mois === 1)); // les écarts de janvier à mars étaient déjà là, au même montant
    assert.deepEqual(controlerTotaux(f.octets, f.octets).nouveaux, []);
    // une valeur gardée change toute seule (formule non gérée, aucune case écrite) : « sans lien »
    const g = fabriquerClasseur({ formuleInconnue: true });
    const ligne = g.repere.ligneInconnue;
    const gb = retoucher(g.octets, (n, t) => (n === SHEET ? t.replace(new RegExp(`(<c r="C${ligne}"[^>]*><f>[^<]*</f><v>)[^<]*`), '$1999') : undefined));
    const s = controlerTotaux(g.octets, gb);
    assert.deepEqual(s.nouveaux.map((e) => [e.type, e.cellule]), [['sans_lien', 'C' + ligne]]);
  });

  test('1.7 une ligne sous un bloc mais hors de sa somme est signalée (lecture), et à l\'écriture quand elle ne crée pas d\'écart', () => {
    const f = fabriquerClasseur({ ligneHorsSomme: 'SALAIRES BRUTS' });
    const sal = f.repere.rubriques[2];
    const r = lireClasseur(f.octets);
    const rub = r.rubriques.find((x) => x.ligne === sal.ligne);
    assert.deepEqual(rub.horsSomme, [sal.dernier]); assert.equal(rub.plage.fin, sal.dernier - 1); assert.equal(rub.lignes.length, 29);
    const l = r.lignes.find((x) => x.ligne === sal.dernier);
    assert.equal(l.horsSomme, sal.ligne); assert.equal(l.rubriqueLigne, null);
    const e = r.ecartsExistants.find((x) => x.type === 'ligne_hors_somme');
    assert.equal(e.ligne, sal.dernier); assert.ok(e.message.includes(`ligne ${sal.dernier}`) && e.message.includes('pas dans sa somme'), e.message);
    // montant 0 : la somme ne bouge pas, on écrit mais on prévient
    const z = ecrireMontants(f.octets, 4, [{ ligne: sal.dernier, montant: 0 }]);
    assert.equal(z.ecrites.length, 1);
    assert.ok(z.avertissements.some((a) => a.includes(`ligne ${sal.dernier}`) && a.includes('pas dans sa somme')), z.avertissements.join(' | '));
    assert.deepEqual(lireClasseur(fabriquerClasseur().octets).rubriques.map((x) => x.horsSomme), Array(7).fill([]));
  });

  test('1.8 une formule non gérée : sa valeur gardée est conservée telle quelle à l\'écriture, et l\'avertissement la signale', () => {
    const g = fabriquerClasseur({ formuleInconnue: true });
    const r = ecrireMontants(g.octets, 4, [{ ligne: 5, montant: 10000 }]);
    const a = casesDe(extraire(g.octets).get(SHEET)), b = casesDe(extraire(r.octets).get(SHEET));
    for (const c of 'CDEFGHIJKLMN') assert.equal(b.get(c + g.repere.ligneInconnue).brut, a.get(c + g.repere.ligneInconnue).brut);
    assert.ok(r.avertissements.some((w) => w.includes('12 formule(s)') && w.includes('C' + g.repere.ligneInconnue)), r.avertissements.join(' | '));
  });

  test('1.6 un contrôle qui additionne des cases une par une et ne compte pas une ligne écrite : on prévient (sans bloquer)', () => {
    const dansLeControle = ecrireMontants(base.octets, 4, [{ ligne: 40, montant: 10000 }]); // la ligne 40 est une des cases du contrôle
    assert.ok(!dansLeControle.avertissements.some((a) => a.includes('une par une')), dansLeControle.avertissements.join(' | '));
    const oubli = retoucher(base.octets, (n, t) => (n === SHEET ? t.replace(/(<c r="F\d+"[^>]*><f>F29\+[^<]*?)\+F40\+/, '$1+') : undefined));
    assert.ok(!Buffer.from(oubli).equals(Buffer.from(base.octets)), 'le contrôle d\'avril n\'additionne plus la ligne 40');
    const r = ecrireMontants(oubli, 4, [{ ligne: 40, montant: 10000 }]);
    assert.equal(r.ecrites.length, 1); assert.ok(r.octets);
    assert.ok(r.avertissements.some((a) => a.includes(`ligne ${base.repere.ligneControle}`) && a.includes('une par une') && a.includes('ligne 40')), r.avertissements.join(' | '));
  });
});
