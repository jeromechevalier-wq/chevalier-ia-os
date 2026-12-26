// AF3b (16/12/2026) : la logique pure de l'étape « Chantiers » (affectation-logique.js) et les règles statiques de ses fichiers (mots interdits, aucun calcul d'héritage).
// Données inventées (dépôt public) : « chantier A », « chantier B », montants à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endroitsOu, valeurFacture, etatCaseFacture, etatCaseBon, groupesEtape, partsDeLigne, pourcentageChantiers, resteAChoisir, choixPlusBas, choixOrphelins,
  libelleDestination, destinationsFacture, chantiersOuverts, entreesFixes, corpsAffectation, blocageAffectation, caseDeLaLigne, ligneDifferente, lignesDifferentes, cleGroupe, groupeOuvert,
  etatCaseLigne, cibleReste, endroitsQuoi, pourcentageCategories, resteACategoriser, etatCaseQuoiFacture, etatCaseQuoiBon, etatCaseQuoiLigne, etatSousRonds, morceauxEtape, pourcentageEtape, resteEtape, griseCategorie, etapeGardee, categorieFaite, lireQuantite, codeDestination, remplirDerniere, partsDeDepart, ajouterPart, retirerPart, verifierPartage, partsPourLaPorte } from '../js/modules/achatsfactures/affectation-logique.js';
import { MOTS_ETAPE, phraseMemeEndroit, phraseComme, MESSAGES_AFFECTATION, MOTS_OU, CATEGORIES_AFFECTATION, motCategorie, phraseReste, phraseChoixPlusBas, phraseChoixARevoir, phraseLignesDifferentes, phraseParts, phraseModifierPartage, phraseTitrePartage,
  phraseTotalPartage, phraseManquePartage, phraseTropPartage, phraseBandeauPartage } from '../js/modules/achatsfactures/affectation-mots.js';

const lire = (chemin) => readFileSync(new URL(`../${chemin}`, import.meta.url), 'utf8');
const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const nom = (id) => ({ [A]: 'chantier A', [B]: 'chantier B' }[id] ?? 'Chantier inconnu');
const rang = (o) => ({ rangee: 'ligne', ligne_id: 'l1', position: 1, ou: 'a_choisir', chantier_id: null, part_quantite: 1, part_montant_ht: 100, ou_vient_de: 'rien', partage_a_revoir: false, ...o });

describe('AF3b la logique de l’étape « Chantiers »', () => {
  test('AF3b.2 les groupes : un par bon, puis « Autres lignes (sans bon) » ; sans bon lisible, un seul groupe', () => {
    const lignes = [1, 2, 3, 4, 5].map((p) => ({ id: `l${p}`, position: p }));
    const g = groupesEtape(lignes, [{ numero: '8812', premiere_ligne: 1, derniere_ligne: 2 }, { numero: '8813', premiere_ligne: 3, derniere_ligne: 4 }]);
    assert.deepEqual(g.map((x) => [x.type, x.numero ?? null, x.lignes.map((y) => y.l.id)]), [['bon', '8812', ['l1', 'l2']], ['bon', '8813', ['l3', 'l4']], ['autres', null, ['l5']]]);
    assert.deepEqual(groupesEtape(lignes, []).map((x) => [x.type, x.lignes.length]), [['toutes', 5]]);
    assert.deepEqual(groupesEtape([], []), []);
  });

  test('AF3b.3 la valeur de « Toute la facture » est LUE (vue, sinon ce qui est posé, sinon le cadre) ; aucun héritage n’est calculé', () => {
    assert.deepEqual(valeurFacture([rang({ ou: 'chantier', chantier_id: A, ou_vient_de: 'facture' })], null, null), { reponse: 'chantier', chantier_id: A, vient: 'facture' });
    assert.deepEqual(valeurFacture([rang({ ou: 'chantier', chantier_id: B, ou_vient_de: 'cadre_chantier' })], null, B).vient, 'cadre_chantier');
    // Toutes les lignes ont un choix de bon : ce qui est posé par une personne, sinon le cadre, sinon « à choisir ».
    const bons = [rang({ ou: 'stock', ou_vient_de: 'bon' })];
    assert.deepEqual(valeurFacture(bons, { reponse: 'aucun', origine: 'personne' }, null), { reponse: 'aucun', chantier_id: null, vient: 'facture' });
    assert.deepEqual(valeurFacture(bons, { reponse: 'chantier', chantier_id: A, origine: 'cadre' }, A), { reponse: 'chantier', chantier_id: A, vient: 'cadre_chantier' });
    assert.deepEqual(valeurFacture(bons, null, null), { reponse: 'a_choisir', chantier_id: null, vient: 'rien' });
  });

  test('AF3b.4 le menu : « À choisir » sur toute la facture, « ↺ Comme au-dessus » sur un bon, puis « Aucun chantier » (toujours première valeur) et « Stock » ; chantiers ouverts seulement, triés, filtrés', () => {
    assert.deepEqual(entreesFixes('facture'), ['a_choisir', 'aucun', 'stock']);
    assert.deepEqual(entreesFixes('bon'), ['comme_au_dessus', 'aucun', 'stock']);
    const ch = [{ id: 1, nom: 'chantier B', statut: 'en_cours' }, { id: 2, nom: 'chantier A', statut: 'en_preparation' }, { id: 3, nom: 'chantier C', statut: 'termine' }, { id: 4, nom: 'chantier D', statut: 'en_cours', archive: true }];
    assert.deepEqual(chantiersOuverts(ch).map((c) => c.nom), ['chantier A', 'chantier B']);
    assert.deepEqual(chantiersOuverts(ch, 'b').map((c) => c.nom), ['chantier B']);
  });

  test('AF3b.5 AF3b.6 AF3b.8 le style des cases : choisie ici (trait plein), comme au-dessus (pointillé), à faire (« À choisir ») ; un bon garde son choix quand la facture change', () => {
    assert.equal(etatCaseFacture({ reponse: 'a_choisir' }).style, 'afaire');
    assert.equal(etatCaseFacture({ reponse: 'chantier', chantier_id: A }).style, 'ici');
    const vA = { reponse: 'chantier', chantier_id: A };
    assert.deepEqual(etatCaseBon(null, vA), { reponse: 'chantier', chantier_id: A, style: 'dessus', propre: false });
    assert.deepEqual(etatCaseBon({ reponse: 'comme_au_dessus' }, vA).style, 'dessus');
    assert.deepEqual(etatCaseBon(null, { reponse: 'a_choisir', chantier_id: null }).style, 'afaire');
    assert.deepEqual(etatCaseBon({ reponse: 'chantier', chantier_id: B }, vA), { reponse: 'chantier', chantier_id: B, style: 'ici', propre: true });
    assert.deepEqual(etatCaseBon({ reponse: 'chantier', chantier_id: B }, { reponse: 'stock' }).chantier_id, B);
    assert.equal(phraseChoixPlusBas(1), '1 choix fait plus bas, gardé');
    assert.equal(phraseChoixPlusBas(3), '3 choix faits plus bas, gardés');
    assert.equal(phraseChoixPlusBas(0), '');
    const endroits = [{ question: 'ou', niveau: 'facture', reponse: 'chantier' }, { question: 'ou', niveau: 'bon', bon_numero: '8812', reponse: 'chantier', endroit_existe: true },
      { question: 'ou', niveau: 'bon', bon_numero: '8813', reponse: 'comme_au_dessus', endroit_existe: true }, { question: 'ou', niveau: 'ligne', ligne_id: 'l4', reponse: 'stock', endroit_existe: true },
      { question: 'ou', niveau: 'bon', bon_numero: '9999', reponse: 'aucun', endroit_existe: false }];
    assert.deepEqual(choixPlusBas(endroits), ['bon:8812', 'ligne:l4']);
    assert.deepEqual(choixOrphelins(endroits).map((e) => e.bon_numero), ['9999']);
    assert.equal(phraseChoixARevoir(1, '9999', 'Aucun chantier'), '1 choix à revoir : BL n° 9999, Aucun chantier. Ce bon n\'est plus sur la facture : son choix ne s\'applique à aucune ligne.');
    const p = endroitsOu([...endroits, { question: 'ou', niveau: 'facture', reponse: 'stock', ordre: '7' }]);
    assert.equal(p.facture.ordre, 7);
    assert.equal(p.bons.get('8812').reponse, 'chantier');
    assert.equal(p.lignes.get('l4').reponse, 'stock');
  });

  test('AF3b.7 le corps du geste : `ordre_vu` lu de CET endroit, `chantier_id_vu` seulement pour toute la facture ; « Comme au-dessus » sans chantier', () => {
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'facture', reponse: 'chantier', chantierId: A, ordreVu: null, chantierIdVu: null }),
      { facture_id: 'f1', question: 'ou', niveau: 'facture', reponse: 'chantier', ordre_vu: null, chantier_id: A, chantier_id_vu: null });
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'bon', bonNumero: 8812, reponse: 'comme_au_dessus', ordreVu: 4, chantierIdVu: B }),
      { facture_id: 'f1', question: 'ou', niveau: 'bon', reponse: 'comme_au_dessus', ordre_vu: 4, bon_numero: '8812' });
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'bon', bonNumero: '1', reponse: 'stock', ordreVu: 0 }).ordre_vu, null);
  });

  test('AF3b.9 le rond « Chantiers » : part du montant HT, arrondie en dessous, 99 % au plus tant qu’il reste ; 100 % ✓ seulement s’il ne reste rien ; sans montant : null (– ⓘ)', () => {
    const quatre = (ou) => [rang({ ligne_id: 'l1', ou: 'chantier', chantier_id: A }), rang({ ligne_id: 'l2', ou: 'chantier', chantier_id: A }), rang({ ligne_id: 'l3', ou: 'stock' }), rang({ ligne_id: 'l4', ou })];
    assert.deepEqual(pourcentageChantiers(quatre('a_choisir')), { pct: 75, complet: false });
    assert.deepEqual(pourcentageChantiers(quatre('aucun')), { pct: 100, complet: true });
    const presque = [...Array.from({ length: 999 }, (_, i) => rang({ ligne_id: `x${i}`, ou: 'stock', part_montant_ht: 1 })), rang({ ligne_id: 'y', ou: 'a_choisir', part_montant_ht: 0.5 })];
    assert.equal(pourcentageChantiers(presque).pct, 99);
    assert.deepEqual(pourcentageChantiers([rang({ part_montant_ht: null })]), { pct: null, complet: false });
    assert.deepEqual(pourcentageChantiers([rang({ ou: 'stock', part_montant_ht: null })]), { pct: null, complet: true });
  });

  test('AF3b.10 « Reste : N lignes à choisir » : lignes dont une part est à choisir, + 1 pour le reste non réparti ; la première par position', () => {
    const r = resteAChoisir([rang({ ligne_id: 'l5', position: 5 }), rang({ ligne_id: 'l2', position: 2 }), rang({ ligne_id: 'l2', position: 2 }), rang({ ligne_id: 'l3', position: 3, ou: 'stock' }),
      { rangee: 'reste', ou: 'a_choisir', part_montant_ht: 20 }]);
    assert.deepEqual(r, { n: 3, premiere: { type: 'ligne', ligneId: 'l2' } });
    assert.deepEqual(resteAChoisir([{ rangee: 'toute_la_facture', ou: 'a_choisir' }]), { n: 1, premiere: { type: 'facture' } });
    assert.deepEqual(resteAChoisir([rang({ ou: 'stock' })]), { n: 0, premiere: null });
    assert.equal(phraseReste(3), 'Reste : chantier à choisir sur 3 lignes');
    assert.equal(phraseReste(1), 'Reste : chantier à choisir sur 1 ligne');
    assert.equal(phraseReste(0), '');
  });

  test('AF3b.11 les destinations de toute la facture : chantiers puis Stock, Aucun chantier, À choisir, sans doublon ; les mots viennent de affectation-mots.js', () => {
    const d = destinationsFacture([rang({ ou: 'aucun' }), rang({ ou: 'chantier', chantier_id: B }), rang({ ou: 'chantier', chantier_id: A }), rang({ ou: 'chantier', chantier_id: B }), rang({ ou: 'stock' })]);
    assert.deepEqual(d.map((x) => libelleDestination(x.reponse, x.chantier_id, nom)), ['chantier B', 'chantier A', 'Stock', 'Aucun chantier']);
    assert.equal(libelleDestination('a_choisir', null, nom), MOTS_OU.a_choisir);
    assert.equal(libelleDestination('a_choisir', null, nom, { minuscule: true }), 'à choisir');
    assert.deepEqual(partsDeLigne([rang({ ligne_id: 'l1' }), rang({ ligne_id: 'l2' }), { rangee: 'reste', ligne_id: null }], 'l1').length, 1);
  });

  test('AF3b.13 une facture rejetée : cases grisées, la phrase de la porte (« rejetée », jamais « refusée »)', () => {
    assert.equal(blocageAffectation({ statut: 'refusee' }), 'facture_refusee');
    assert.equal(blocageAffectation({ statut: 'acceptee', archivee_le: '2026-12-01' }), null, '18/12/2026 : l’archivage ne bloque plus rien');
    assert.equal(blocageAffectation({ statut: 'a_valider' }), null);
    assert.equal(MESSAGES_AFFECTATION.facture_refusee, 'Cette facture est rejetée : son affectation ne se change plus.');
  });

  test('AF3b.22 aucun mot interdit, aucun prénom (liste de prénoms courants) dans les fichiers neufs de l’étape ; aucun calcul d’héritage ; les mots viennent de affectation-mots.js', () => {
    const fichiers = ['js/modules/achatsfactures/affectation-etape.js', 'js/modules/achatsfactures/affectation-logique.js', 'js/modules/achatsfactures/affectation-donnees.js',
      'js/modules/achatsfactures/affectation-partage.js'];
    // AF3b-2 : « Valider le partage » est le bouton de la fenêtre de partage (critère AF3b.17, dessin -4a-) ; tout autre « Valider » reste interdit (« ✓ Valider » : AF5).
    const interdits = [/\bValider\b(?! le partage)/, /✓ Valider/, /\bAccepter\b/, /acceptée/i, /à valider/i, /\bRefuser\b/, /refusée/, /\bArchiver\b/, /\bArchives\b/, /Archivées/, /Kanban/, /Factures en cours/, /\bFrais\b/, /\bCharge\b/,
      /Frais généraux/i, /Pas de chantier/i, /Sans chantier/i, /à relier/i, /héritée du dessus/i, /exceptions gardées/i, /rien ne reste/i, /✨/, /\bCRM\b/, /Matériaux/, /Pas des articles/];
    for (const f of fichiers) {
      const texte = lire(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
      for (const re of interdits) assert.ok(!re.test(texte), `${f} : ${re}`);
    }
    // Aucun prénom (règle de Jérôme : l'application marche pour toutes les entreprises) : les prénoms courants et ceux des personnes du projet.
    const prenoms = /\b(Jérôme|Jerome|Ingrid|Sandrine|Charles|Marie|Pierre|Jean|Sophie|Nathalie|Isabelle|Philippe|Michel|Nicolas|Laurent|Julien|Céline|Camille|Thomas|Julie|Anne|Paul|Luc|Louis|Claire|Léa|Emma)\b/;
    for (const f of fichiers) assert.ok(!prenoms.test(lire(f)), `${f} : prénom`);
    for (const v of Object.values(MOTS_ETAPE)) assert.ok(!prenoms.test(v), `${v} : prénom`);
    // Les mots de l'étape (dans affectation-mots.js) : aucun mot interdit non plus.
    for (const v of Object.values(MOTS_ETAPE)) for (const re of interdits) assert.ok(!re.test(v), `${v} : ${re}`);
    // L'écran ne recopie pas la règle d'héritage : il ne lit ni `lignes_du_bon` ni ne choisit entre ligne, bon et facture.
    const etape = lire('js/modules/achatsfactures/affectation-etape.js');
    assert.ok(!/lignes_du_bon|affectation_au_dessus/.test(etape));
    assert.ok(lire('js/modules/achatsfactures/affectation-donnees.js').includes("'v_affectation_lignes'"));
    assert.ok(lire('js/modules/achatsfactures/affectation-donnees.js').includes("'v_affectation_endroits'"));
  });

  test('AF3b.3b les trois replis de « Toute la facture » quand aucune rangée de la vue ne la reprend : posée par une personne, sinon le cadre, sinon « À choisir »', () => {
    const toutesAuBon = [rang({ ou: 'stock', ou_vient_de: 'bon' }), rang({ ligne_id: 'l2', ou: 'chantier', chantier_id: B, ou_vient_de: 'ligne' })];
    assert.deepEqual(valeurFacture(toutesAuBon, { reponse: 'chantier', chantier_id: A, origine: 'personne' }, B), { reponse: 'chantier', chantier_id: A, vient: 'facture' });
    assert.deepEqual(valeurFacture(toutesAuBon, null, B), { reponse: 'chantier', chantier_id: B, vient: 'cadre_chantier' });
    assert.deepEqual(valeurFacture(toutesAuBon, { reponse: 'stock', origine: 'cadre' }, null), { reponse: 'a_choisir', chantier_id: null, vient: 'rien' });
    // Une rangée qui la reprend passe toujours avant les replis (la vue fait foi).
    assert.deepEqual(valeurFacture([...toutesAuBon, rang({ ou: 'aucun', ou_vient_de: 'facture' })], { reponse: 'stock', origine: 'personne' }, B).reponse, 'aucun');
  });

  test('AF3b.5b un bon orphelin (`endroit_existe` faux) se lit « comme au-dessus » ; son choix est dit sous le tableau', () => {
    const vA = { reponse: 'chantier', chantier_id: A };
    assert.deepEqual(etatCaseBon({ reponse: 'stock', endroit_existe: false }, vA), { reponse: 'chantier', chantier_id: A, style: 'dessus', propre: false });
    assert.equal(etatCaseBon({ reponse: 'stock', endroit_existe: true }, vA).style, 'ici');
  });

  test('AF3b.10b « Reste » montre la case qui porte la ligne : son bon, sinon « Toute la facture »', () => {
    const lignes = [1, 2, 3].map((p) => ({ id: `l${p}`, position: p }));
    const g = groupesEtape(lignes, [{ numero: ' 8812 ', premiere_ligne: 1, derniere_ligne: 2 }]);
    assert.equal(caseDeLaLigne(g, 'l2'), 'bon:8812');
    assert.equal(caseDeLaLigne(g, 'l3'), 'facture');
    assert.equal(caseDeLaLigne([], 'l1'), 'facture');
  });

  test('AF3b.9c le pourcentage suit la somme des montants avec leur signe (une remise compte en moins), borné entre 0 et 99', () => {
    // 100 € posés, remise de 20 € à choisir : total 80 €, posé 100 € : borné à 99 tant qu'il reste quelque chose.
    assert.deepEqual(pourcentageChantiers([rang({ ou: 'stock', part_montant_ht: 100 }), rang({ ligne_id: 'l2', part_montant_ht: -20 })]), { pct: 99, complet: false });
    // 100 € à choisir, remise de 20 € posée : posé -20 € : 0 %.
    assert.deepEqual(pourcentageChantiers([rang({ part_montant_ht: 100 }), rang({ ligne_id: 'l2', ou: 'stock', part_montant_ht: -20 })]), { pct: 0, complet: false });
    // Total négatif ou nul (un avoir) : pas de pourcentage (« – ⓘ »).
    assert.deepEqual(pourcentageChantiers([rang({ part_montant_ht: -100 })]), { pct: null, complet: false });
  });

  test('AF3b.20 le numéro du bon est rogné côté écran (corps envoyé, clés)', () => {
    assert.equal(corpsAffectation({ factureId: 'f1', niveau: 'bon', bonNumero: ' 8812 ', reponse: 'stock' }).bon_numero, '8812');
    assert.equal(endroitsOu([{ question: 'ou', niveau: 'bon', bon_numero: '8812 ', reponse: 'stock' }]).bons.get('8812').reponse, 'stock');
    assert.deepEqual(choixPlusBas([{ question: 'ou', niveau: 'bon', bon_numero: ' 8812', reponse: 'stock' }]), ['bon:8812']);
  });

  // ---------------------------------------------------------------- Lot 2 (AF3b-2)
  test('AF3b.14 AF3b.15 une ligne différente (choix propre ou partage, ligne présente) ; un groupe ne se détaille que si la personne le demande (24/12/2026) ; une réponse propre à l’une ou l’autre question compte une fois', () => {
    assert.equal(ligneDifferente({ reponse: 'chantier' }), true);
    assert.equal(ligneDifferente({ reponse: 'partage' }), true);
    assert.equal(ligneDifferente({ reponse: 'comme_au_dessus' }), false);
    assert.equal(ligneDifferente({ reponse: 'stock', endroit_existe: false }), false);
    assert.equal(ligneDifferente(null), false);
    const g = { type: 'bon', numero: ' 8812 ', lignes: [{ l: { id: 'l1' } }, { l: { id: 'l2' } }, { l: { id: 'l3' } }] };
    const poses = endroitsOu([{ question: 'ou', niveau: 'ligne', ligne_id: 'l2', reponse: 'stock' }, { question: 'ou', niveau: 'ligne', ligne_id: 'l3', reponse: 'comme_au_dessus' }]).lignes;
    assert.equal(lignesDifferentes(g, poses), 1);
    assert.equal(cleGroupe(g), 'bon:8812');
    // 24/12/2026 (A4) : la catégorie compte aussi, et une ligne différente aux deux questions compte une seule fois.
    const quoi = endroitsQuoi([{ question: 'quoi', niveau: 'ligne', ligne_id: 'l1', reponse: 'categorie', categorie: 'autres' }, { question: 'quoi', niveau: 'ligne', ligne_id: 'l2', reponse: 'categorie', categorie: 'autres' }]).lignes;
    assert.equal(lignesDifferentes(g, poses, quoi), 2);
    // Plus jamais ouvert tout seul : la ligne différente montre sa propre liste, les autres disent « comme le bon ».
    assert.equal(groupeOuvert(g, new Map()), false);
    assert.equal(groupeOuvert(g, new Map([['bon:8812', true]])), true);
    assert.equal(groupeOuvert(g, new Map([['bon:8812', false]])), false); // replié par la personne : rien n'est perdu, l'en-tête le dit
    assert.equal(groupeOuvert({ type: 'autres', lignes: [] }, new Map()), false);
    assert.equal(groupeOuvert({ type: 'toutes', lignes: [] }, new Map([['toutes', true]])), true);
    assert.equal(phraseLignesDifferentes(1), '1 ligne différente');
    assert.equal(phraseLignesDifferentes(3), '3 lignes différentes');
    assert.equal(phraseLignesDifferentes(0), '');
  });

  test('AF3b.16 AF3b.20 la case d’une ligne : choisie ici, « N parts », « À choisir » si le partage est à refaire, sinon la valeur LUE dans la vue (comme au-dessus / à faire)', () => {
    const vA = { reponse: 'chantier', chantier_id: A };
    assert.deepEqual(etatCaseLigne(null, [rang({ ou: 'chantier', chantier_id: A, ou_vient_de: 'bon' })], vA), { reponse: 'chantier', chantier_id: A, style: 'dessus', propre: false, nbParts: 0, aRevoir: false });
    assert.equal(etatCaseLigne({ reponse: 'comme_au_dessus' }, [rang({ ou: 'a_choisir' })], vA).style, 'afaire');
    assert.deepEqual(etatCaseLigne({ reponse: 'stock' }, [rang({ ou: 'stock', ou_vient_de: 'ligne' })], vA), { reponse: 'stock', chantier_id: null, style: 'ici', propre: true, nbParts: 0, aRevoir: false });
    const partage = { reponse: 'partage', parts: [{ ou: 'stock', quantite: 3 }, { ou: 'aucun', quantite: 7 }] };
    assert.deepEqual(etatCaseLigne(partage, [rang({ ou: 'stock' }), rang({ ou: 'aucun' })], vA), { reponse: 'partage', chantier_id: null, style: 'ici', propre: true, nbParts: 2, aRevoir: false });
    assert.deepEqual(etatCaseLigne(partage, [rang({ ou: 'a_choisir', partage_a_revoir: true })], vA), { reponse: 'partage', chantier_id: null, style: 'afaire', propre: true, nbParts: 2, aRevoir: true });
    assert.equal(etatCaseLigne(null, [], vA).style, 'dessus'); // sans rangée : la valeur du dessus
    assert.equal(entreesFixes('ligne')[0], 'comme_au_dessus');
    assert.equal(phraseParts(3), '3 parts');
    assert.equal(phraseModifierPartage(3), 'Modifier le partage (3 parts)…');
    assert.equal(MOTS_ETAPE.partager, 'Partager cette ligne en quantités…');
    assert.equal(MOTS_ETAPE.partageSansQuantite, 'Pas de quantité : cette ligne ne peut pas se partager.');
    assert.equal(MOTS_ETAPE.partageQuantiteNulle, 'Quantité négative ou nulle : cette ligne ne peut pas se partager.');
    assert.equal(MOTS_ETAPE.partageARevoir, 'La quantité de cette ligne a changé : son partage est à refaire.');
  });

  test('AF3b.17 la fenêtre : 2 parts au départ (la moitié arrondie en dessous sur la destination actuelle), la dernière suit le reste, 10 = 3 + 3 + 4, contrôles dans l’ordre', () => {
    const permises = ['aucun', 'stock', `chantier:${A}`, `chantier:${B}`];
    let p = partsDeDepart({ quantite: 10, destination: `chantier:${A}`, permises });
    assert.deepEqual(p.map((x) => [x.quantite, x.destination]), [[5, `chantier:${A}`], [5, '']]);
    assert.deepEqual(partsDeDepart({ quantite: 7, destination: 'chantier:ferme', permises }).map((x) => [x.quantite, x.destination]), [[3, ''], [4, '']]);
    assert.deepEqual(partsDeDepart({ quantite: 1.5 }).map((x) => x.quantite), [0.75, 0.75]);
    p[0] = { ...p[0], quantite: 3 };
    p = remplirDerniere(p, 10);
    assert.equal(p[1].quantite, 7);
    p = ajouterPart(p, 10);
    assert.deepEqual(p.map((x) => x.quantite), [3, 3, 4]);
    assert.equal(p[2].touchee, false);
    assert.deepEqual(verifierPartage(p, 10).raison, 'partSansDestination');
    p = p.map((x, i) => ({ ...x, destination: [`chantier:${A}`, `chantier:${B}`, `chantier:${B}`][i] }));
    assert.equal(verifierPartage(p, 10).raison, 'partEnDouble');
    p[2] = { ...p[2], destination: 'stock' };
    assert.deepEqual(verifierPartage(p, 10), { somme: 10, ok: true, raison: null });
    assert.equal(verifierPartage([{ ...p[0], quantite: 0 }, p[1], p[2]], 10).raison, 'partNulle');
    assert.deepEqual(verifierPartage([p[0], p[1], { ...p[2], quantite: 3.5 }], 10).raison, { manque: 0.5 });
    assert.deepEqual(verifierPartage([p[0], p[1], { ...p[2], quantite: 5 }], 10).raison, { trop: 1 });
    assert.equal(verifierPartage([p[0]], 10).raison, 'partUneSeule');
    assert.deepEqual(partsPourLaPorte(p), [{ ou: 'chantier', chantier_id: A, quantite: 3 }, { ou: 'chantier', chantier_id: B, quantite: 3 }, { ou: 'stock', quantite: 4 }]);
    // Retirer une part : la nouvelle dernière suit le reste ; « Modifier » : les parts posées, la dernière suit le reste.
    assert.deepEqual(retirerPart(p, 1, 10).map((x) => x.quantite), [3, 7]);
    assert.deepEqual(partsDeDepart({ quantite: 10, partsPosees: [{ ou: 'stock', quantite: 3 }, { ou: 'aucun', quantite: 3 }, { ou: 'chantier', chantier_id: A, quantite: 2 }], permises })
      .map((x) => [x.quantite, x.destination]), [[3, 'stock'], [3, 'aucun'], [4, `chantier:${A}`]]);
    // Les quantités à virgule.
    assert.equal(lireQuantite('2,5'), 2.5);
    assert.equal(lireQuantite(' 4 '), 4);
    assert.equal(lireQuantite(''), null);
    assert.equal(lireQuantite('abc'), null);
    assert.equal(codeDestination('chantier', A), `chantier:${A}`);
    assert.equal(codeDestination('a_choisir', null), '');
    assert.equal(phraseTitrePartage('Sac de mortier 25 kg'), 'Partager « Sac de mortier 25 kg » en quantités');
    assert.equal(phraseTotalPartage('10', '10', 'sacs', true), 'Total : 10 sur 10 sacs ✓');
    assert.equal(phraseManquePartage('0,5', '10', 'u'), 'Il manque 0,5 u pour arriver à 10 u.');
    assert.equal(phraseTropPartage('1', '10', 'u'), 'Il y a 1 u en trop : le total doit faire 10 u.');
    assert.equal(MOTS_ETAPE.validerPartage, 'Valider le partage');
  });

  test('AF3b.17b le corps d’un geste sur une ligne : `ligne_id`, `ligne_position` (entier positif seulement), `parts` pour un partage ; jamais de chantier_id_vu', () => {
    const parts = [{ ou: 'stock', quantite: 3 }, { ou: 'aucun', quantite: 7 }];
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'ligne', ligneId: 'l1', lignePosition: 4, reponse: 'partage', parts, ordreVu: 9, chantierIdVu: A }),
      { facture_id: 'f1', question: 'ou', niveau: 'ligne', reponse: 'partage', ordre_vu: 9, ligne_id: 'l1', ligne_position: 4, parts });
    assert.equal('ligne_position' in corpsAffectation({ factureId: 'f1', niveau: 'ligne', ligneId: 'l1', lignePosition: null, reponse: 'stock' }), false);
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'ligne', ligneId: 'l1', lignePosition: '2', reponse: 'chantier', chantierId: B }).ligne_position, 2);
  });

  test('AF3b.10c « Reste » surligne la ligne si son groupe montre ses cases, sinon la case de son bon replié, sinon « Toute la facture »', () => {
    const lignes = [1, 2, 3].map((p) => ({ id: `l${p}`, position: p }));
    const g = groupesEtape(lignes, [{ numero: '8812', premiere_ligne: 1, derniere_ligne: 2 }]);
    assert.equal(cibleReste(g, 'l2', () => false), 'bon:8812');
    assert.equal(cibleReste(g, 'l2', () => true), 'ligne:l2');
    assert.equal(cibleReste(g, 'l3', (x) => x.type === 'autres'), 'ligne:l3');
    assert.equal(cibleReste(groupesEtape(lignes, []), 'l1', () => false), 'facture');
  });

  test('AF3b.19 le bandeau : « Partage retiré · Ligne « … » » (les mots viennent de affectation-mots.js)', () => {
    assert.equal(phraseBandeauPartage('Sac de mortier 25 kg'), 'Partage retiré · Ligne « Sac de mortier 25 kg »');
    assert.equal(MOTS_ETAPE.annuler, 'Annuler');
    // Une ligne sans désignation a son propre mot (jamais « ↳ une part »).
    assert.equal(MOTS_ETAPE.ligneSansNom, 'ligne sans désignation');
    assert.equal(phraseBandeauPartage(MOTS_ETAPE.ligneSansNom), 'Partage retiré · Ligne « ligne sans désignation »');
  });
});

// AF4 (18/12/2026) : l'étape « Catégories ». Une rangée de la vue porte `categorie`, `categorie_vient_de`, `categorie_utile` ; on ne calcule jamais d'héritage.
const rq = (o) => rang({ categorie: null, categorie_vient_de: 'rien', categorie_utile: true, ...o });
describe('AF4 la logique de l’étape « Catégories »', () => {
  test('AF4.1 les deux questions se séparent : « ou » et « quoi » ne se mélangent jamais ; une rangée sans question compte pour « ou » (parité avec l’ancienne lecture)', () => {
    const e = [{ question: 'ou', niveau: 'facture', reponse: 'stock', ordre: '3' }, { question: 'quoi', niveau: 'facture', reponse: 'categorie', categorie: 'outils', ordre: '5' },
      { question: 'quoi', niveau: 'bon', bon_numero: ' 8812 ', reponse: 'categorie', categorie: 'engins', ordre: 6 }, { niveau: 'ligne', ligne_id: 'l1', reponse: 'aucun', ordre: 2 }];
    assert.equal(endroitsOu(e).facture.reponse, 'stock');
    assert.deepEqual([...endroitsOu(e).lignes.keys()], ['l1']);
    assert.equal(endroitsOu(e).bons.size, 0);
    assert.equal(endroitsQuoi(e).facture.categorie, 'outils');
    assert.equal(endroitsQuoi(e).facture.ordre, 5);
    assert.equal(endroitsQuoi(e).bons.get('8812').categorie, 'engins');
    assert.equal(endroitsQuoi(e).lignes.size, 0);
    assert.equal(endroitsQuoi(null).facture, null);
  });

  test('AF4.2 le corps du geste « quoi » : question, catégorie, `ordre_vu` de CET endroit, jamais de chantier ; le corps « ou » ne change pas', () => {
    assert.deepEqual(corpsAffectation({ factureId: 'f1', question: 'quoi', niveau: 'ligne', ligneId: 'l1', lignePosition: 3, reponse: 'categorie', categorie: 'materiaux', ordreVu: 7 }),
      { facture_id: 'f1', question: 'quoi', niveau: 'ligne', reponse: 'categorie', ordre_vu: 7, ligne_id: 'l1', ligne_position: 3, categorie: 'materiaux' });
    assert.deepEqual(corpsAffectation({ factureId: 'f1', question: 'quoi', niveau: 'bon', bonNumero: ' 8812', reponse: 'comme_au_dessus' }),
      { facture_id: 'f1', question: 'quoi', niveau: 'bon', reponse: 'comme_au_dessus', ordre_vu: null, bon_numero: '8812' });
    const f = corpsAffectation({ factureId: 'f1', question: 'quoi', niveau: 'facture', reponse: 'categorie', categorie: 'autres', chantierIdVu: A });
    assert.equal('chantier_id_vu' in f, false);
    assert.deepEqual(corpsAffectation({ factureId: 'f1', niveau: 'facture', reponse: 'stock', chantierIdVu: A }), { facture_id: 'f1', question: 'ou', niveau: 'facture', reponse: 'stock', ordre_vu: null, chantier_id_vu: A });
  });

  test('AF4.3 une ligne est faite si elle a une catégorie OU n’en a pas besoin ; une ligne dont le chantier est « à choisir » n’est pas faite sans catégorie', () => {
    assert.equal(categorieFaite(rq({ categorie: 'outils', categorie_vient_de: 'ligne' })), true);
    assert.equal(categorieFaite(rq({ ou: 'aucun', categorie_utile: false })), true);
    assert.equal(categorieFaite(rq({ ou: 'a_choisir' })), false);
    assert.equal(categorieFaite(rq({ ou: 'chantier', chantier_id: A })), false);
  });

  test('AF4.4 les cases « quoi » : à choisir, choisie ici, reprise d’au-dessus (lue dans la vue pour une ligne) ; « – ⓘ » sans catégorie utile ; sans rangée : manque', () => {
    assert.deepEqual(etatCaseQuoiFacture(null), { categorie: null, style: 'afaire' });
    assert.deepEqual(etatCaseQuoiFacture({ reponse: 'a_choisir' }), { categorie: null, style: 'afaire' });
    const f = etatCaseQuoiFacture({ reponse: 'categorie', categorie: 'materiaux' });
    assert.deepEqual(f, { categorie: 'materiaux', style: 'ici' });
    assert.deepEqual(etatCaseQuoiBon(null, f), { categorie: 'materiaux', style: 'dessus', propre: false });
    assert.deepEqual(etatCaseQuoiBon({ reponse: 'categorie', categorie: 'engins' }, f), { categorie: 'engins', style: 'ici', propre: true });
    assert.equal(etatCaseQuoiBon({ reponse: 'categorie', categorie: 'engins', endroit_existe: false }, f).style, 'dessus'); // le bon n'est plus sur la facture
    assert.equal(etatCaseQuoiBon(null, etatCaseQuoiFacture(null)).style, 'afaire');
    assert.equal(etatCaseQuoiLigne([rq({ categorie: 'outils', categorie_vient_de: 'ligne' })]).style, 'ici');
    assert.equal(etatCaseQuoiLigne([rq({ categorie: 'outils', categorie_vient_de: 'bon' })]).style, 'dessus');
    assert.equal(etatCaseQuoiLigne([rq({ categorie: 'outils', categorie_vient_de: 'facture' })]).style, 'dessus');
    assert.equal(etatCaseQuoiLigne([rq({})]).style, 'afaire');
    assert.equal(etatCaseQuoiLigne([rq({ ou: 'aucun', categorie_utile: false })]).sans, true);
    // Une ligne partagée entre un chantier et « Aucun chantier » (parts : utile) garde sa case.
    assert.equal(etatCaseQuoiLigne([rq({ ou: 'chantier', categorie_utile: true }), rq({ ou: 'aucun', categorie_utile: true })]).sans, false);
    assert.equal(etatCaseQuoiLigne([]).manque, true);
  });

  test('AF4.8 Q4 : les trois exemples (100 €, 100 €, 20 €)', () => {
    // Exemple 1 : « Aucun chantier » ne retient pas le rond : 100 % ✓ ; Exemple 2 : un chantier « à choisir » sans catégorie : 55 %, reste 1 ; Exemple 3 : tout fait.
    const ex1 = [rq({ ligne_id: 'a', position: 1, ou: 'chantier', chantier_id: A, categorie: 'materiaux', categorie_vient_de: 'ligne' }), rq({ ligne_id: 'b', position: 2, ou: 'a_choisir', categorie: 'locations', categorie_vient_de: 'ligne' }),
      rq({ ligne_id: 'c', position: 3, ou: 'aucun', part_montant_ht: 20, categorie_utile: false })];
    assert.deepEqual(pourcentageCategories(ex1), { pct: 100, complet: true });
    assert.deepEqual(resteACategoriser(ex1), { n: 0, premiere: null });
    const ex2 = [ex1[0], rq({ ligne_id: 'b', position: 2, ou: 'a_choisir' }), ex1[2]];
    assert.deepEqual(pourcentageCategories(ex2), { pct: 54, complet: false }); // 120 sur 220 : arrondi en dessous (le dessin arrondit à 55 : écart connu)
    assert.deepEqual(resteACategoriser(ex2), { n: 1, premiere: { type: 'ligne', ligneId: 'b' } });
    const ex3 = [ex1[0], rq({ ligne_id: 'b', position: 2, ou: 'chantier', chantier_id: B, categorie: 'locations', categorie_vient_de: 'bon' }), ex1[2]];
    assert.deepEqual(pourcentageCategories(ex3), { pct: 100, complet: true });
  });

  test('AF4.8b le rond suit la règle des chantiers : arrondi en dessous, 99 au plus, une ligne partagée compte UNE fois, une remise compte en moins, sans montant : null, facture sans ligne', () => {
    // Une ligne partagée (deux rangées) : un seul morceau, les montants des parts s’additionnent.
    const partagee = [rq({ ligne_id: 'a', position: 1, part_montant_ht: 30, ou: 'chantier', chantier_id: A }), rq({ ligne_id: 'a', position: 1, part_montant_ht: 70, ou: 'aucun' }), rq({ ligne_id: 'b', position: 2, part_montant_ht: 100, categorie: 'autres', categorie_vient_de: 'ligne' })];
    assert.deepEqual(pourcentageCategories(partagee), { pct: 50, complet: false });
    assert.equal(resteACategoriser(partagee).n, 1);
    // 99 % au plus tant qu’il reste quelque chose.
    const presque = [rq({ ligne_id: 'a', position: 1, part_montant_ht: 9999.99, categorie: 'autres', categorie_vient_de: 'ligne' }), rq({ ligne_id: 'b', position: 2, part_montant_ht: 0.01 })];
    assert.equal(pourcentageCategories(presque).pct, 99);
    // Une remise négative compte en moins : total 100 − 20 = 80 ; seule la remise est faite (−20) : le pourcentage est borné à 0.
    const remise = [rq({ ligne_id: 'a', position: 1, part_montant_ht: 100 }), rq({ ligne_id: 'b', position: 2, part_montant_ht: -20, categorie: 'autres', categorie_vient_de: 'ligne' })];
    assert.equal(pourcentageCategories(remise).pct, 0);
    // Aucun montant lu : « – ⓘ » sur le rond ; le nombre de lignes à choisir reste juste.
    const sans = [rq({ ligne_id: 'a', position: 1, part_montant_ht: null }), rq({ ligne_id: 'b', position: 2, part_montant_ht: null, categorie: 'autres', categorie_vient_de: 'ligne' })];
    assert.deepEqual(pourcentageCategories(sans), { pct: null, complet: false, raison: 'sans_montant' }); // AF4c.4
    assert.equal(resteACategoriser(sans).n, 1);
    // Facture sans ligne : un seul morceau « toute la facture » ; le reste non réparti n’est pas une ligne.
    const sansLigne = [{ rangee: 'toute_la_facture', ligne_id: null, position: null, part_montant_ht: 100, ou: 'chantier', categorie: null, categorie_vient_de: 'rien', categorie_utile: true }];
    assert.deepEqual(resteACategoriser(sansLigne), { n: 1, premiere: { type: 'facture' } });
    assert.deepEqual(pourcentageCategories(sansLigne), { pct: null, complet: false, raison: 'sans_ligne' }); // AF4c.1 : « – ⓘ », plus « 0 % »
    assert.deepEqual(pourcentageCategories([{ ...sansLigne[0], part_montant_ht: null }]), { pct: null, complet: false, raison: 'sans_ligne' }); // AF4c.2 : la raison « sans ligne » passe avant « sans montant »
    const avecReste = [...partagee.slice(2), { rangee: 'reste', ligne_id: null, position: null, part_montant_ht: 50, ou: 'a_choisir', categorie: null, categorie_vient_de: 'rien', categorie_utile: true }];
    assert.deepEqual(pourcentageCategories(avecReste), { pct: 100, complet: true });
    assert.deepEqual(pourcentageCategories([]), { pct: null, complet: false, raison: 'sans_ligne' });
    // Même règle d’arrondi que le rond « Chantiers » sur un même jeu : 1 ligne sur 3 faite des deux côtés.
    const jeu = [rq({ ligne_id: 'a', position: 1, part_montant_ht: 100, ou: 'chantier', chantier_id: A, categorie: 'autres', categorie_vient_de: 'ligne' }), rq({ ligne_id: 'b', position: 2, part_montant_ht: 100 }), rq({ ligne_id: 'c', position: 3, part_montant_ht: 100 })];
    assert.equal(pourcentageCategories(jeu).pct, pourcentageChantiers(jeu).pct);
  });

  test('AF4.9 sous les ronds, une seule étape de travail (24/12/2026) : « Reste » tant qu’il reste un morceau, sinon « Tout est affecté » ; rien à dire sans ligne', () => {
    assert.equal(etatSousRonds({ reste: 3 }), 'reste');
    assert.equal(etatSousRonds({ reste: 0 }), 'tout');
    assert.equal(etatSousRonds({ reste: 0, vide: true }), null);
  });

  // ------------------------------------------------------------ 24/12/2026 : une seule étape « 3 · Chantier »
  const ou = (o) => rq({ part_montant_ht: 100, ou: 'chantier', chantier_id: A, ...o });
  test('EC-1 le pourcentage unique : un morceau est fait quand il a son chantier ET sa catégorie ; « Aucun chantier », le reste non réparti et la facture sans ligne n’en demandent pas', () => {
    const l = (n, o = {}) => ou({ ligne_id: `l${n}`, position: n, ...o });
    const cat = { categorie: 'autres', categorie_vient_de: 'ligne' };
    const pct = (rangs) => pourcentageEtape(rangs);
    // Rien ; le chantier partout sans catégorie : toujours 0 % ; tout fait : 100 %.
    assert.deepEqual(pct([l(1, { ou: 'a_choisir', chantier_id: null }), l(2, { ou: 'a_choisir', chantier_id: null })]), { pct: 0, complet: false });
    assert.deepEqual(pct([l(1), l(2)]), { pct: 0, complet: false });
    assert.deepEqual(pct([l(1, cat), l(2, cat)]), { pct: 100, complet: true });
    // Une ligne sur « Aucun chantier » est faite ; une catégorie sans chantier ne l'est pas ; « Stock » demande une catégorie.
    assert.deepEqual(pct([l(1, { ou: 'aucun', chantier_id: null, categorie_utile: false }), l(2)]), { pct: 50, complet: false });
    assert.deepEqual(pct([l(1, { ...cat, ou: 'a_choisir', chantier_id: null }), l(2, cat)]), { pct: 50, complet: false });
    assert.equal(pct([l(1, { ou: 'stock', chantier_id: null })]).pct, 0);
    // Ligne partagée : toutes ses parts ensemble ; une part à choisir, dans n'importe quel ordre, et la ligne n'est pas faite.
    const partagee = (o1, o2) => [l(1, { ...cat, part_montant_ht: 40, ...o1 }), l(1, { ...cat, part_montant_ht: 60, ...o2 })];
    assert.equal(pct(partagee({}, { ou: 'aucun', chantier_id: null })).pct, 100);
    assert.equal(pct(partagee({}, { ou: 'a_choisir', chantier_id: null })).pct, 0);
    assert.equal(pct(partagee({ ou: 'a_choisir', chantier_id: null }, {})).pct, 0);
    assert.equal(morceauxEtape(partagee({}, {})).length, 1);
    assert.equal(morceauxEtape(partagee({}, {}))[0].montant, 10000); // en centimes entiers
    // Le reste non réparti et la facture sans ligne : faits dès que le chantier est choisi, même si la vue dit la catégorie « utile ».
    const reste = (o) => ({ rangee: 'reste', ligne_id: null, position: null, part_montant_ht: 100, ou: 'chantier', chantier_id: A, categorie: null, categorie_utile: true, ...o });
    assert.deepEqual(pct([l(1, cat), reste()]), { pct: 100, complet: true });
    assert.deepEqual(pct([l(1, cat), reste({ ou: 'a_choisir', chantier_id: null })]), { pct: 50, complet: false });
    assert.deepEqual(pct([reste({ rangee: 'toute_la_facture' })]), { pct: 100, complet: true });
    assert.deepEqual(pct([reste({ rangee: 'toute_la_facture', ou: 'a_choisir', chantier_id: null })]), { pct: 0, complet: false }); // plus de raison « sans_ligne »
    // Jamais 100 tant qu'il reste quelque chose ; pas de montant lu : « – ⓘ » et sa raison.
    assert.deepEqual(pct([l(1, { ...cat, part_montant_ht: 99999 }), l(2, { part_montant_ht: 0.01 })]), { pct: 99, complet: false });
    assert.deepEqual(pct([l(1, { ...cat, part_montant_ht: null })]), { pct: null, complet: true, raison: 'sans_montant' });
    assert.equal(pct([]).pct, null);
  });
  test('EC-2 « Reste » : le nombre de morceaux pas faits et la première case à faire, le chantier s’il manque, sinon la catégorie', () => {
    const l = (n, o = {}) => ou({ ligne_id: `l${n}`, position: n, ...o });
    const cat = { categorie: 'autres', categorie_vient_de: 'ligne' };
    const vide = { ou: 'a_choisir', chantier_id: null };
    assert.deepEqual(resteEtape([l(3, vide), l(2), l(1, cat)]), { n: 2, premiere: { type: 'ligne', ligneId: 'l2', question: 'quoi' } });
    assert.deepEqual(resteEtape([l(2), l(1, vide)]), { n: 2, premiere: { type: 'ligne', ligneId: 'l1', question: 'ou' } });
    assert.deepEqual(resteEtape([l(1, cat), l(1, { ...cat, ...vide })]), { n: 1, premiere: { type: 'ligne', ligneId: 'l1', question: 'ou' } });
    assert.deepEqual(resteEtape([l(1, cat), { rangee: 'reste', part_montant_ht: 5, ...vide }]), { n: 1, premiere: { type: 'facture', question: 'ou' } });
    assert.deepEqual(resteEtape([l(1, cat)]), { n: 0, premiere: null });
    assert.deepEqual(resteEtape(null), { n: 0, premiere: null });
  });
  test('EC-3 une étape « categories » gardée dans un onglet s’ouvre comme « chantiers » ; les autres ne changent pas', () => {
    assert.equal(etapeGardee('categories'), 'chantiers');
    for (const e of ['controles', 'bons', 'chantiers', 'comptes', null]) assert.equal(etapeGardee(e), e);
  });
  test('EC-3b la case catégorie grisée : pas de chantier, un chantier proposé, « Aucun chantier », une part à choisir ; « Stock » compte comme choisi', () => {
    assert.equal(griseCategorie('a_choisir'), 'choisir');
    assert.equal(griseCategorie('a_choisir', { aValider: true }), 'valider');
    assert.equal(griseCategorie('aucun'), 'sans');
    assert.equal(griseCategorie('stock'), null);
    assert.equal(griseCategorie('chantier'), null);
    assert.equal(griseCategorie(['chantier', 'a_choisir']), 'choisir');
    assert.equal(griseCategorie(['chantier', 'aucun']), null);
    assert.equal(griseCategorie(['aucun', 'aucun']), 'sans');
  });

  test('AF4.15 les huit mots viennent de la liste commune (même ordre que la base) ; les mots de l’étape Chantier sont écrits une fois', () => {
    assert.deepEqual(CATEGORIES_AFFECTATION.map((c) => c.mot), ['Matériaux', 'Fournitures', 'Outils', 'Équipements', 'Engins', 'Locations', 'Sous-traitants', 'Autres']);
    assert.equal(motCategorie('sous_traitants'), 'Sous-traitants');
    assert.equal(motCategorie('inconnu'), null);
    assert.equal(MOTS_ETAPE.sansCategorie, 'Sans catégorie : cette ligne va sur « Aucun chantier ». Elle n\'a pas de catégorie à choisir.');
    // 24/12/2026 : une seule étape. Les mots de l'ancienne étape « Catégories » (son rond, son titre, « Suite », « Retour ») ont disparu.
    for (const cle of ['titreCategories', 'rondCategories', 'suiteCategories', 'resteChantiers', 'chantiersComplet', 'categoriesComplet', 'colQuoi']) assert.equal(MOTS_ETAPE[cle], undefined, cle);
    assert.equal(MOTS_ETAPE.titre, 'Les lignes · étape Chantier');
    assert.equal(MOTS_ETAPE.colOu, 'Chantier · Catégorie');
    assert.equal(phraseMemeEndroit(5), 'Chantier et catégorie au même endroit · 5 bons');
    assert.equal(phraseMemeEndroit(1), 'Chantier et catégorie au même endroit · 1 bon');
    assert.equal(phraseMemeEndroit(0), '');
    assert.equal(phraseComme(MOTS_ETAPE.commeLeBon, 'Matériaux'), 'Comme le bon (Matériaux)');
    assert.equal(phraseComme(MOTS_ETAPE.commeLaFacture, 'à choisir'), 'Comme la facture (à choisir)');
    assert.equal(MOTS_ETAPE.toutAffecte, 'Tout est affecté ✓');
    // A4 (22/12/2026, FS-1) : « 1 · Contrôles » devant, les autres étapes renumérotées.
    assert.equal(MOTS_ETAPE.rondControles, '1 · Contrôles');
    assert.equal(MOTS_ETAPE.rondBons, '2 · Bons de livraison');
    assert.equal(MOTS_ETAPE.rondChantiers, '3 · Chantier');
    assert.equal(phraseReste(11), 'Reste : chantier à choisir sur 11 lignes');
  });

  test('AF4.6 AF4.16 aucun calcul d’héritage dans les fichiers modifiés ; aucun mot en dur des catégories ; aucun prénom, aucun nom d’outil externe ni nom de client', () => {
    const fichiers = ['js/modules/achatsfactures/affectation-etape.js', 'js/modules/achatsfactures/affectation-logique.js', 'js/modules/achatsfactures/affectation-donnees.js', 'js/modules/achatsfactures/affectation-mots.js'];
    // Mots interdits dans l'application (nom d’un outil externe, nom de client) : écrits en morceaux pour que ce test ne les contienne pas lui-même.
    const interdits = new RegExp([['suivi de', 'chantier'].join(' '), ['suivi', 'chantier'].join(''), ['suivi', 'chantier'].join(' '), ['sc', 'ab'].join('')].join('|'), 'i');
    const prenoms = /\b(Jérôme|Jerome|Ingrid|Sandrine|Charles|Marie|Pierre|Jean|Sophie|Nathalie|Isabelle|Philippe|Michel|Nicolas|Laurent|Julien|Céline|Camille|Thomas|Julie|Anne|Paul|Luc|Louis|Claire|Léa|Emma)\b/;
    for (const f of fichiers) { assert.ok(!interdits.test(lire(f)), `${f} : mot interdit`); assert.ok(!prenoms.test(lire(f)), `${f} : prénom`); }
    for (const v of Object.values(MOTS_ETAPE)) { assert.ok(!interdits.test(v), v); assert.ok(!prenoms.test(v), v); }
    const etape = lire('js/modules/achatsfactures/affectation-etape.js');
    assert.ok(!/lignes_du_bon|affectation_au_dessus/.test(etape));
    // Les huit mots ne sont écrits qu’une fois (affectation-mots.js).
    for (const c of CATEGORIES_AFFECTATION) for (const f of fichiers.slice(0, 3)) assert.ok(!lire(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n').includes(c.mot), `${f} : « ${c.mot} » en dur`);
    // Lecture : les trois colonnes des catégories et les deux questions.
    const donnees = lire('js/modules/achatsfactures/affectation-donnees.js');
    for (const col of ['categorie', 'categorie_vient_de', 'categorie_utile']) assert.ok(donnees.includes(`'${col}'`), col);
    assert.ok(!donnees.includes("['question', 'eq', 'ou']"));
    assert.ok(!lire('js/modules/achatsfactures/lectures-page.js').includes("['question', 'eq', 'ou']"));
  });
});

// AF5a (20/12/2026, migration 136) : le chantier lu sur le bon de livraison, proposé. La base décide quoi proposer (v_chantiers_lus_bons) ; l'écran ne fait que montrer.
describe('AF5a le chantier lu sur le bon, proposé', async () => {
  const { propositionsParBon, chantierPropose, etatProposition, chantiersDuMenu, chantiersFermes } = await import('../js/modules/achatsfactures/affectation-logique.js');
  const { MOTS_PROPOSITION } = await import('../js/modules/achatsfactures/affectation-mots.js');
  const { creerDonneesAffectation, VUE_PROPOSITIONS, VUE_NOMS_LUS, VUE_NOMS_LUS_FOURNISSEURS, COLONNES_NOMS_LUS, COLONNES_NOMS_LUS_FOURNISSEURS, VUE_CHOIX_RETENUS, COLONNES_CHOIX_RETENUS } = await import('../js/modules/achatsfactures/affectation-donnees.js');
  const C = 'cccccccc-0000-4000-8000-00000000000c';
  const ch = [{ id: A, nom: 'chantier A', statut: 'en_cours', archive: false }, { id: B, nom: 'chantier B', statut: 'en_preparation', archive: false },
    { id: C, nom: 'chantier C', statut: 'termine', archive: false }, { id: 'd', nom: 'chantier D', statut: 'en_cours', archive: true }];

  test('C12 les propositions par bon : seulement les bons où la base propose un chantier (dépôt, inconnu, ambigu, fermé : rien)', () => {
    const m = propositionsParBon([{ bon_numero: ' 8812 ', chantier_lu: 'CHANTIER  a.', chantier_propose_id: A, source: 'nom', raison: null },
      { bon_numero: '8813', chantier_lu: 'Dépôt', chantier_propose_id: null, raison: 'depot' }, { bon_numero: '8817', chantier_lu: 'Villa', chantier_propose_id: null, raison: 'inconnu' },
      { bon_numero: '8820', chantier_lu: 'Double', chantier_propose_id: null, raison: 'ambigu' }, { bon_numero: '8812', chantier_lu: 'autre', chantier_propose_id: B }]);
    assert.deepEqual([...m], [['8812', A]]);
    assert.deepEqual([...propositionsParBon(null)], []);
  });

  test('C12 cas A, B et rien : à valider si la case est « À choisir » ; rappel si un autre choix s’applique ; rien si c’est déjà ce chantier, s’il est fermé ou si la liste est illisible', () => {
    assert.deepEqual(etatProposition(A, { reponse: 'a_choisir', chantier_id: null, style: 'afaire' }, ch), { mode: 'a_valider', chantier: ch[0] });
    assert.deepEqual(etatProposition(A, { reponse: 'chantier', chantier_id: B, style: 'ici' }, ch), { mode: 'rappel', chantier: ch[0] });
    assert.deepEqual(etatProposition(A, { reponse: 'stock', chantier_id: null, style: 'dessus' }, ch), { mode: 'rappel', chantier: ch[0] });
    assert.equal(etatProposition(A, { reponse: 'chantier', chantier_id: A, style: 'ici' }, ch), null);
    assert.equal(etatProposition(C, { reponse: 'a_choisir' }, ch), null, 'un chantier fermé n’est jamais proposé');
    assert.equal(etatProposition('d', { reponse: 'a_choisir' }, ch), null, 'un chantier archivé non plus');
    assert.equal(etatProposition(null, { reponse: 'a_choisir' }, ch), null);
    assert.equal(etatProposition(A, { reponse: 'a_choisir' }, null), null);
    assert.equal(chantierPropose('inconnu', ch), null);
  });

  test('C12 cas C, la liste : la proposition en premier, puis les autres chantiers ouverts ; les fermés à part (barrés), jamais les archivés ; la recherche filtre tout', () => {
    const l = chantiersDuMenu(ch, '', B);
    assert.deepEqual([l.propose.nom, l.ouverts.map((c) => c.nom), l.fermes.map((c) => c.nom)], ['chantier B', ['chantier A'], ['chantier C']]);
    const sans = chantiersDuMenu(ch, '', null);
    assert.deepEqual([sans.propose, sans.ouverts.map((c) => c.nom)], [null, ['chantier A', 'chantier B']]);
    const noms = [{ id: A, nom: 'Villa', statut: 'en_cours', archive: false }, { id: B, nom: 'Garage', statut: 'en_cours', archive: false }, { id: C, nom: 'Hangar', statut: 'termine', archive: false }];
    const cherche = chantiersDuMenu(noms, 'vil', B);
    assert.deepEqual([cherche.propose, cherche.ouverts.map((c) => c.nom), cherche.fermes], [null, ['Villa'], []]);
    assert.deepEqual(chantiersFermes(noms, 'hang').map((c) => c.nom), ['Hangar']);
    assert.deepEqual(chantiersOuverts(ch).map((c) => c.nom), ['chantier A', 'chantier B'], 'la liste des chantiers ouverts ne change pas');
  });

  test('C12 les mots du dessin validé, écrits une seule fois (affectation-mots.js)', () => {
    // A10 (variante B du 22/12/2026) : plus de « ✓ Valider » par bon (un seul bouton par étape, textes dans js/modules/regles/textes.js).
    assert.deepEqual({ ...MOTS_PROPOSITION }, { etoile: '✨', luSurLeBon: 'Proposé, lu sur le bon.', propose: 'Proposé', marqueListe: '(lu sur le bon)', ferme: 'fermé' });
    const etape = lire('js/modules/achatsfactures/affectation-etape.js');
    for (const m of ['MOTS_PROPOSITION.luSurLeBon', 'MOTS_PROPOSITION.marqueListe', 'MOTS_PROPOSITION.ferme', 'MOTS_ETAPE.reprendre', 'TEXTES_VALIDER.bouton']) assert.ok(etape.includes(m), m);
    // Aucune règle de rapprochement dans l'écran : ni comparaison de noms, ni « dépôt ». A10 : le texte lu sur le bon est MONTRÉ (lusParBon, affectation-donnees.js), jamais comparé.
    for (const f of ['js/modules/achatsfactures/affectation-etape.js', 'js/modules/achatsfactures/affectation-logique.js']) {
      const code = lire(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l)).join('\n');
      assert.ok(!/depot|dépôt|chantier_lu|norme_nom/i.test(code), f);
    }
  });

  test('TF-12 (166) le chantier lu en tête d’une facture sans bon : lu avec l’affectation ; vue absente ou panne : rien, SANS erreur ; les textes', async () => {
    const { luSurLaFacture, VUE_PROPOSITION_FACTURE } = await import('../js/modules/achatsfactures/affectation-donnees.js');
    const { MOTS_LU_FACTURE } = await import('../js/modules/achatsfactures/affectation-mots.js');
    assert.deepEqual(luSurLaFacture([{ chantier_lu: ' Villa ', chantier_propose_id: A, raison: null }]), { texte: 'Villa', raison: null, chantierId: A });
    assert.deepEqual(luSurLaFacture([{ chantier_lu: 'Villa', chantier_propose_id: null, raison: 'ambigu' }]), { texte: 'Villa', raison: 'ambigu', chantierId: null });
    for (const vide of [null, [], [{ chantier_lu: ' ' }], [{ chantier_lu: null, chantier_propose_id: A }]]) assert.equal(luSurLaFacture(vide), null);
    assert.deepEqual([null, 'inconnu', 'ambigu', 'ferme', 'depot', 'autre'].map((r) => MOTS_LU_FACTURE.lu('V', r).replace('Lu sur la facture : « V »', '')),
      ['', ' (aucun chantier de ce nom)', ' (plusieurs chantiers de ce nom)', ' (chantier fermé)', ' (pas un chantier)', '']);
    const rangee = { chantier_lu: 'Villa', chantier_propose_id: A };
    const client = (e = null) => ({ lire: async (t) => { if (t === VUE_PROPOSITION_FACTURE && e) throw e; return { lignes: t === VUE_PROPOSITION_FACTURE ? [rangee] : [], tronque: false }; } });
    assert.deepEqual((await creerDonneesAffectation({ client: client(), actions: {} }).lireAffectation('f1')).propositionFacture, [rangee]);
    const avertir = console.warn; console.warn = () => {};
    try {
      for (const e of [Object.assign(new Error('inconnue'), { statut: 404, codeServeur: 'relation_inconnue' }), new Error('panne')]) {
        const r = await creerDonneesAffectation({ client: client(e), actions: {} }).lireAffectation('f1');
        assert.deepEqual([r.absente, r.propositionFacture], [false, []]);
      }
    } finally { console.warn = avertir; }
  });

  test('NF-12 la table des Réglages : la vue par fournisseur ; absente ou fermée : l’ancienne ; les deux absentes : pas de section ; une panne reste une panne, jamais un repli', async () => {
    const essai = async (reponses) => {
      const appels = [];
      // 177 : la vue des liens est lue d'abord ; ici, base sans 177 (absente), sauf si l'essai la donne.
      const lire = async (vue, o) => { if (vue === VUE_CHOIX_RETENUS && !(vue in reponses)) throw absente; appels.push([vue, o.colonnes, o.tri]); const r = reponses[vue]; if (r instanceof Error) throw r; return { lignes: r, tronque: false }; };
      try { return { appels, r: await creerDonneesAffectation({ client: { lire }, actions: {} }).lireNomsLus() }; } catch (e) { return { appels, erreur: e.message }; }
    };
    const absente = Object.assign(new Error('inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
    const fermee = Object.assign(new Error('refusée'), { statut: 403, codeServeur: 'lecture_refusee' });
    const N = [{ id: 'n1', ecrit: 'Villa des Pins', fournisseur_id: A, fournisseur_nom: 'Fournisseur A' }];
    const neuve = await essai({ [VUE_NOMS_LUS_FOURNISSEURS]: N });
    assert.deepEqual(neuve, { appels: [[VUE_NOMS_LUS_FOURNISSEURS, [...COLONNES_NOMS_LUS, 'fournisseur_id', 'fournisseur_nom'], ['ecrit', 'fournisseur_nom', 'id']]], r: { absente: false, parFournisseur: true, noms: N } });
    assert.deepEqual(COLONNES_NOMS_LUS_FOURNISSEURS.slice(-2), ['fournisseur_id', 'fournisseur_nom']);
    for (const e of [absente, fermee]) {
      const repli = await essai({ [VUE_NOMS_LUS_FOURNISSEURS]: e, [VUE_NOMS_LUS]: [{ id: 'n1' }] });
      assert.deepEqual([repli.r, repli.appels[1]], [{ absente: false, parFournisseur: false, noms: [{ id: 'n1' }] }, [VUE_NOMS_LUS, COLONNES_NOMS_LUS, ['ecrit', 'id']]]);
    }
    assert.deepEqual((await essai({ [VUE_NOMS_LUS_FOURNISSEURS]: absente, [VUE_NOMS_LUS]: absente })).r, { absente: true, parFournisseur: false, noms: [] });
    // 177 : la vue des liens, avec l'étoile et les compteurs ; en panne : une panne, jamais un repli.
    const liens = [{ id: 'l1', case_code: 'agence', ecrit: '1 rue du Dépôt', nb_valides: 2, nb_autres: 1, mode_ia: 'manuel' }];
    assert.deepEqual(await essai({ [VUE_CHOIX_RETENUS]: liens }), { appels: [[VUE_CHOIX_RETENUS, COLONNES_CHOIX_RETENUS, ['ecrit', 'fournisseur_nom', 'id']]], r: { absente: false, parFournisseur: true, avecCompteurs: true, noms: liens } });
    assert.equal((await essai({ [VUE_CHOIX_RETENUS]: new Error('panne'), [VUE_NOMS_LUS_FOURNISSEURS]: N })).erreur, 'panne');
    const panne = await essai({ [VUE_NOMS_LUS_FOURNISSEURS]: new Error('panne'), [VUE_NOMS_LUS]: N });
    assert.deepEqual([panne.erreur, panne.appels.length], ['panne', 1]);
  });

  test('C12 les lectures : les propositions sont lues avec l’affectation ; vue absente ou panne : aucune proposition, SANS erreur ; table des Réglages : absente ou lue', async () => {
    const appels = [];
    const client = (absentes = [], pannes = []) => ({ lire: async (t, o) => {
      appels.push([t, o.filtres ?? null]);
      if (absentes.includes(t)) throw Object.assign(new Error('inconnue'), { statut: 404, codeServeur: 'relation_inconnue' });
      if (pannes.includes(t)) throw new Error('panne');
      return { lignes: t === VUE_PROPOSITIONS ? [{ bon_numero: '8812', chantier_propose_id: A }] : t === VUE_NOMS_LUS ? [{ id: 'n1', ecrit: 'Villa' }] : [], tronque: false };
    } });
    const r = await creerDonneesAffectation({ client: client(), actions: {} }).lireAffectation('f1');
    assert.deepEqual([r.absente, r.propositions], [false, [{ bon_numero: '8812', chantier_propose_id: A }]]);
    assert.deepEqual(appels.find((a) => a[0] === VUE_PROPOSITIONS), [VUE_PROPOSITIONS, [['facture_id', 'eq', 'f1']]]);
    const avertir = console.warn; console.warn = () => {};
    try {
      for (const c of [client([VUE_PROPOSITIONS]), client([], [VUE_PROPOSITIONS])]) {
        const s = await creerDonneesAffectation({ client: c, actions: {} }).lireAffectation('f1');
        assert.deepEqual([s.absente, s.propositions], [false, []]);
      }
    } finally { console.warn = avertir; }
    assert.deepEqual(await creerDonneesAffectation({ client: client([VUE_CHOIX_RETENUS, VUE_NOMS_LUS_FOURNISSEURS, VUE_NOMS_LUS]), actions: {} }).lireNomsLus(), { absente: true, parFournisseur: false, noms: [] });
    assert.deepEqual(await creerDonneesAffectation({ client: client([VUE_CHOIX_RETENUS, VUE_NOMS_LUS_FOURNISSEURS]), actions: {} }).lireNomsLus(), { absente: false, parFournisseur: false, noms: [{ id: 'n1', ecrit: 'Villa' }] });
    await assert.rejects(creerDonneesAffectation({ client: client([VUE_CHOIX_RETENUS, VUE_NOMS_LUS_FOURNISSEURS], [VUE_NOMS_LUS]), actions: {} }).lireNomsLus());
    const gestes = [];
    await creerDonneesAffectation({ client: client(), actions: { appelerActionMetier: async (n, c) => { gestes.push([n, c]); } } }).retirerNomLu('n1');
    await creerDonneesAffectation({ client: client(), actions: { appelerActionMetier: async (n, c) => { gestes.push([n, c]); } } }).reglerModeLien('n1', 'sans_ia', 'manuel');
    assert.deepEqual(gestes, [['retirer_nom_chantier_lu', { id: 'n1' }], ['regler_mode_choix_ia', { id: 'n1', mode: 'sans_ia', mode_vu: 'manuel' }]]);
  });
});

// 220 (26/12/2026) : les personnes écrites sur les bons (rangement seulement : la base décide).
test('R2-2 R2-6 R2-8 personnes lues : rangées par bon, étoiles sans automatique, les chantiers du jour en haut dans l’ordre donné (un terminé n’y est pas)', async () => {
  const { personnesDeFacture, liensPersonnes, duJour, dateDuBon } = await import('../js/modules/achatsfactures/personnes-lues.js');
  const p1 = { source: 'tiers', ref: 'p1', nom: 'Bruno Lefèvre' };
  const lu = personnesDeFacture({ ok: true, personnes: [p1], bons: [{ bon: '12', texte: 'PRIS PAR BRUNO', raison: 'sans_ia', lien_id: 'l1', personne: null }] });
  assert.deepEqual([...lu.parBon.keys()], ['12']);
  assert.deepEqual(liensPersonnes(lu).map((l) => [l.endroit, l.mode_ia, l.sansAuto]), [['bon:12', 'sans_ia', true]]);
  assert.equal(personnesDeFacture(null), null);
  assert.equal(personnesDeFacture({ ok: true }), null); // réponse vide : rien à montrer, pas de second dessin
  assert.equal(personnesDeFacture({ ok: true, personnes: [p1], bons: [] }), null);
  assert.deepEqual(liensPersonnes(null), []);
  const ouverts = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const r = duJour({ ids: ['c', 'termine', 'a'] }, ouverts);
  assert.deepEqual([r.enHaut.map((c) => c.id), r.reste.map((c) => c.id)], [['c', 'a'], ['b']]);
  assert.equal(dateDuBon({ date: '2026-03-19' }), '19/03/2026');
  assert.equal(dateDuBon({ date: '19/03' }), null);
  // Le trait « fin des favoris » reste quand le dernier favori monte dans le groupe du jour.
  const favoris = [{ id: 'f1', favori: true }, { id: 'f2', favori: true, finFavoris: true }, { id: 'x' }];
  assert.deepEqual(duJour({ ids: ['f2'] }, favoris).reste.map((c) => [c.id, Boolean(c.finFavoris)]), [['f1', true], ['x', false]]);
});
