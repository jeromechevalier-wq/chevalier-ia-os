-- 025 : le code d'un chantier ne se modifie jamais (Achats, A40, décision de Jérôme du 29/11/2026 : « le code du chantier, c'est pas une vraie
-- clé au sens de la table, mais c'est quand même une clé au niveau de l'application… une clé vue par le client. Donc en gris, jamais modifiable. »).
-- Numéro : 025, car 024 est pris par une PR encore ouverte (IBAN malgré l'alerte). Les deux fichiers sont indépendants (aucune table commune).
-- PLAN : pas encore appliquée à une vraie base (geste séparé, fait APRÈS la fusion de la PR, avec n8n arrêté, comme 020).
--
-- Ce que fait ce fichier (le mécanisme de 020, sans rien de nouveau) :
--   1. Le déclencheur ac_cle_metier sur chantiers : cle_metier_garde('toujours', 'code'). Toute modification du code est refusée, par toutes
--      les voies (fonction modifier_chantier, écriture directe de n8n, écran, assistant) : P0001, detail « cle_metier_figee », hint « chantiers.code ».
--      Réécrire la même valeur reste permis. À la création, rien ne change : creer_chantier et chantier_code_suivant (002) donnent toujours le
--      code CH-0001… quand aucun n'est envoyé. Seule exception, celle de 020 : une migration jouée par le compte propriétaire
--      (app.utilisateur = 'migration'), jamais sous le rôle porte, robot_reflets ou indicateurs (la future PR 7b, chantiers → projets, pourra
--      donc encore réécrire la table).
--   2. Le registre : chantiers a sa clé métier (code). La liste « en attente » du contrôle controle_cles_metier() devient vide.
--   3. Le mode d'emploi : chantiers.code est dit « non », avec sa phrase (la même que l'écran : js/modules/achatscommun/cles-metier.js).
-- modifier_chantier (005) n'est pas réécrite : sa liste de champs garde « code », mais un code différent est refusé par le déclencheur.
-- Aucune ligne d'un espace n'est réécrite : registre_tables et mode_emploi_champs sont des tables de STRUCTURE (écrites dans l'espace modèle depuis 050).
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-024), en une transaction (psql -1,
-- lock_timeout=5s), APRÈS 020. Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive ; à la 1re application,
-- chantiers en ShareRowExclusive (les lectures passent). Au rejeu : seulement journal_modifications ; le déclencheur déjà posé n'est pas refait.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.controle_cles_metier()') is null or to_regprocedure('public.cle_metier_garde()') is null then
    raise exception '025 demande la migration 020';
  end if;
end $$;

-- Les verrous d'abord (le journal en premier). Dans un bloc « do » : tester.js joue sans transaction.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.chantiers'::regclass and tgname = 'ac_cle_metier') then
    lock table public.chantiers in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le cadenas (créé seulement s'il manque)
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.chantiers'::regclass and tgname = 'ac_cle_metier') then
    create trigger ac_cle_metier before update on public.chantiers
      for each row execute function public.cle_metier_garde('toujours', 'code');
  end if;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 2. Le registre (écrit à chaque passage : rejouable)
update public.registre_tables t set cle_metier = array['code'], raison_sans_cle_metier = null
 where t.nom_table = 'chantiers'
   and (t.cle_metier is distinct from array['code'] or t.raison_sans_cle_metier is not null);

-- ------------------------------------------------------------------ 3. Le mode d'emploi
create or replace function pg_temp.cas_025(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;

-- code_chantier
select pg_temp.cas_025('chantiers', 'code', 'calcule', 'non',
         'Le code d''un chantier est donné à sa création ; ensuite il ne change jamais.');

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
