// AF3b (16/12/2026) : la logique pure de l'étape « Chantiers » (affectation-logique.js) et les règles statiques de ses fichiers (mots interdits, aucun calcul d'héritage).
// Données inventées (dépôt public) : « chantier A », « chantier B », montants à partir de 100 €.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { endroitsOu, valeurFacture, etatCaseFacture, etatCaseBon, groupesEtape, partsDeLigne, pourcentageChantiers, resteAChoisir, choixPlusBas, choixOrphelins,
  libelleDestination, destinationsFacture, chantiersOuverts, entreesFixes, corpsAffectation, blocageAffectation, caseDeLaLigne } from '../js/modules/achatsfactures/affectation-logique.js';
import { MOTS_ETAPE, MESSAGES_AFFECTATION, MOTS_OU, phraseReste, phraseChoixPlusBas, phraseChoixARevoir } from '../js/modules/achatsfactures/affectation-mots.js';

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
    assert.equal(phraseReste(3), 'Reste : 3 lignes à choisir');
    assert.equal(phraseReste(1), 'Reste : 1 ligne à choisir');
    assert.equal(phraseReste(0), '');
  });

  test('AF3b.11 les destinations de toute la facture : chantiers puis Stock, Aucun chantier, À choisir, sans doublon ; les mots viennent de affectation-mots.js', () => {
    const d = destinationsFacture([rang({ ou: 'aucun' }), rang({ ou: 'chantier', chantier_id: B }), rang({ ou: 'chantier', chantier_id: A }), rang({ ou: 'chantier', chantier_id: B }), rang({ ou: 'stock' })]);
    assert.deepEqual(d.map((x) => libelleDestination(x.reponse, x.chantier_id, nom)), ['chantier B', 'chantier A', 'Stock', 'Aucun chantier']);
    assert.equal(libelleDestination('a_choisir', null, nom), MOTS_OU.a_choisir);
    assert.equal(libelleDestination('a_choisir', null, nom, { minuscule: true }), 'à choisir');
    assert.deepEqual(partsDeLigne([rang({ ligne_id: 'l1' }), rang({ ligne_id: 'l2' }), { rangee: 'reste', ligne_id: null }], 'l1').length, 1);
  });

  test('AF3b.13 une facture rejetée ou archivée : cases grisées, la phrase de la porte (« rejetée », jamais « refusée »)', () => {
    assert.equal(blocageAffectation({ statut: 'refusee' }), 'facture_refusee');
    assert.equal(blocageAffectation({ statut: 'acceptee', archivee_le: '2026-12-01' }), 'facture_archivee');
    assert.equal(blocageAffectation({ statut: 'a_valider' }), null);
    assert.equal(MESSAGES_AFFECTATION.facture_refusee, 'Cette facture est rejetée : son affectation ne se change plus.');
  });

  test('AF3b.22 aucun mot interdit, aucun prénom (liste de prénoms courants) dans les fichiers neufs de l’étape ; aucun calcul d’héritage ; les mots viennent de affectation-mots.js', () => {
    const fichiers = ['js/modules/achatsfactures/affectation-etape.js', 'js/modules/achatsfactures/affectation-logique.js', 'js/modules/achatsfactures/affectation-donnees.js'];
    const interdits = [/\bValider\b/, /\bAccepter\b/, /acceptée/i, /à valider/i, /\bRefuser\b/, /refusée/, /\bArchiver\b/, /\bArchives\b/, /Archivées/, /Kanban/, /Nouvelles factures/, /\bFrais\b/, /\bCharge\b/,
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
});
