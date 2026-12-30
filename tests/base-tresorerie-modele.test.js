// Migration 122 (Trésorerie « nouveau modèle », brief T1) : contrôles de TEXTE des fichiers, sans base (la coche « Tests » n'a pas de PostgreSQL).
// La preuve dans la base elle-même vit dans outils/base/tests/122_tresorerie_modele_neuf.sql et outils/base/tester-tresorerie-rejeu.mjs (sur le Mac).
// Aucun réseau, aucune base, aucun secret, aucune donnée réelle.
import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { contientNomClientEssai } from './_nom-client-essai.js';

const RACINE = new URL('../', import.meta.url);
const DOSSIER = new URL('outils/base/', RACINE);
const lire = (f) => readFileSync(new URL(f, DOSSIER), 'utf8');
const MIGRATION = lire('migrations/122_tresorerie_modele_neuf.sql');
const REVENIR = lire('scripts/122-revenir.sql');
const M082 = lire('migrations/082_tresorerie.sql');
const code = (t) => t.split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
const CODE = code(MIGRATION);

function fichiers(dossier, sortie = []) {
  for (const n of readdirSync(dossier)) {
    if (n === 'node_modules' || n === '.git' || n === 'captures') continue;
    // Copie générée (ignorée par git) de functions/ et js/, déjà parcourus : un autre fichier de la même série l'efface et la refait pendant ce parcours (ENOENT sur GitHub).
    if (n === 'serveur' && dossier.pathname.endsWith('/functions-plateforme/')) continue;
    const p = new URL(n + (statSync(new URL(n, dossier)).isDirectory() ? '/' : ''), dossier);
    if (statSync(p).isDirectory()) fichiers(p, sortie); else sortie.push(p);
  }
  return sortie;
}

describe('122 : le fichier de la migration', () => {
  test('T1-14 aucun « security definer », aucune suppression, aucun vidage, aucune table ni fonction retirée', () => {
    for (const mot of [/security\s+definer/i, /delete\s+from/i, /drop\s+table/i, /truncate/i, /drop\s+function/i, /drop\s+column/i]) {
      assert.doesNotMatch(CODE, mot, `122 contient ${mot}`);
      assert.doesNotMatch(code(REVENIR), mot, `122-revenir contient ${mot}`);
    }
    assert.doesNotMatch(CODE, /create\s+(or\s+replace\s+)?function\s+public\.tresorerie_(reprise_nom|nom_simple)\b/i);
  });

  test('T1-14 personne_id est la PREMIÈRE colonne ajoutée (repère de la reprise R7), les quatre sont facultatives', () => {
    const ajouts = [...CODE.matchAll(/add column if not exists (\w+) (\w+)/g)].map((m) => `${m[1]} ${m[2]}`);
    assert.deepEqual(ajouts, ['personne_id uuid', 'sens text', 'fournisseur_id uuid', 'organisation_id uuid']);
    assert.doesNotMatch(CODE, /add column[^;]*not null/i);
  });

  test('T1-3 les règles : la vieille est retirée et jamais reposée, les neuves sont écrites comme au brief', () => {
    assert.match(CODE, /drop constraint if exists tresorerie_lignes_societe_ou_facture;/);
    assert.doesNotMatch(CODE, /add constraint tresorerie_lignes_societe_ou_facture/);
    assert.match(CODE, /check \(num_nonnulls\(fournisseur_id, personne_id, organisation_id\) <= 1\)/);
    assert.match(CODE, /\(sens is null and num_nonnulls\(fournisseur_id, personne_id, organisation_id\) = 0 and \(societe_id is not null or facture_id is not null\)\)/);
    assert.match(CODE, /\(sens is not null and num_nonnulls\(fournisseur_id, personne_id, organisation_id\) = 1 and societe_id is null and facture_id is null\)/);
    assert.match(CODE, /check \(sens is null or not avoir\)/);
  });

  test('T1-5 le sens n\'a que les deux mots de la société, aucun mot de métier nouveau', () => {
    assert.match(CODE, /'sens is null or sens = any \(array\[''client'', ''fournisseur''\]\)'/);
    for (const mot of ['encaissement', 'decaissement', 'debit', 'credit', 'depense', 'recette']) {
      assert.doesNotMatch(CODE, new RegExp(`'${mot}'`, 'i'), `mot de métier nouveau : ${mot}`);
    }
  });

  test('T1-4 les trois clés étrangères passent par (espace_id, id) ; la vue ne joint qu\'en jointure externe', () => {
    assert.match(CODE, /foreign key \(espace_id, fournisseur_id\) references public\.fournisseurs \(espace_id, id\)/);
    assert.match(CODE, /foreign key \(espace_id, personne_id\) references public\.crmsql_personnes \(espace_id, id\)/);
    assert.match(CODE, /foreign key \(espace_id, organisation_id\) references public\.crmsql_organisations \(espace_id, id\)/);
    const jointures = [...CODE.matchAll(/(left )?join public\.(fournisseurs|crmsql_personnes|crmsql_organisations) /g)];
    assert.equal(jointures.length, 3);
    for (const j of jointures) assert.ok(j[1], 'jointure externe');
  });

  test('T1-12 la vue garde les mêmes colonnes que 082 : mêmes noms, même ordre', () => {
    const noms = (t) => {
      const i = t.indexOf('select e.id as echeance_id');
      const j = t.indexOf('from public.tresorerie_echeances e', i);
      return [...t.slice(i, j).matchAll(/ as (\w+)/g)].map((m) => m[1]);
    };
    assert.deepEqual(noms(CODE), noms(code(M082)));
    assert.ok(noms(CODE).length >= 15, 'les colonnes de la sous-requête sont bien lues');
  });

  test('T1-6 la fonction neuve : sans moyen, sept refus, borne haute, droits de porte seulement', () => {
    assert.match(CODE, /tresorerie_ajouter_mouvement\(p_sens text, p_fournisseur_id uuid, p_personne_id uuid, p_organisation_id uuid, p_montant numeric, p_echeance date\)/);
    assert.doesNotMatch(CODE, /p_moyen/);
    for (const d of ['sens_invalide', 'avec_qui_obligatoire', 'avec_qui_unique', 'fiche_introuvable', 'fiche_archivee', 'montant_invalide', 'date_obligatoire']) {
      assert.ok(CODE.includes(`'${d}'`), `${d} manque`);
    }
    assert.match(CODE, /p_montant >= 10000000000/);
    assert.match(CODE, /grant execute on function %s to porte/);
    assert.doesNotMatch(CODE, /grant[^;]*to[^;]*(robot_|indicateurs|public)/i);
  });

  test('T1-14 la fonction neuve n\'est citée que par la porte du serveur, ses essais et, côté écran, par UN SEUL fichier de D2b (chemins complets, plus de nom de fichier seul)', () => {
    // D2a (19/12/2026) : la porte du serveur et ses essais. D2b (19/12/2026, mineur M1 de la relecture de D2a) : la liste est par CHEMIN COMPLET ; sous js/, seuls les fichiers de D2b y ont droit.
    const serveur = ['functions/src/base/tresorerie-base.js', 'functions/src/base/tresorerie-ecritures.js'];
    const ecransD2b = ['js/modules/tresorerie/logique-fenetres.js'];   // seul le fichier des textes et des noms de portes cite la fonction (ACTIONS_ECRITURE) ; les autres fichiers de D2b passent par ce nom
    const basenomsEssais = ['base-tresorerie-modele.test.js', '122_tresorerie_modele_neuf.sql', '122_tresorerie_modele_neuf.sql', '122-revenir.sql', 'tester-tresorerie-rejeu.mjs', '82_tresorerie.sql', '83_tresorerie_pont.sql',
      'tresorerie-base.js', 'tresorerie-ecritures.js', 'tresorerie-mouvement-porte.test.js', 'tresorerie-fenetres-porte.test.js', 'tresorerie-porte.test.js', 'tester-tresorerie-ecriture.mjs', 'tester-tresorerie-prevision.mjs', '252_tresorerie_note.sql'];   // 252 : son essai crée un mouvement pour lui saisir N° et date (30/12/2026)
    const nomsDeBase = [...basenomsEssais, 'tresorerie-ajout.spec.js', '_tresorerie-faux.js', 'tresorerie-avec-qui-logique.test.js', 'tresorerie-note.test.js', 'tresorerie-barre.spec.js', 'tresorerie-solde-a-venir.spec.js'];
    const permis = (rel) => serveur.includes(rel) || ecransD2b.includes(rel)
      || ((rel.startsWith('tests/') || rel.startsWith('outils/base/')) && nomsDeBase.includes(rel.split('/').at(-1)))
      || rel.startsWith('outils/base/migrations/122_');
    for (const d of ['functions/', 'functions-plateforme/', 'js/', 'tests/', 'outils/']) {
      let dossier;
      try { dossier = new URL(d, RACINE); statSync(dossier); } catch { continue; }
      for (const f of fichiers(dossier)) {
        if (!/\.(js|mjs|cjs|sql|html|json)$/.test(f.pathname)) continue;
        const rel = f.pathname.slice(RACINE.pathname.length);
        if (!readFileSync(f, 'utf8').includes('tresorerie_ajouter_mouvement')) continue;
        assert.ok(permis(rel), `${rel} cite tresorerie_ajouter_mouvement`);
        if (rel.startsWith('js/')) assert.ok(ecransD2b.includes(rel), `${rel} : sous js/, seul le fichier des noms de portes (D2b) y a droit`);
      }
    }
  });

  test('T1-14 T1-19 aucun nom de client ni prénom ; l\'en-tête ne dit pas « installée » ; la fiche des sociétés dit « À SUPPRIMER »', () => {
    for (const [nom, t] of [['122', MIGRATION], ['122-revenir', REVENIR]]) {
      assert.equal(contientNomClientEssai(t), false, `${nom} : nom du client d'essai`);
      assert.doesNotMatch(t.replace(/a_valider_par_jerome/g, ''), /installée/i, `${nom} contient « installée »`);
      assert.doesNotMatch(t, /@(gmail|outlook|hotmail)\./i);
    }
    assert.match(CODE, /comment on table public\.tresorerie_societes is\s+'À SUPPRIMER pour les mouvements/);
    assert.match(CODE, /explication = excluded\.explication/);
  });

  test('T1-17 le retour arrière remet la vue de 082 mot pour mot et retire le droit de la fonction, sans rien effacer', () => {
    const vue = (t) => { const i = t.indexOf('create or replace view public.tresorerie_v_echeances'); return t.slice(i, t.indexOf('  ) x;', i)).replace(/\s+/g, ' '); };
    assert.equal(vue(code(REVENIR)), vue(code(M082)));
    assert.match(code(REVENIR), /revoke all on function %s from porte/);
  });
});

describe('082 : la reprise R7 (troisième reprise de REGLES.md)', () => {
  test('T1-14 la règle « société OU facture » n\'est reposée que si personne_id n\'existe pas ; rien d\'autre ne change', () => {
    const bloc = `do $r7$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.tresorerie_lignes'::regclass and attname = 'personne_id' and not attisdropped) then
    alter table public.tresorerie_lignes add constraint tresorerie_lignes_societe_ou_facture check (societe_id is not null or facture_id is not null);
  end if;
end $r7$;`;
    assert.ok(M082.includes(bloc), 'le bloc R7 est là, tel quel');
    assert.equal((M082.match(/add constraint tresorerie_lignes_societe_ou_facture/g) || []).length, 1, 'une seule pose, dans le bloc');
    assert.match(M082, /REPRISE R7 \(T1\) : .*T1 \(122\)/);
  });

  test('REGLES.md : troisième reprise, ligne de 122, phrase de rejeu', () => {
    const regles = lire('REGLES.md');
    assert.match(regles, /Troisième reprise : 082 pour T1 \(122\)/);
    assert.match(regles, /suivi_enregistrer/);
    const ligne = regles.split('\n').find((l) => l.startsWith('| `migrations/122_tresorerie_modele_neuf.sql`'));
    assert.ok(ligne, 'la ligne de 122 dans « Les fichiers »');
    assert.doesNotMatch(ligne, /Installée|INSTALLÉE/);
    assert.match(ligne, /rejouer 083 et la suite jusqu'à la 122/);
  });

  test('T1-16 le compte des règles de sauvegarde reste à six (aucune table tresorerie_ neuve)', () => {
    assert.doesNotMatch(CODE, /create table/i);
    const serveur = readFileSync(new URL('functions/src/base/tresorerie-base.js', RACINE), 'utf8');
    assert.match(serveur, /export const SAUVEGARDE_REGLES_ATTENDUES = 6;/);
  });
});
