-- 245 : LA TÂCHE D'UNE FACTURE. Une troisième réponse, au même endroit que le chantier et la catégorie (toute la facture, un bon de livraison, une ligne), en ajout seul.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 100, 187, 197 et 207 : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1), comptages avant et après
-- (`affectations_achats` inchangée : nombre de lignes et contenu). Le code marche sans elle (aucune case). Rejouable. Modifie des données existantes : NON (trois colonnes
-- vides ajoutées). Aucune fonction « security definer ». Aucune IA : personne ne propose la tâche.
--
-- LES RÈGLES :
--   - une réponse « tache » retient l'identifiant de LÀ-BAS (tache_ref, jamais le numéro d'une rangée copiée), le nom lu au moment du choix (une tâche retirée reste lisible)
--     et le chantier d'ici de ce choix (tache_chantier_id) ;
--   - la base refuse une tâche qui n'est pas du chantier de l'endroit, et tout choix de tâche hors mode relié ;
--   - changer le chantier d'un endroit retire sa tâche (et celle des endroits qui suivaient), par une ligne de plus ; la catégorie reste ;
--   - facultative : elle ne compte dans aucun pourcentage et la vue v_affectation_lignes ne change pas.
-- APRÈS UN REJEU DE 100 : rejouer 245 (100 remet ses listes fermées, sans « tache »).
-- Retour arrière : scripts/245-revenir.sql (aucune ligne n'est effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regclass('public.v_taches_tiers') is null or to_regprocedure('public.rentabilite_mode()') is null
     or to_regprocedure('public.affectation_au_dessus(uuid, text, text, uuid)') is null or to_regprocedure('public.retenir_categorie_du_geste(uuid, text, text, uuid, text, text)') is null then
    raise exception '245 demande les migrations 100, 187, 197 et 207';
  end if;
end $$;

do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les trois colonnes et les listes fermées
alter table public.affectations_achats add column if not exists tache_ref text;
alter table public.affectations_achats add column if not exists tache_nom text;
alter table public.affectations_achats add column if not exists tache_chantier_id uuid;
alter table public.affectations_achats drop constraint if exists affectations_achats_tache_chantier_fk;
alter table public.affectations_achats add constraint affectations_achats_tache_chantier_fk foreign key (espace_id, tache_chantier_id) references public.chantiers (espace_id, id);
comment on column public.affectations_achats.tache_ref is 'Question « tache » : l''identifiant de la tâche dans le logiciel de chantier (stable d''une copie à l''autre).';
comment on column public.affectations_achats.tache_nom is 'Le nom de la tâche au moment du choix : reste lisible si la tâche est retirée là-bas.';
comment on column public.affectations_achats.tache_chantier_id is 'Le chantier d''ici de la tâche choisie : la tâche ne vaut que sur ce chantier.';

select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_question_liste', 'question = any (array[''ou'', ''quoi'', ''tache''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_reponse_liste',
  'reponse = any (array[''chantier'', ''stock'', ''aucun'', ''partage'', ''categorie'', ''comme_au_dessus'', ''a_choisir'', ''tache'', ''sans_tache''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_question_regle',
  '(question = ''quoi'' and reponse in (''categorie'', ''comme_au_dessus'', ''a_choisir'')) or (question = ''ou'' and reponse in (''chantier'', ''stock'', ''aucun'', ''partage'', ''comme_au_dessus'', ''a_choisir'')) '
  || 'or (question = ''tache'' and reponse in (''tache'', ''sans_tache'', ''comme_au_dessus'', ''a_choisir''))');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_tache_regle',
  '(tache_ref is not null) = (reponse = ''tache'') and (tache_nom is not null) = (reponse = ''tache'') and (tache_chantier_id is not null) = (reponse = ''tache'') '
  || 'and not (reponse = ''sans_tache'' and niveau = ''facture'')');

-- ------------------------------------------------------------------ 2. Ce qui est posé
-- v_affectation_endroits : le texte de 100, sans un mot de changé. Son « x.* » est développé à la création : sans la recréer ici, une base installée par le flux garde
-- l'ancienne définition alors qu'une base neuve (ou un rejeu de 100) prend les trois colonnes neuves. Ses colonnes rendues ne changent pas : un rejeu de 100 reste possible.
create or replace view public.v_affectation_endroits with (security_invoker = true) as
select a.espace_id, a.facture_id, a.question, a.niveau, a.bon_numero, a.ligne_id, a.ligne_position, a.lignes_du_bon, a.ordre, a.reponse, a.chantier_id, a.categorie, a.parts,
       a.origine, a.cree_par, a.cree_le, a.par_ou,
       case a.niveau
         when 'facture' then true
         when 'bon' then exists (select 1 from public.bons_de_facture(a.facture_id) b where b.numero = a.bon_numero)
                         and not exists (select 1 from unnest(a.lignes_du_bon) u(id)
                                          where not exists (select 1 from public.lignes_facture_lues l where l.id = u.id and l.facture_id = a.facture_id and l.archive_le is null))
         else exists (select 1 from public.lignes_facture_lues l where l.id = a.ligne_id and l.facture_id = a.facture_id and l.archive_le is null)
       end as endroit_existe
  from (select distinct on (x.facture_id, x.question, x.niveau, x.bon_numero, x.ligne_id) x.*
          from public.affectations_achats x
         order by x.facture_id, x.question, x.niveau, x.bon_numero, x.ligne_id, x.ordre desc) a;

-- La tâche a sa vue à part.
create or replace view public.v_affectation_taches with (security_invoker = true) as
select a.espace_id, a.facture_id, a.niveau, a.bon_numero, a.ligne_id, a.ordre, a.reponse, a.tache_ref, a.tache_nom, a.tache_chantier_id, a.cree_par, a.cree_le
  from (select distinct on (x.facture_id, x.niveau, x.bon_numero, x.ligne_id) x.*
          from public.affectations_achats x
         where x.question = 'tache'
         order by x.facture_id, x.niveau, x.bon_numero, x.ligne_id, x.ordre desc) a;
comment on view public.v_affectation_taches is 'La réponse « Tâche » en cours de chaque endroit posé d''une facture (toute la facture, un bon, une ligne), avec son ordre (à renvoyer en « ordre_vu »).';

-- ------------------------------------------------------------------ 3. Le chantier d'un endroit (mêmes règles que les vues de 100 : le sien, sinon celui d'au-dessus)
create or replace function public.affectation_chantier_de(p_facture_id uuid, p_niveau text, p_bon_numero text, p_ligne_id uuid) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_a record;
begin
  if p_niveau <> 'facture' then
    select a.reponse, a.chantier_id into v_a from public.affectations_achats a
     where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = p_niveau
       and a.bon_numero is not distinct from p_bon_numero and a.ligne_id is not distinct from p_ligne_id
     order by a.ordre desc limit 1;
    if found and v_a.reponse <> 'comme_au_dessus' then return v_a.chantier_id; end if;   -- stock, aucun, partage : pas de chantier
  end if;
  return (public.affectation_au_dessus(p_facture_id, 'ou', case when p_niveau = 'ligne' then 'ligne' else 'bon' end, p_ligne_id) ->> 'chantier_id')::uuid;
end $$;

-- ------------------------------------------------------------------ 4. La porte d'écriture : affecter_tache (droits de l'appelant ; rôle porte seulement)
-- Rend {resultat: ecrit | deja_pose | comme_au_dessus, ordre, reponse}. p_ordre_vu : l'ordre de la dernière réponse « Tâche » de CET endroit lue par l'appelant.
create or replace function public.affecter_tache(p_facture_id uuid, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_ligne_position integer,
  p_reponse text, p_tache_ref text, p_ordre_vu bigint, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_bon text := nullif(btrim(coalesce(p_bon_numero, '')), '');
  v_ref text := nullif(btrim(coalesce(p_tache_ref, '')), '');
  v_i record; v_cur record; v_lignes uuid[] := null; v_chantier uuid; v_nom text; v_ordre bigint; v_id uuid;
begin
  if v_robot or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture s''affecte par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'Une facture est affectée par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.id, i.archive_le into v_i from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if public.statut_de_facture(p_facture_id)::text = 'refusee' then
    raise exception 'Cette facture est refusée : on ne l''affecte pas' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_i.archive_le is not null then
    raise exception 'La facture est archivée, sors-la d''abord des archives' using errcode = 'P0001', detail = 'facture_archivee';
  end if;
  if p_niveau is null or p_niveau not in ('facture', 'bon', 'ligne') or p_reponse is null or p_reponse not in ('tache', 'sans_tache', 'comme_au_dessus', 'a_choisir')
     or (p_niveau = 'facture' and p_reponse in ('sans_tache', 'comme_au_dessus')) or (p_niveau <> 'facture' and p_reponse = 'a_choisir')
     or (p_niveau = 'facture' and (v_bon is not null or p_ligne_id is not null)) or (p_niveau = 'bon' and (v_bon is null or p_ligne_id is not null))
     or (p_niveau = 'ligne' and (p_ligne_id is null or v_bon is not null)) or char_length(coalesce(v_bon, '')) > 80
     or (p_reponse = 'tache') <> (v_ref is not null) or char_length(coalesce(v_ref, '')) > 200 then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;
  if public.rentabilite_mode() <> 'relie' then
    raise exception 'La tâche ne se choisit qu''avec un logiciel de chantier relié' using errcode = 'P0001', detail = 'tache_hors_mode_relie';
  end if;

  select a.ordre, a.reponse, a.tache_ref, a.tache_chantier_id, a.lignes_du_bon into v_cur from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = 'tache' and a.niveau = p_niveau
     and a.bon_numero is not distinct from v_bon and a.ligne_id is not distinct from (case when p_niveau = 'ligne' then p_ligne_id end)
   order by a.ordre desc limit 1;

  if p_niveau = 'bon' then
    select array_agg(l.id order by l."position") into v_lignes
      from public.lignes_facture_detail l
     where l.facture_id = p_facture_id and not l.ajoutee_a_la_main
       and (select b.numero from public.bons_de_facture(p_facture_id) b where l."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_bon;
    if v_lignes is null then
      raise exception 'Ce bon de livraison n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu';
    end if;
  elsif p_niveau = 'ligne' then
    if not exists (select 1 from public.lignes_facture_detail l where l.id = p_ligne_id and l.facture_id = p_facture_id) then
      raise exception 'Cette ligne n''existe plus : recharge la page' using errcode = 'P0001', detail = 'ligne_inconnue';
    end if;
  end if;

  if v_cur.ordre is distinct from p_ordre_vu then
    raise exception 'Cette facture vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;

  if p_reponse = 'tache' then
    v_chantier := public.affectation_chantier_de(p_facture_id, p_niveau, v_bon, case when p_niveau = 'ligne' then p_ligne_id end);
    if v_chantier is null then
      raise exception 'Choisis d''abord le chantier' using errcode = 'P0001', detail = 'tache_sans_chantier';
    end if;
    select t.nom into v_nom from public.v_taches_tiers t where t.chantier_id = v_chantier and t.tache_ref = v_ref;
    if not found then
      raise exception 'Cette tâche n''est pas sur ce chantier' using errcode = 'P0001', detail = 'tache_autre_chantier';
    end if;
    v_nom := coalesce(nullif(btrim(coalesce(v_nom, '')), ''), v_ref);
  end if;

  -- Déjà posé : la même réponse (pour un bon, les mêmes lignes), ou « Comme au-dessus » sur un endroit qui suit déjà le dessus. Rien n'est écrit.
  if (v_cur.ordre is not null and v_cur.reponse = p_reponse and v_cur.tache_ref is not distinct from v_ref and v_cur.tache_chantier_id is not distinct from v_chantier
      and v_cur.lignes_du_bon is not distinct from v_lignes)
     or (p_reponse = 'comme_au_dessus' and (v_cur.ordre is null or (v_cur.reponse = 'comme_au_dessus' and v_cur.lignes_du_bon is not distinct from v_lignes))) then
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, p_reponse));
  end if;

  begin
    perform set_config('app.affectation_fonction', '1', true);
    insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, tache_ref, tache_nom, tache_chantier_id, origine)
    values (p_facture_id, 'tache', p_niveau, v_bon, case when p_niveau = 'ligne' then p_ligne_id end, case when p_niveau = 'ligne' then p_ligne_position end, v_lignes,
            p_reponse, v_ref, v_nom, v_chantier, 'personne')
    returning id, ordre into v_id, v_ordre;
    perform set_config('app.affectation_fonction', '', true);
  exception when others then
    perform set_config('app.affectation_fonction', '', true);
    raise;
  end;
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, p_qui_id,
    jsonb_build_object('question', 'tache', 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end, 'reponse', v_cur.reponse, 'tache_ref', v_cur.tache_ref),
    jsonb_build_object('question', 'tache', 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end, 'reponse', p_reponse, 'tache_ref', v_ref, 'id', v_id));
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre, 'reponse', p_reponse);
end $$;

-- ------------------------------------------------------------------ 5. Changer le chantier retire la tâche (une ligne de plus, jamais un effacement)
-- Chaque tâche en cours dont l'endroit n'est plus sur son chantier : « comme au-dessus » (bon, ligne) ou « a_choisir » (toute la facture). La catégorie n'est pas touchée.
-- Seulement pour le geste d'une personne (le cadenas refuse le reste) ; une écriture d'un robot laisse la ligne : l'écran ne montre jamais une tâche d'un autre chantier.
-- Ne lève jamais : « Relier » et « Changer de chantier » ne doivent pas casser.
create or replace function public.affectation_taches_suivre() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_facture uuid;
  v_t record;
  v_avant text;
begin
  if coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') or not public.est_personne_valide(public.utilisateur_courant()) then return null; end if;
  if tg_table_name = 'affectations_achats' then v_facture := new.facture_id; else v_facture := new.id; end if;
  v_avant := coalesce(current_setting('app.affectation_fonction', true), '');
  begin
    for v_t in
      select distinct on (a.niveau, a.bon_numero, a.ligne_id) a.niveau, a.bon_numero, a.ligne_id, a.ligne_position, a.lignes_du_bon, a.reponse, a.tache_chantier_id
        from public.affectations_achats a where a.facture_id = v_facture and a.question = 'tache'
       order by a.niveau, a.bon_numero, a.ligne_id, a.ordre desc
    loop
      continue when v_t.reponse <> 'tache' or v_t.tache_chantier_id is not distinct from public.affectation_chantier_de(v_facture, v_t.niveau, v_t.bon_numero, v_t.ligne_id);
      perform set_config('app.affectation_fonction', '1', true);
      insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, origine)
      values (v_facture, 'tache', v_t.niveau, v_t.bon_numero, v_t.ligne_id, v_t.ligne_position, v_t.lignes_du_bon,
              case when v_t.niveau = 'facture' then 'a_choisir' else 'comme_au_dessus' end, 'personne');
    end loop;
    perform set_config('app.affectation_fonction', v_avant, true);
  exception when serialization_failure or deadlock_detected or lock_not_available or query_canceled then raise;
    when others then
      perform set_config('app.affectation_fonction', v_avant, true);
      raise warning 'Tâche : elle n''a pas pu être retirée après le changement de chantier (%)', sqlstate;
  end;
  return null;
end $$;
drop trigger if exists zz_affectation_taches_suivre on public.affectations_achats;
create trigger zz_affectation_taches_suivre after insert on public.affectations_achats for each row
  when (new.question = 'ou') execute function public.affectation_taches_suivre();
drop trigger if exists zz_affectation_taches_cadre on public.factures_identite;
create trigger zz_affectation_taches_cadre after update of chantier_id on public.factures_identite for each row
  when (new.chantier_id is distinct from old.chantier_id) execute function public.affectation_taches_suivre();

-- ------------------------------------------------------------------ 6. Les droits
revoke all on public.v_affectation_taches from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_affectation_taches to porte;
revoke all on function public.affecter_tache(uuid, text, text, uuid, integer, text, text, bigint, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.affectation_chantier_de(uuid, text, text, uuid) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.affectation_taches_suivre() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.affecter_tache(uuid, text, text, uuid, integer, text, text, bigint, text, uuid) to porte;
grant execute on function public.affectation_chantier_de(uuid, text, text, uuid) to porte;
-- Le déclencheur du cadre « Chantier » se lance avec les mêmes rôles que le miroir de 100.
grant execute on function public.affectation_taches_suivre() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 7. Le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'affectations_achats', c, 'saisi', 'non', 'Une réponse posée ne se modifie jamais : on en pose une nouvelle depuis la fiche de la facture.', true
  from unnest(array['tache_ref', 'tache_nom', 'tache_chantier_id']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
