// Modules réservés au titulaire (16/12/2026, PR A) : le script scripts/modules-jerome-seul.js, contre un Firestore SIMULÉ (aucun réseau, aucune adresse réelle).
//  MJ11 essai à blanc sans écriture ; --oui n'écrit que le champ ; chaque refus ; avertissement « listes différentes » en nombres seulement ; aucune adresse dans la sortie.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { principal, lireArguments, ecrireChamp, lireFiche, verifierApresEcriture, CHAMP, TEXTE_FICHE_CHANGEE } from '../scripts/modules-jerome-seul.js';

const ACHATS = ['achatsfactures', 'tableauachats', 'achatschantiers', 'achatsfournisseurs', 'achatsarticles'];
const TITULAIRE = 'titulaire@exemple.test';
const AUTRE = 'second@exemple.test';
const ECRAN = () => ({ personnes: [{ email: TITULAIRE, nom: 'Titulaire' }], comptes_jerome_seul: [TITULAIRE], modules: ['affaires', 'projets', ...ACHATS] });
const MAISON = () => ({ comptes_autorises: [TITULAIRE, AUTRE], comptes_jerome_seul: [TITULAIRE] });
const PROJET = ['projet', 'essai'].join('-');

/** Firestore simulé : deux fiches, un updateTime, les écritures notées (champ et masque). `change` : la fiche change avant l'écriture. */
function simuler({ ecran = ECRAN(), maison = MAISON(), change = false, abime = null } = {}) {
  const etat = { ecran, maison, updateTime: '2026-12-16T10:00:00.000000Z', ecritures: [], sorties: [] };
  return {
    etat,
    options: {
      lireJeton: () => 'jeton-essai',
      lire: async ({ document }) => ({ fiche: etat[document] === null ? null : structuredClone(etat[document]), updateTime: etat[document] ? etat.updateTime : null }),
      ecrire: async ({ reserves, updateTime }) => {
        if (change || updateTime !== etat.updateTime) throw new Error(TEXTE_FICHE_CHANGEE);
        etat.ecritures.push({ reserves });
        if (reserves === null) delete etat.ecran[CHAMP]; else etat.ecran[CHAMP] = reserves;
        if (abime) abime(etat.ecran);
      },
      afficher: (t) => etat.sorties.push(t),
    },
  };
}
const lancer = (args, s) => principal(['--projet', PROJET, ...args], s.options);
const sansAdresse = (s) => assert.ok(!s.etat.sorties.join('\n').includes('@'), `aucune adresse dans la sortie :\n${s.etat.sorties.join('\n')}`);

describe('MJ11 script modules-jerome-seul (Firestore simulé)', () => {
  test('MJ11 essai à blanc : rien n\'est écrit, le résumé dit ce qui changerait', async () => {
    const s = simuler();
    assert.equal(await lancer(['--modules', ACHATS.join(',')], s), 'essai');
    assert.equal(s.etat.ecritures.length, 0);
    assert.equal(s.etat.ecran[CHAMP], undefined);
    assert.match(s.etat.sorties.join('\n'), /Essai à blanc/);
    sansAdresse(s);
  });

  test('MJ11 --oui : seul le champ `modules_jerome_seul` est écrit (les autres champs identiques) ; --retirer le retire ; --afficher n\'écrit rien', async () => {
    const s = simuler();
    const avant = structuredClone(s.etat.ecran);
    assert.equal(await lancer(['--modules', ACHATS.join(','), '--oui'], s), 'ecrit');
    assert.deepEqual(s.etat.ecritures, [{ reserves: ACHATS }]);
    assert.deepEqual(s.etat.ecran, { ...avant, [CHAMP]: ACHATS });
    assert.equal(await lancer(['--afficher'], s), 'affiche');
    assert.equal(s.etat.ecritures.length, 1);
    assert.match(s.etat.sorties.join('\n'), /achatsfactures/);
    assert.equal(await lancer(['--retirer', '--oui'], s), 'ecrit');
    assert.deepEqual(s.etat.ecran, avant);
    sansAdresse(s);
  });

  test('MJ11 l\'écriture réelle (REST) : PATCH avec le masque du seul champ et la précondition updateTime ; conflit = « relance »', async () => {
    const appels = [];
    const requete = async (url, init) => { appels.push({ url, init }); return { status: 200, json: async () => ({}) }; };
    await ecrireChamp({ projet: PROJET, jeton: 'j', reserves: ACHATS, updateTime: 'T1', requete });
    const u = new URL(appels[0].url);
    assert.equal(appels[0].init.method, 'PATCH');
    assert.deepEqual(u.searchParams.getAll('updateMask.fieldPaths'), [CHAMP]);
    assert.equal(u.searchParams.get('currentDocument.updateTime'), 'T1');
    assert.ok(u.pathname.endsWith('/reglages_maison/ecran'));
    assert.deepEqual(Object.keys(JSON.parse(appels[0].init.body).fields), [CHAMP]);
    await ecrireChamp({ projet: PROJET, jeton: 'j', reserves: null, updateTime: 'T1', requete });
    assert.deepEqual(JSON.parse(appels[1].init.body).fields, {}, 'retirer = masque sans valeur (champ supprimé), jamais un set');
    const conflit = async () => ({ status: 400, json: async () => ({ error: { status: 'FAILED_PRECONDITION' } }) });
    await assert.rejects(ecrireChamp({ projet: PROJET, jeton: 'j', reserves: ACHATS, updateTime: 'T1', requete: conflit }), { message: TEXTE_FICHE_CHANGEE });
    await assert.rejects(ecrireChamp({ projet: PROJET, jeton: 'j', reserves: ACHATS, updateTime: null, requete }), /sans date/);
  });

  test('MJ11 refus (rien n\'est écrit) : « console », module inconnu, fiche ecran absente, sans champ `modules`, comptes vides (ecran ou maison), Achats partiel sans --forcer, fiche changée', async () => {
    const cas = [
      [['--modules', 'console', '--oui'], {}, /Console/],
      [['--modules', 'inconnu', '--oui'], {}, /inconnu/],
      [['--modules', 'devis', '--oui'], { ecran: null }, /absente/],
      [['--modules', 'devis', '--oui'], { ecran: { ...ECRAN(), modules: undefined } }, /pas de champ « modules »/],
      [['--modules', 'devis', '--oui'], { ecran: { ...ECRAN(), comptes_jerome_seul: [] } }, /vide dans la fiche « ecran »/],
      [['--modules', 'devis', '--oui'], { maison: { comptes_jerome_seul: [] } }, /fiche « maison »/],
      [['--modules', 'devis', '--oui'], { maison: null }, /fiche « maison »/],
      [['--modules', 'achatsfactures', '--oui'], {}, /partielle du bloc Achats \(1 sur 5\)/],
      // Doublons : un même module répété 5 fois compte pour UN seul (relecture Fable du 16/12) : toujours partiel, toujours refusé sans --forcer.
      [['--modules', Array(5).fill('achatsfactures').join(','), '--oui'], {}, /partielle du bloc Achats \(1 sur 5\)/],
      [['--modules', 'devis', '--oui'], { ecran: { ...ECRAN(), modules: 'affaires' } }, /n'est pas une liste/],
      [['--modules', 'devis', '--oui'], { ecran: { ...ECRAN(), modules: { a: 'affaires' } } }, /n'est pas une liste/],
      [['--modules', 'achatsfactures,tableauachats,achatschantiers,achatsarticles', '--oui'], {}, /4 sur 5/],
      [['--modules', ACHATS.join(','), '--oui'], { change: true }, /a changé/],
    ];
    for (const [args, opts, motif] of cas) {
      const ecran = opts.ecran === undefined ? ECRAN() : opts.ecran;
      if (ecran && 'modules' in ecran && ecran.modules === undefined) delete ecran.modules;
      const s = simuler({ ...opts, ecran });
      await assert.rejects(lancer(args, s), motif, JSON.stringify(args));
      assert.equal(s.etat.ecritures.length, 0, JSON.stringify(args));
      if (s.etat.ecran) assert.equal(s.etat.ecran[CHAMP], undefined);
      sansAdresse(s);
    }
    // --forcer lève le refus « Achats partiel » (avec un avertissement), jamais les autres.
    const f = simuler();
    assert.equal(await lancer(['--modules', 'achatsfactures', '--oui', '--forcer'], f), 'ecrit');
    assert.match(f.etat.sorties.join('\n'), /partielle du bloc Achats.*--forcer/);
    await assert.rejects(lancer(['--modules', 'console', '--oui', '--forcer'], simuler()), /Console/);
    assert.throws(() => lireArguments(['--projet', PROJET]), /UNE seule demande/);
    assert.throws(() => lireArguments(['--projet', PROJET, '--modules', 'devis', '--retirer']), /UNE seule demande/);
    assert.throws(() => lireArguments(['--projet', 'X', '--afficher']), /--projet/);
    assert.deepEqual(lireArguments(['--projet', PROJET, '--modules', 'devis, devis,affaires,devis']).modules, ['devis', 'affaires'], 'doublons retirés à la lecture');
  });

  test('MJ11 relecture après l\'écriture : le résultat affiché est mesuré ; une différence (autre champ ou valeur) = erreur claire, sans valeur affichée', async () => {
    const s = simuler();
    assert.equal(await lancer(['--modules', ACHATS.join(','), '--oui'], s), 'ecrit');
    assert.match(s.etat.sorties.join('\n'), /Vérifié en relisant la fiche : 4 champ\(s\), 3 autre\(s\) champ\(s\) identiques ; modules réservés relus : achatsfactures/);
    sansAdresse(s);
    // Un autre champ a bougé pendant l'écriture : erreur, son NOM seulement (jamais sa valeur).
    const a = simuler({ abime: (f) => { f.personnes = [{ email: AUTRE }]; } });
    await assert.rejects(lancer(['--modules', ACHATS.join(','), '--oui'], a), (e) => /1 autre\(s\) champ\(s\).*personnes/.test(e.message) && !e.message.includes('@'));
    // La valeur relue n'est pas celle écrite.
    const v = simuler({ abime: (f) => { f[CHAMP] = ['devis']; } });
    await assert.rejects(lancer(['--modules', ACHATS.join(','), '--oui'], v), /relu ne vaut pas la valeur écrite/);
    // Retrait : le champ encore présent = erreur.
    const r = simuler({ ecran: { ...ECRAN(), [CHAMP]: ACHATS }, abime: (f) => { f[CHAMP] = ACHATS; } });
    await assert.rejects(lancer(['--retirer', '--oui'], r), /encore présent/);
    // Fiche disparue à la relecture.
    assert.throws(() => verifierApresEcriture({ avant: ECRAN(), apres: null, reserves: ACHATS }), /introuvable/);
    // L'ordre des clés d'une carte ne compte pas.
    const avant = { modules: ['devis'], carte: { a: 1, b: 2 } };
    assert.match(verifierApresEcriture({ avant, apres: { carte: { b: 2, a: 1 }, modules: ['devis'], [CHAMP]: ['devis'] }, reserves: ['devis'] }), /2 autre\(s\) champ\(s\) identiques/);
  });

  test('MJ11 lireFiche (REST simulé) : 404 = fiche absente ; 200 = champs convertis et updateTime ; autre statut = refus', async () => {
    const appels = [];
    const rep = (status, corps) => async (url, init) => { appels.push({ url, init }); return { status, json: async () => corps }; };
    assert.deepEqual(await lireFiche({ projet: PROJET, jeton: 'j', document: 'ecran', requete: rep(404, {}) }), { fiche: null, updateTime: null });
    const lu = await lireFiche({ projet: PROJET, jeton: 'j', document: 'maison', requete: rep(200, {
      fields: { modules: { arrayValue: { values: [{ stringValue: 'devis' }] } }, n: { integerValue: '3' } }, updateTime: '2026-12-16T10:00:00Z',
    }) });
    assert.deepEqual(lu, { fiche: { modules: ['devis'], n: 3 }, updateTime: '2026-12-16T10:00:00Z' });
    assert.equal(appels[1].init.method, 'GET');
    assert.ok(new URL(appels[1].url).pathname.endsWith('/reglages_maison/maison'));
    assert.deepEqual(await lireFiche({ projet: PROJET, jeton: 'j', document: 'ecran', requete: rep(200, {}) }), { fiche: {}, updateTime: null });
    await assert.rejects(lireFiche({ projet: PROJET, jeton: 'j', document: 'ecran', requete: rep(403, { error: { status: 'PERMISSION_DENIED' } }) }), /PERMISSION_DENIED/);
  });

  test('MJ11 avertissements sans refus : listes comptes_jerome_seul différentes (nombres seulement), module dépendant entraîné, groupe du menu en partie', async () => {
    const s = simuler({ maison: { comptes_jerome_seul: [TITULAIRE, AUTRE] } });
    assert.equal(await lancer(['--modules', 'affaires'], s), 'essai');
    const sortie = s.etat.sorties.join('\n');
    assert.match(sortie, /diffèrent \(écran : 1 compte\(s\), maison : 2 compte\(s\), en commun : 1\)/);
    assert.match(sortie, /dépendent d'un module réservé, cachés aussi : projets/);
    sansAdresse(s);
    const g = simuler({ ecran: { ...ECRAN(), modules: ['affaires', 'projets', 'devis'] } });
    await lancer(['--modules', 'projets'], g);
    assert.match(g.etat.sorties.join('\n'), /groupe du menu « Affaires et projets » n'est réservé qu'en partie \(1 module\(s\) sur 2/);
    // Le bloc Devis (`siActif`) n'existe au menu que si les Visites sont allumées.
    const avec = simuler({ ecran: { ...ECRAN(), modules: ['devis', 'visites'] } });
    await lancer(['--modules', 'visites'], avec);
    assert.match(avec.etat.sorties.join('\n'), /groupe du menu « Devis » n'est réservé qu'en partie \(1 module\(s\) sur 2/);
    const sans = simuler({ ecran: { ...ECRAN(), modules: ['devis', 'devisbase'] } });
    await lancer(['--modules', 'devisbase'], sans);
    assert.doesNotMatch(sans.etat.sorties.join('\n'), /groupe du menu « Devis »/);
    // Listes identiques (casse et espaces ignorés) : aucun avertissement de listes.
    const m = simuler({ maison: { comptes_jerome_seul: ['  Titulaire@Exemple.TEST '] } });
    await lancer(['--modules', ACHATS.join(',')], m);
    assert.ok(!/diffèrent/.test(m.etat.sorties.join('\n')));
  });
});
