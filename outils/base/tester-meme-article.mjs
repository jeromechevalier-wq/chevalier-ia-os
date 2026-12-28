#!/usr/bin/env node
// 243 : l'effet de « un numéro de bon n'est pas une référence » sur la RELECTURE d'une facture. Joue la VRAIE requête du serveur (SQL_LIENS_RELUS de functions/src/base/relecture-facture.js),
// sous le rôle porte, devant un PostgreSQL 17 JETABLE où le plan (outils/base/migrations) est installé. Données INVENTÉES. Lancé à part :   node outils/base/tester-meme-article.mjs
// Mêmes prudences que les autres essais : refuse PGHOST / DATABASE_URL, prise locale seulement, dossier temporaire rangé par base-jetable.js.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import baseJetable from './base-jetable.js';

if (process.env.PGHOST || process.env.PGHOSTADDR || process.env.DATABASE_URL) {
  console.error('Refus : PGHOST, PGHOSTADDR ou DATABASE_URL est défini. Ce script ne joue que sur une base jetable : retire ces variables.');
  process.exit(2);
}
const ICI = path.dirname(fileURLToPath(import.meta.url));
const BIN = process.env.PG_BIN || path.join(os.homedir(), 'Applications/Postgres.app/Contents/Versions/17/bin');
const ENV = { PATH: process.env.PATH || '/usr/bin:/bin', HOME: os.homedir(), TMPDIR: os.tmpdir(), LC_ALL: 'C' };
const lancer = (n, a) => spawnSync(path.join(BIN, n), a, { encoding: 'utf8', env: { ...ENV, PGOPTIONS: '-c client_min_messages=warning' } });

// La requête est lue dans le fichier du serveur (une suite de textes JavaScript) : sans charger le module, qui demande les paquets des fonctions.
const source = fs.readFileSync(path.join(ICI, '..', '..', 'functions', 'src', 'base', 'relecture-facture.js'), 'utf8');
const trouve = /export const SQL_LIENS_RELUS = ('[\s\S]*?where o\.article is not null');/.exec(source);
assert.ok(trouve, 'SQL_LIENS_RELUS introuvable dans relecture-facture.js');
const SQL_LIENS_RELUS = new Function(`return (${trouve[1]});`)();

const jetable = baseJetable.creer('ma-', { bin: BIN });
const racine = jetable.dossier;
const donnees = path.join(racine, 'd');
const port = 55001 + Math.floor(Math.random() * 4900);
const psql = (base, args) => lancer('psql', ['-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-h', racine, '-p', String(port), '-U', 'plan_admin', '-d', base, ...args]);
const reussir = (r, quoi) => { if (r.status !== 0) throw new Error(`${quoi}\n${r.stderr}${r.stdout}`); return r.stdout; };

let code = 0;
try {
  reussir(lancer('initdb', ['-D', donnees, '-U', 'plan_admin', '--auth=trust', '-E', 'UTF8', '--locale=C', '--no-instructions']), 'initdb');
  const dem = spawnSync(path.join(BIN, 'pg_ctl'), ['start', '-D', donnees, '-w', '-t', '60', '-l', path.join(racine, 'serveur.log'), '-o', `-k "${racine}" -p ${port} -c listen_addresses='' -c fsync=off`], { env: ENV, stdio: 'ignore' });
  assert.equal(dem.status, 0, 'démarrage de la base jetable');
  reussir(psql('postgres', ['-c', 'create database plan']), 'create database');
  for (const f of fs.readdirSync(path.join(ICI, 'migrations')).filter((x) => x.endsWith('.sql')).sort()) reussir(psql('plan', ['-f', path.join(ICI, 'migrations', f)]), f);

  const essai = path.join(racine, 'essai.sql');
  fs.writeFileSync(essai, `\\ir '${path.join(ICI, 'tests', 'aides.inc')}'
select public.preparer_espace('espace-a');
set role porte;
select pg_temp.entrer('espace-a', 'alice@exemple.test');
create temp table p (cle text, id uuid);
grant all on p to public;
insert into p select 'four', a.entreprise_id from public.creer_agence_et_fournisseur(pg_temp.siren('2432001') || '00012', null, 'Fournisseur Béton', 'Agence', 'Ville', 'alice@exemple.test') a;
create or replace function pg_temp.arrive(p_nom text, p_bons jsonb, p_ref text) returns void language plpgsql as $f$
declare v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, date_facture, montant_ht, montant_tva, montant_ttc, extraction)
  values ('Fournisseur Béton', p_nom, current_date - 5, 100, 20, 120, jsonb_build_object('numero', p_nom, 'fournisseur', jsonb_build_object('siren', pg_temp.siren('2432001')), 'bons', p_bons))
  returning id into v_f;
  perform public.remplacer_lignes_facture(v_f, jsonb_build_array(jsonb_build_object('reference_fournisseur', p_ref, 'designation', 'Béton C25', 'quantite', 1, 'unite', 'm3', 'montant_ht', 100)), 'n8n');
  perform pg_temp.redevenir('porte', 'alice@exemple.test');
  perform public.relier_lignes_en_attente(50);
  insert into p values (p_nom, v_f);
end $f$;
grant execute on function pg_temp.arrive(text, jsonb, text) to public;
-- La fiche « numéro de bon » naît avant que le bon soit connu (comme avant 243), avec le travail d'une personne (sa nature choisie).
select pg_temp.arrive('F-1', '[]'::jsonb, '900001');
select set_config('app.par_ou', 'ecran', false);
select public.choisir_nature_article(article_fournisseur_id, 'article', 'alice@exemple.test') from public.lignes_facture where facture_id = (select id from p where cle = 'F-1');
prepare liens(uuid, jsonb, uuid[]) as ${SQL_LIENS_RELUS};
select id as f1 from p where cle = 'F-1' \\gset
\\echo AVANT
execute liens(:'f1', '[{"reference_fournisseur":"900001","designation":"Béton C25","unite":"m3"}]'::jsonb, '{}');
select pg_temp.arrive('F-2', '[{"numero":"900001"}]'::jsonb, '900001');
\\echo APRES
execute liens(:'f1', '[{"reference_fournisseur":"900001","designation":"Béton C25","unite":"m3"}]'::jsonb, '{}');
`);
  const sortie = reussir(psql('plan', ['-F', '|', '-f', essai]), 'essai des liens relus');
  const apres = (mot) => sortie.split('\n').map((l) => l.trim()).filter(Boolean).at(sortie.split('\n').map((l) => l.trim()).filter(Boolean).indexOf(mot) + 1).split('|');
  // Colonnes : id | gardee | reporte | travaille | retrouve
  assert.deepEqual(apres('AVANT').slice(3), ['t', 't'], 'A9 : avant que le bon soit connu, la fiche travaillée est retrouvée par sa référence');
  assert.deepEqual(apres('APRES').slice(3), ['t', 'f'], 'A9 : une fois le bon connu, la base ne rend plus cette fiche : la relecture annonce qu\'elle perdrait sa ligne');
  console.log('Vert : SQL_LIENS_RELUS suit la règle des bons (243).');
} catch (e) {
  console.error(e.message);
  code = 1;
} finally {
  if (!jetable.ranger()) code = code || 1;
}
process.exit(code);
