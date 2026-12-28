-- 218 : les Visites par l'assistant (brief « V-ASSISTANT » du 26/12/2026). (1) L'assistant (« assistant », « assistant:claude », « assistant:chatgpt ») lit et écrit les demandes, visites et
-- éléments, comme l'écran ; n8n et les robots restent fermés. (2) Le TEXTE D'ORIGINE d'un texte corrigé est gardé (colonne visites_elements.texte_origine), jamais écrasé.
-- LIMITE : seuls le premier texte enregistré et le texte actuel sont gardés, pas les versions intermédiaires.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 214 et AVANT de publier le service qui lit texte_origine : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1,
-- set local lock_timeout = '5s'), comptages avant et après (inchangés). Rejouable.
-- Modifie des données existantes : NON (colonne neuve, vide).
-- APRÈS TOUT REJEU DE 007 OU DE 214 : rejouer 218 (214 referme l'assistant).
-- Retour arrière : scripts/218-revenir.sql (referme l'assistant ; la colonne et le déclencheur restent). Prouvée par le test 218_visites_assistant.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.visites_elements') is null or to_regprocedure('public.visites_garde()') is null then
    raise exception '218 demande la migration 214';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les voies : l'écran et les trois voies de l'assistant
do $$
declare t text;
begin
  foreach t in array array['crmsql_affaires', 'visites', 'visites_elements'] loop
    execute format('drop policy if exists visites_voies on public.%I', t);
    execute format($p$create policy visites_voies on public.%I as restrictive for all to public
      using (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'))
      with check (current_user = 'porte' and coalesce(current_setting('app.par_ou', true), '') in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'))$p$, t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 2. Le texte d'origine
select public.structure_debut();
alter table public.visites_elements add column if not exists texte_origine text;
-- Deux contraintes à part (et non dans visites_elements_forme, qu'un rejeu de 214 redéfinit).
alter table public.visites_elements drop constraint if exists visites_elements_origine_longueur;
alter table public.visites_elements add constraint visites_elements_origine_longueur check (texte_origine is null or char_length(texte_origine) <= 5000);
alter table public.visites_elements drop constraint if exists visites_elements_origine_genre;
alter table public.visites_elements add constraint visites_elements_origine_genre check (texte_origine is null or genre = 'texte');

-- La valeur envoyée pour texte_origine est TOUJOURS ignorée. Passe après le cadenas « ab_visites_garde ». Vaut aussi pour une correction faite à l'écran.
create or replace function public.visites_origine() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    new.texte_origine := null;
  elsif old.texte_origine is not null then
    new.texte_origine := old.texte_origine;
  elsif new.texte is distinct from old.texte then
    new.texte_origine := old.texte;
  else
    new.texte_origine := null;
  end if;
  return new;
end $$;
revoke all on function public.visites_origine() from public, porte, indicateurs, robot_reflets, robot_courrier, robot_lecture, robot_tiers;
drop trigger if exists ac_visites_origine on public.visites_elements;
create trigger ac_visites_origine before insert or update on public.visites_elements for each row execute function public.visites_origine();

comment on column public.visites_elements.texte_origine is 'Le premier texte enregistré, gardé quand le texte a été corrigé (vide : jamais corrigé).';

-- ------------------------------------------------------------------ 3. Mode d'emploi, puis la copie dans chaque espace
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('visites_elements', 'texte_origine', 'saisi', 'non', 'Le texte d''origine est gardé tel quel : il ne se modifie pas.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
