-- 249 : LA TÂCHE PART AVEC L'ACHAT. Chaque part d'un envoi retient la tâche en vigueur au moment du clic (identifiant de là-bas et nom lu).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 209 et 245 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1), comptages avant et après
-- (`envois_tiers_parts` : nombre de lignes et montants inchangés). Le code marche sans elle (les envois partent sans tâche). Rejouable.
-- Modifie des données existantes : NON (deux colonnes vides ajoutées). Aucune fonction « security definer ».
--
-- LES RÈGLES :
--   - la tâche d'une part = la réponse de sa ligne, sinon celle de son bon, sinon celle de toute la facture (245), et seulement si elle est du chantier de la part ;
--   - jamais de tâche sur une part « Stock » ni sur les parts d'une ligne partagée ;
--   - la base la pose elle-même à l'insertion de la part : le serveur ne peut pas en inventer une ;
--   - une tâche retirée là-bas ne part pas : l'envoi est refusé, la personne en choisit une autre ou « Sans tâche ».
-- APRÈS UN REJEU DE 209 : rien à rejouer (les colonnes et le déclencheur restent). Retour arrière : scripts/249-revenir.sql, avant 245-revenir et 209-revenir.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.envois_tiers_parts') is null or to_regclass('public.v_affectation_taches') is null or to_regprocedure('public.envois_bons(uuid)') is null then
    raise exception '249 demande les migrations 209 et 245';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

alter table public.envois_tiers_parts add column if not exists tache_ref text;
alter table public.envois_tiers_parts add column if not exists tache_nom text;
comment on column public.envois_tiers_parts.tache_ref is 'La tâche envoyée avec la part : son identifiant dans le logiciel de chantier. Vide = aucune.';
comment on column public.envois_tiers_parts.tache_nom is 'Le nom de la tâche au moment de l''envoi.';

-- La tâche d'une part. p_ligne_id vide : « Facture entière » ou « Reste » (seule la réponse de toute la facture). p_chantier_id vide : Stock.
create or replace function public.envois_tache_de(p_facture_id uuid, p_ligne_id uuid, p_chantier_id uuid)
returns table(tache_ref text, tache_nom text, retiree boolean)
language plpgsql stable
set search_path = public, pg_temp as $$
declare v record; v_bon text; v_trouve boolean := false;
begin
  if p_chantier_id is null then return; end if;
  if p_ligne_id is not null then
    if (select a.reponse from public.affectations_achats a
         where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'ligne' and a.ligne_id = p_ligne_id
         order by a.ordre desc limit 1) = 'partage' then
      return;
    end if;
    select t.reponse, t.tache_ref, t.tache_nom, t.tache_chantier_id into v from public.v_affectation_taches t
     where t.facture_id = p_facture_id and t.niveau = 'ligne' and t.ligne_id = p_ligne_id;
    v_trouve := found and v.reponse <> 'comme_au_dessus';
    if not v_trouve then
      select b.numero into v_bon from public.lignes_facture_detail l
        cross join lateral public.envois_bons(p_facture_id) b
       where l.id = p_ligne_id and l.facture_id = p_facture_id and not l.ajoutee_a_la_main and l."position" between b.premiere_ligne and b.derniere_ligne
       order by b.rang limit 1;
      if v_bon is not null then
        select t.reponse, t.tache_ref, t.tache_nom, t.tache_chantier_id into v from public.v_affectation_taches t
         where t.facture_id = p_facture_id and t.niveau = 'bon' and t.bon_numero = v_bon;
        v_trouve := found and v.reponse <> 'comme_au_dessus';
      end if;
    end if;
  end if;
  if not v_trouve then
    select t.reponse, t.tache_ref, t.tache_nom, t.tache_chantier_id into v from public.v_affectation_taches t
     where t.facture_id = p_facture_id and t.niveau = 'facture';
    if not found then return; end if;
  end if;
  if v.reponse <> 'tache' or v.tache_chantier_id is distinct from p_chantier_id then return; end if;
  return query select v.tache_ref, v.tache_nom,
    not exists (select 1 from public.v_taches_tiers x where x.chantier_id = p_chantier_id and x.tache_ref = v.tache_ref);
end $$;

create or replace function public.envois_part_tache() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_objet uuid; v record;
begin
  new.tache_ref := null; new.tache_nom := null;
  select e.objet_id into v_objet from public.envois_tiers e where e.espace_id = new.espace_id and e.id = new.envoi_id;
  select * into v from public.envois_tache_de(v_objet, new.ligne_id, new.cible_id);
  if found then
    if v.retiree then
      raise exception 'Une tâche choisie n''est plus dans le logiciel de chantier : choisis-en une autre ou « Sans tâche ».' using errcode = 'P0001', detail = 'tache_retiree';
    end if;
    new.tache_ref := v.tache_ref; new.tache_nom := v.tache_nom;
  end if;
  return new;
end $$;
drop trigger if exists ac_envois_part_tache on public.envois_tiers_parts;
create trigger ac_envois_part_tache before insert on public.envois_tiers_parts for each row execute function public.envois_part_tache();

revoke all on function public.envois_tache_de(uuid, uuid, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.envois_part_tache() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.envois_tache_de(uuid, uuid, uuid) to porte;
grant execute on function public.envois_part_tache() to porte;

select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'envois_tiers_parts', c, 'saisi', 'non', 'Un envoi parti ne se modifie jamais.', true from unnest(array['tache_ref', 'tache_nom']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
