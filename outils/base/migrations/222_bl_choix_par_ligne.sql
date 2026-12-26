-- 222 : LE CHOIX « BL » PAR LIGNE D'UNE FACTURE D'ACHAT (rapprochement des BL, PR 1a, 26/12/2026 ; la base et ses portes : aucun écran, rien d'allumé).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction (psql -X -1 -v ON_ERROR_STOP=1), comptages avant et après.
-- DEMANDE 100, 141, 157, 179 et 181 (garde en tête). Modifie des données existantes : NON (une table neuve). Aucun « security definer ». Rejouable. Le code marche sans elle.
--
-- Sur chaque ligne (et sur l'écart « reste », ou la facture sans ligne) : « BL » = le numéro lu sur la facture (au départ), un autre numéro choisi, ou « Pas de BL ».
-- Un choix ne valide JAMAIS le lien avec le bon scanné (157) : une ligne est faite avec un lien validé, ou « Pas de BL ».
--   1. achats_bl_choix (source, AJOUT SEUL) : l'état d'un endroit est son dernier choix (bl, pas_de_bl, defaut).
--   2. v_bons_facture redéfinie (colonnes inchangées) : les numéros choisis s'ajoutent, un bon cité dont toutes les lignes sont parties sans lien validé n'y est plus.
--   3. v_bl_endroits (les montants et le « fait »), v_bl_lignes (avec ce que dit le rapprochement), v_bl_factures_avancement (une rangée par facture) ; v_bl_facture redéfinie.
--   4. choisir_bl (un endroit) et choisir_bl_bon (toutes les lignes d'un bon) : une personne, écran ou assistant ; jamais n8n ni un robot.
--   5. La relecture ne fait rien perdre : facture_a_lignes_affectees et ligne_lue_touchee (corps de 181) regardent aussi ce choix (raison « bl »).
--   6. Un choix posé par une personne sur l'écart « reste » ou sur la facture entière protège la facture comme un choix de ligne, tant que cet endroit existe (bl_choix_hors_ligne) :
--      facture_a_lignes_affectees, et pour la relecture par le code (qui ne l'appelle pas) une garde sur les lignes. Même refus : lignes_affectees_a_la_main.
--      Limite : une facture saisie à la main reçoit toujours les lignes de son PDF ; un choix sur la facture entière reste en base sans passer aux lignes neuves.
-- APRÈS UN REJEU DE 007, 100, 141, 157, 179 OU 181 : REJOUER 222.
-- Retour arrière : scripts/222-revenir.sql (aucune ligne effacée), AVANT ceux de 181, 179, 157 et 141 (ils refusent tant que 222 est là). Prouvée par le test 222_bl_choix.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.v_bl_rapprochement') is null or to_regprocedure('public.cle_bl_comparee(text)') is null or to_regclass('public.comptes_factures') is null
     or to_regprocedure('public.ligne_lue_touchee(uuid)') is null or to_regprocedure('public.bl_exiger_personne()') is null then
    raise exception '222 demande les migrations 100, 141, 157, 179 et 181';
  end if;
end $$;
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table des choix (AJOUT SEUL)
create or replace function public.liste_bl_choix() returns text[] language sql immutable parallel safe as $$ select array['bl', 'pas_de_bl', 'defaut']::text[] $$;
create or replace function public.liste_bl_endroits() returns text[] language sql immutable parallel safe as $$ select array['ligne', 'reste', 'toute_la_facture']::text[] $$;
create or replace function public.liste_bl_choix_poseurs() returns text[] language sql immutable parallel safe as $$ select array['personne', 'regle']::text[] $$;

create table if not exists public.achats_bl_choix (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                     -- ordre SÛR : l'état d'un endroit est sa ligne au plus grand ordre
  facture_id uuid not null,
  endroit text not null,                                                         -- une ligne, l'écart « reste », ou la facture sans ligne
  ligne_id uuid,                                                                 -- la ligne (endroit = ligne) ; une relecture archive les lignes, elle ne les efface pas
  choix text not null,
  bon_numero text check (char_length(bon_numero) between 1 and 80),
  pose_par text not null default 'personne',
  check ((endroit = 'ligne') = (ligne_id is not null)),
  check ((choix = 'bl') = (bon_numero is not null))
);
select public.poser_socle('achats_bl_choix');
create index if not exists achats_bl_choix_endroit_idx on public.achats_bl_choix (espace_id, facture_id, endroit, ligne_id, ordre desc);
create index if not exists achats_bl_choix_ligne_idx on public.achats_bl_choix (espace_id, ligne_id, ordre desc);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_choix'::regclass and conname = 'achats_bl_choix_facture_fk') then
    alter table public.achats_bl_choix add constraint achats_bl_choix_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.achats_bl_choix'::regclass and conname = 'achats_bl_choix_ligne_fk') then
    alter table public.achats_bl_choix add constraint achats_bl_choix_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
  end if;
end $$;
drop trigger if exists achats_bl_choix_ajout_seul on public.achats_bl_choix;
create trigger achats_bl_choix_ajout_seul before update on public.achats_bl_choix for each row execute function public.ajout_seul();

create or replace function public.achats_bl_choix_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bl_par_fonction', true), '') <> 'oui' then
    raise exception 'Rapprochement des BL : un choix passe par sa porte' using errcode = 'P0001', detail = 'bl_voie_refusee';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_choix_garde on public.achats_bl_choix;
create trigger achats_bl_choix_garde before insert on public.achats_bl_choix for each row execute function public.achats_bl_choix_garde();

-- ------------------------------------------------------------------ 2. Les bons d'une facture, choix compris
-- Sans aucun choix (le cas courant) : bons_de_facture (100), telle quelle. Sinon : les numéros cités, moins ceux que toutes leurs lignes ont quittés (sauf lien validé), plus les numéros
-- choisis qui ne sont pas déjà cités (même clé comparée : c'est le même bon). Un numéro choisi puis abandonné reste tant qu'il a un lien validé.
create or replace function public.bl_bons_en_vigueur(p_facture_id uuid) returns table (numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language plpgsql stable
set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  if not exists (select 1 from public.achats_bl_choix c where c.facture_id = p_facture_id) then
    return query select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang from public.bons_de_facture(p_facture_id) b;
    return;
  end if;
  return query
  with cites as (
    select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang, public.cle_bl_comparee(b.numero) as cle from public.bons_de_facture(p_facture_id) b
  ), courants as (   -- le choix en vigueur de chaque endroit qui existe encore
    select x.ligne_id, x.choix, x.bon_numero, x.ordre, l."position" as position
      from (select distinct on (c.endroit, c.ligne_id) c.endroit, c.ligne_id, c.choix, c.bon_numero, c.ordre from public.achats_bl_choix c
             where c.facture_id = p_facture_id order by c.endroit, c.ligne_id, c.ordre desc) x
      left join public.lignes_facture_detail l on l.id = x.ligne_id and l.facture_id = p_facture_id and not l.ligne_vide
     where x.endroit <> 'ligne' or l.id is not null
  ), lignes as (     -- chaque ligne avec son bon LU (la requête de 100), puis son choix
    select y.lu, k.choix, k.bon_numero
      from (select l.id, (select c.numero from cites c where l."position" between c.premiere_ligne and c.derniere_ligne order by c.rang limit 1) as lu
              from public.lignes_facture_detail l where l.facture_id = p_facture_id and not l.ligne_vide and not l.ajoutee_a_la_main) y
      left join courants k on k.ligne_id = y.id
  ), lies as (
    select distinct d.bon_numero
      from (select distinct on (l.bon_numero, l.bl_recu_id) l.bon_numero, l.geste from public.achats_bl_liens l
             where l.facture_id = p_facture_id order by l.bon_numero, l.bl_recu_id, l.ordre desc) d
     where d.geste = 'valide'
  ), gardes as (
    select c.* from cites c
     where c.numero in (select li.bon_numero from lies li)
        or not exists (select 1 from lignes g where g.lu = c.numero)
        or exists (select 1 from lignes g where g.lu = c.numero
                     and (coalesce(g.choix, 'defaut') = 'defaut' or (g.choix = 'bl' and public.cle_bl_comparee(g.bon_numero) = c.cle)))
  ), choisis as (    -- les numéros choisis (ou abandonnés mais liés) qui ne sont pas des numéros cités gardés : un seul par clé
    select s.numero, min(s.position)::integer as premiere, max(s.position)::integer as derniere, min(s.ordre) as ordre
      from (select k.bon_numero as numero, k.position, k.ordre from courants k where k.choix = 'bl'
            union all
            select c.bon_numero, null, c.ordre from public.achats_bl_choix c
             where c.facture_id = p_facture_id and c.choix = 'bl' and c.bon_numero in (select li.bon_numero from lies li)) s
     where public.cle_bl_comparee(s.numero) is null or public.cle_bl_comparee(s.numero) not in (select g.cle from gardes g where g.cle is not null)
     group by s.numero
  )
  select g.numero, g.premiere_ligne, g.derniere_ligne, g.rang from gardes g
  union all
  select h.numero, h.premiere, h.derniere, (coalesce((select max(c.rang) from cites c), 0) + row_number() over (order by h.ordre))::integer
    from choisis h where h.numero not in (select g.numero from gardes g);
end $$;

create or replace view public.v_bons_facture with (security_invoker = true) as
select f.id as facture_id, b.numero as bon_numero, public.cle_bl_comparee(b.numero) as cle,
       min(b.rang) as rang, min(b.premiere_ligne) as premiere_ligne, max(b.derniere_ligne) as derniere_ligne,
       public.fournisseur_facture_ia(f.id) as fournisseur_id, f.date_facture
  from public.factures f
 cross join lateral (   -- sans choix (le cas courant) : bl_bons_de_facture (157), que PostgreSQL déplie ; la fonction avec choix n'est lancée que pour une facture qui en a un (vitesse)
   select a.numero, a.premiere_ligne, a.derniere_ligne, a.rang from public.bl_bons_de_facture(f.id) a
    where not exists (select 1 from public.achats_bl_choix c where c.facture_id = f.id)
   union all
   select z.numero, z.premiere_ligne, z.derniere_ligne, z.rang from public.bl_bons_en_vigueur(f.id) z
    where exists (select 1 from public.achats_bl_choix c where c.facture_id = f.id)
 ) b
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id)
 group by f.id, f.date_facture, b.numero;

-- ------------------------------------------------------------------ 3. Les vues de lecture
-- Un endroit par ligne de facture (montant entier, même partagée entre chantiers), plus l'écart « reste » ou la facture sans ligne. Montants et signes : ceux de v_affectation_lignes (100).
create or replace view public.v_bl_endroits with (security_invoker = true) as
select i.espace_id, i.id as facture_id, z.rangee, z.ligne_id, z."position", z.montant_ht, f.type_document, z.bon_lu, k.choix, n.numero,
       case when k.choix = 'pas_de_bl' then 'pas_de_bl' when k.choix = 'bl' then 'choisi' when z.bon_lu is not null then 'lu' else 'a_choisir' end as origine,
       k.ordre as ordre_vu, k.pose_par,
       coalesce(k.choix = 'pas_de_bl' or n.numero = any (li.lies), false) as fait
  from public.factures_identite i
  left join lateral (
    select e.montant_ht as entete_ht, coalesce(e.type_document, 'facture') as type_document
      from (select 1) u left join lateral (select f0.montant_ht, f0.type_document from public.factures f0 where f0.id = i.id) e on true
  ) f on true
  cross join lateral (select coalesce(jsonb_agg(jsonb_build_object('n', b.numero, 'p', b.premiere_ligne, 'd', b.derniere_ligne, 'r', b.rang)), '[]'::jsonb) as bons
                        from public.bons_de_facture(i.id) b) bo
  cross join lateral (
    select coalesce(array_agg(d.bon_numero) filter (where d.geste = 'valide'), '{}') as lies
      from (select distinct on (l.bon_numero, l.bl_recu_id) l.bon_numero, l.geste from public.achats_bl_liens l
             where l.facture_id = i.id order by l.bon_numero, l.bl_recu_id, l.ordre desc) d
  ) li
  cross join lateral (
    select y.n, y.sgn, y.sgn * y.somme_arr as somme
      from (select count(*)::integer as n, sum(round(l.montant_ht, 2)) as somme_arr,
                   case when f.type_document = 'avoir' and sum(l.montant_ht) < 0 then -1 else 1 end::numeric as sgn
              from public.lignes_facture_detail l where l.facture_id = i.id and not l.ligne_vide) y
  ) lg
  cross join lateral (
    select 'ligne'::text as rangee, l.id as ligne_id, l."position", round(lg.sgn * l.montant_ht, 2) as montant_ht,
           case when not l.ajoutee_a_la_main then (select b.n from jsonb_to_recordset(bo.bons) b(n text, p integer, d integer, r integer)
                                                    where l."position" between b.p and b.d order by b.r limit 1) end as bon_lu
      from public.lignes_facture_detail l
     where l.facture_id = i.id and not l.ligne_vide
    union all
    select case when lg.n = 0 then 'toute_la_facture' else 'reste' end, null::uuid, null::integer,
           round(case when lg.n = 0 then f.entete_ht else f.entete_ht - coalesce(lg.somme, 0) end, 2), null::text
     where lg.n = 0 or (f.entete_ht is not null and f.entete_ht - coalesce(lg.somme, 0) <> 0)
  ) z
  left join lateral (select c.choix, c.bon_numero, c.ordre, c.pose_par from public.achats_bl_choix c
                      where c.facture_id = i.id and c.endroit = z.rangee and c.ligne_id is not distinct from z.ligne_id order by c.ordre desc limit 1) k on true
 cross join lateral (   -- un numéro choisi qui a la clé d'un numéro cité EST ce bon
    select case k.choix when 'pas_de_bl' then null
                        when 'bl' then coalesce((select b.n from jsonb_to_recordset(bo.bons) b(n text, r integer) where public.cle_bl_comparee(b.n) = public.cle_bl_comparee(k.bon_numero) order by b.r limit 1), k.bon_numero)
                        else z.bon_lu end as numero
  ) n;
comment on view public.v_bl_endroits is 'Le bon de livraison de chaque morceau d''une facture : chaque ligne, l''écart « reste », ou la facture sans ligne ; numéro en vigueur, d''où il vient, montant HT et « fait » (lien validé, ou « Pas de BL »).';

create or replace view public.v_bl_lignes with (security_invoker = true) as
select e.*, r.sens, r.raison, r.raison_texte, r.alerte, r.alerte_niveau, r.alerte_texte
  from public.v_bl_endroits e
  left join public.v_bl_rapprochement r on r.facture_id = e.facture_id and r.bon_numero = e.numero;
comment on view public.v_bl_lignes is 'v_bl_endroits avec ce que le rapprochement dit du numéro (sens, raison, alerte). Lue facture par facture.';

-- La somme par facture. La base ne calcule pas le pourcentage (pourcentDeSommes, à l'écran). Ne passe pas par v_bl_rapprochement.
create or replace view public.v_bl_factures_avancement with (security_invoker = true) as
select e.espace_id, e.facture_id,
       count(*)::integer as morceaux,
       (count(*) filter (where not e.fait))::integer as reste,
       count(e.montant_ht)::integer as montants,
       sum(e.montant_ht) as total_ht,
       sum(e.montant_ht) filter (where e.fait) as fait_ht
  from public.v_bl_endroits e
 group by e.espace_id, e.facture_id;
comment on view public.v_bl_factures_avancement is 'L''avancement des bons de livraison de chaque facture : morceaux, morceaux pas faits, montants HT total et fait.';

create or replace view public.v_bl_facture with (security_invoker = true) as
select f.id as facture_id, coalesce(e.cites, 0) as cites, coalesce(e.recus, 0) as recus, coalesce(e.a_valider, 0) as a_valider,
       case when e.cites > 0 then round(100.0 * e.recus / e.cites, 1) end as pct,
       y.raison, case y.raison when 'tous_sans_bl' then 'Tous les bons de cette facture sont « Pas de BL ».' else public.bl_raison_texte(y.raison) end as raison_texte, coalesce(e.deja_ailleurs, 0) as deja_ailleurs
  from public.factures f
  left join (select v.facture_id, (count(*) filter (where v.bon_cite))::integer as cites, (count(*) filter (where v.bon_cite and v.sens = 'lie'))::integer as recus,
                    (count(*) filter (where v.sens = 'propose'))::integer as a_valider, (count(*) filter (where v.sens = 'lie' and v.alerte is not null))::integer as deja_ailleurs
               from public.v_bl_rapprochement v where v.facture_id is not null group by v.facture_id) e on e.facture_id = f.id
 cross join lateral (select case when coalesce(e.cites, 0) > 0 then null
                                 when jsonb_typeof(f.extraction -> 'bons') = 'array' and f.extraction -> 'bons' <> '[]'::jsonb
                                   then case when exists (select 1 from public.bons_de_facture(f.id)) then 'tous_sans_bl' else 'bons_non_surs' end
                                 else 'aucun_bl_cite' end as raison) y
 where f.statut <> 'refusee' and f.archivee_le is null
   and not exists (select 1 from public.v_factures_test t where t.facture_id = f.id);

-- ------------------------------------------------------------------ 4. Les gestes (droits de l'appelant ; rôle porte seulement)
-- Les contrôles d'entrée communs : une personne, la facture verrouillée (le même verrou que les liens de 157), ni rejetée, ni archivée, ni de test.
create or replace function public.bl_choix_entrer(p_facture_id uuid) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_archive timestamptz;
begin
  perform public.bl_exiger_personne();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.archive_le into v_archive from public.factures_identite i where i.id = p_facture_id;
  if not found then raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable'; end if;
  if public.statut_de_facture(p_facture_id) = 'refusee' then raise exception 'Cette facture est rejetée' using errcode = 'P0001', detail = 'facture_refusee'; end if;
  if v_archive is not null then raise exception 'La facture est archivée' using errcode = 'P0001', detail = 'facture_archivee'; end if;
  if exists (select 1 from public.v_factures_test t where t.facture_id = p_facture_id) then raise exception 'C''est une facture de test' using errcode = 'P0001', detail = 'facture_de_test'; end if;
end $$;

-- Le numéro à ranger : celui de la facture s'il a la même clé (« -2 » choisi pour « -002 » EST ce bon), sinon celui d'un bon scanné reçu. Jamais un numéro inventé.
create or replace function public.bl_choix_numero(p_facture_id uuid, p_numero text) returns text
language plpgsql
set search_path = public, pg_temp as $$
declare v_cle text := public.cle_bl_comparee(p_numero); v_numero text;
begin
  select b.numero into v_numero from public.bons_de_facture(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  if v_numero is null then
    select b.numero into v_numero from public.bl_bons_en_vigueur(p_facture_id) b where public.cle_bl_comparee(b.numero) = v_cle order by b.rang limit 1;
  end if;
  if v_numero is null then
    select r.numero into v_numero from public.v_bl_recus r where public.cle_bl_comparee(r.numero) = v_cle order by (r.numero = p_numero) desc, r.recu_le limit 1;
  end if;
  if v_numero is null or char_length(v_numero) > 80 then
    raise exception 'Ce bon de livraison n''est ni sur la facture ni reçu' using errcode = 'P0001', detail = 'bl_inconnu';
  end if;
  return v_numero;
end $$;

create or replace function public.bl_choix_lie(p_facture_id uuid, p_numero text) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (select 1 from (select distinct on (l.bl_recu_id) l.geste from public.achats_bl_liens l
                                 where l.facture_id = p_facture_id and l.bon_numero = p_numero order by l.bl_recu_id, l.ordre desc) x where x.geste = 'valide')
$$;

create or replace function public.bl_choix_ecrire(p_facture_id uuid, p_endroit text, p_ligne_id uuid, p_choix text, p_numero text) returns bigint
language plpgsql
set search_path = public, pg_temp as $$
declare v_ordre bigint;
begin
  perform public.bl_exiger_personne();
  begin
    perform set_config('app.bl_par_fonction', 'oui', true);
    insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix, bon_numero)
    values (p_facture_id, p_endroit, p_ligne_id, p_choix, p_numero)
    returning ordre into v_ordre;
    perform set_config('app.bl_par_fonction', '', true);
  exception when others then
    perform set_config('app.bl_par_fonction', '', true);
    raise;
  end;
  return v_ordre;
end $$;

-- Un endroit : une ligne, l'écart « reste », ou la facture sans ligne.
create or replace function public.choisir_bl(p_facture_id uuid, p_endroit text, p_ligne_id uuid, p_choix text, p_bon_numero text, p_ordre_vu bigint) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v record; v_numero text; v_nouveau text; v_ordre bigint;
begin
  perform public.bl_choix_entrer(p_facture_id);
  if p_endroit is null or p_endroit <> all (public.liste_bl_endroits()) or p_choix is null or p_choix <> all (public.liste_bl_choix())
     or (p_endroit = 'ligne') <> (p_ligne_id is not null) or (p_choix = 'bl') <> (nullif(btrim(p_bon_numero), '') is not null) then
    raise exception 'Ce choix n''est pas permis ici' using errcode = 'P0001', detail = 'choix_interdit';
  end if;
  select e.choix, e.numero, e.bon_lu, e.ordre_vu into v from public.v_bl_endroits e
   where e.facture_id = p_facture_id and e.rangee = p_endroit and e.ligne_id is not distinct from p_ligne_id;
  if not found then raise exception 'Cette ligne n''existe plus : recharge la page' using errcode = 'P0001', detail = 'endroit_inconnu'; end if;
  if p_choix = 'bl' then v_numero := public.bl_choix_numero(p_facture_id, btrim(p_bon_numero)); end if;
  -- Double clic : c'est déjà le choix en vigueur, rien n'est écrit.
  if coalesce(v.choix, 'defaut') = p_choix and (p_choix <> 'bl' or v.numero = v_numero) then
    return jsonb_build_object('resultat', 'deja_fait', 'ordre', v.ordre_vu);
  end if;
  if v.ordre_vu is distinct from p_ordre_vu then raise exception 'Ce rapprochement vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  v_nouveau := case p_choix when 'bl' then v_numero when 'defaut' then v.bon_lu end;
  if v.numero is distinct from v_nouveau and public.bl_choix_lie(p_facture_id, v.numero) then
    raise exception 'Défais d''abord le lien' using errcode = 'P0001', detail = 'lien_a_defaire';
  end if;
  v_ordre := public.bl_choix_ecrire(p_facture_id, p_endroit, p_ligne_id, p_choix, v_numero);
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre);
end $$;

-- Un bon entier : les lignes qui le portent, et celles lues sur lui qu'on a mises « Pas de BL ». `p_ordre_vu` = le plus grand « ordre_vu » de ces lignes (vide : aucun choix).
create or replace function public.choisir_bl_bon(p_facture_id uuid, p_bon_numero text, p_choix text, p_nouveau_numero text, p_ordre_vu bigint) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_cle text := public.cle_bl_comparee(p_bon_numero); v_numero text; v_lignes jsonb; v_vu bigint; v_l record; v_ordre bigint;
begin
  perform public.bl_choix_entrer(p_facture_id);
  if v_cle is null or p_choix is null or p_choix <> all (public.liste_bl_choix()) or (p_choix = 'bl') <> (nullif(btrim(p_nouveau_numero), '') is not null) then
    raise exception 'Ce choix n''est pas permis ici' using errcode = 'P0001', detail = 'choix_interdit';
  end if;
  select jsonb_agg(jsonb_build_object('ligne_id', e.ligne_id, 'choix', coalesce(e.choix, 'defaut'), 'numero', e.numero, 'lu', e.bon_lu) order by e."position"), max(e.ordre_vu)
    into v_lignes, v_vu
    from public.v_bl_endroits e
   where e.facture_id = p_facture_id and e.rangee = 'ligne'
     and (public.cle_bl_comparee(e.numero) = v_cle or (e.choix = 'pas_de_bl' and public.cle_bl_comparee(e.bon_lu) = v_cle));
  if v_lignes is null then raise exception 'Ce bon n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu'; end if;
  if p_choix = 'bl' then v_numero := public.bl_choix_numero(p_facture_id, btrim(p_nouveau_numero)); end if;
  if not exists (select 1 from jsonb_to_recordset(v_lignes) x(choix text, numero text) where x.choix <> p_choix or (p_choix = 'bl' and x.numero is distinct from v_numero)) then
    return jsonb_build_object('resultat', 'deja_fait', 'ordre', v_vu);
  end if;
  if v_vu is distinct from p_ordre_vu then raise exception 'Ce rapprochement vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change'; end if;
  if exists (select 1 from jsonb_to_recordset(v_lignes) x(numero text, lu text)
              where x.numero is distinct from (case p_choix when 'bl' then v_numero when 'defaut' then x.lu end) and public.bl_choix_lie(p_facture_id, x.numero)) then
    raise exception 'Défais d''abord le lien' using errcode = 'P0001', detail = 'lien_a_defaire';
  end if;
  for v_l in select * from jsonb_to_recordset(v_lignes) x(ligne_id uuid, choix text, numero text) loop
    if v_l.choix <> p_choix or (p_choix = 'bl' and v_l.numero is distinct from v_numero) then
      v_ordre := public.bl_choix_ecrire(p_facture_id, 'ligne', v_l.ligne_id, p_choix, v_numero);
    end if;
  end loop;
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre);
end $$;

-- ------------------------------------------------------------------ 5. La relecture ne fait rien perdre (corps de 181 ; un ajout marqué « 222 »)
-- Vrai si une PERSONNE a un choix en vigueur sur un endroit sans ligne (« reste », facture entière) qui EXISTE ENCORE (mêmes règles que v_bl_endroits). Un endroit disparu (total corrigé,
-- lignes arrivées) ne retient rien ; son choix reste en base et retient de nouveau si l'endroit revient. Un remplacement commencé dans la transaction (une ligne archivée à l'instant)
-- n'est pas rejugé : la décision a été prise à la première ligne, sur les lignes d'avant.
-- Sans choix de ce genre, rien d'autre que la table des choix n'est lu.
create or replace function public.bl_choix_hors_ligne(p_facture_id uuid) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_endroits text[]; v_n integer; v_somme numeric; v_brute numeric; v_ht numeric; v_type text;
begin
  select coalesce(array_agg(w.endroit), '{}') into v_endroits
    from (select distinct on (c.endroit) c.endroit, c.choix, c.pose_par from public.achats_bl_choix c
           where c.facture_id = p_facture_id and c.endroit <> 'ligne' order by c.endroit, c.ordre desc) w
   where w.choix <> 'defaut' and w.pose_par = 'personne';
  if cardinality(v_endroits) = 0 then return false; end if;
  if exists (select 1 from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le = now()) then return false; end if;
  select count(*)::integer, sum(round(l.montant_ht, 2)), sum(l.montant_ht) into v_n, v_somme, v_brute
    from public.lignes_facture_detail l where l.facture_id = p_facture_id and not l.ligne_vide;
  if v_n = 0 then return 'toute_la_facture' = any (v_endroits); end if;
  select f.montant_ht, coalesce(f.type_document, 'facture') into v_ht, v_type from public.factures f where f.id = p_facture_id;
  if v_type = 'avoir' and v_brute < 0 then v_somme := -v_somme; end if;
  return 'reste' = any (v_endroits) and v_ht is not null and v_ht - coalesce(v_somme, 0) <> 0;
end $$;
create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
  or exists (   -- 181 : une ligne en cours dont une PERSONNE a choisi ou vidé le compte (« Comme toute la facture » ne retient rien, comme dans 100 ; un compte posé par l'automatique se repose tout seul après une relecture)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.reponse, c.origine from public.comptes_factures c where c.facture_id = p_facture_id and c.niveau = 'ligne' order by c.ligne_id, c.ordre desc) y
      join public.lignes_facture_lues l on l.id = y.ligne_id and l.archive_le is null
     where y.reponse <> 'comme_au_dessus' and y.origine = 'personne')
  or exists (   -- 222 : une ligne en cours dont une PERSONNE a choisi le bon de livraison, ou « Pas de BL » (un choix revenu au départ ne retient rien ; un choix posé par la règle se repose)
    select 1 from (select distinct on (c.ligne_id) c.ligne_id, c.choix, c.pose_par from public.achats_bl_choix c where c.facture_id = p_facture_id and c.endroit = 'ligne' order by c.ligne_id, c.ordre desc) z
      join public.lignes_facture_lues l on l.id = z.ligne_id and l.archive_le is null
     where z.choix <> 'defaut' and z.pose_par = 'personne')
  or public.bl_choix_hors_ligne(p_facture_id)   -- 222 : la même chose pour l'écart « reste » et pour la facture entière (endroits sans ligne)
$$;
-- La relecture par le code (141) n'appelle pas facture_a_lignes_affectees : la même question est posée sous sa marque app.relecture_code, à la première ligne archivée (l'état d'avant)
-- ou, pour une facture sans ligne, à la première ligne qui arrive. Toute la transaction est alors annulée. La marque est AUSSI posée par saisie_main_poser_lignes (191, 194), qui ne
-- remplace rien : une facture saisie à la main n'est jamais retenue (ses lignes du PDF entrent ; le choix reste en base, les lignes neuves sont « à choisir »).
create or replace function public.achats_bl_choix_relecture_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_main boolean := false;
begin
  if nullif(current_setting('app.relecture_code', true), '') is distinct from new.facture_id::text then return new; end if;
  if tg_op = 'UPDATE' then
    if new.archive_le is null or old.archive_le is not null then return new; end if;
  end if;
  if to_regclass('public.factures_a_la_main') is not null then
    execute 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1)' into v_main using new.facture_id;
  end if;
  if not v_main and public.bl_choix_hors_ligne(new.facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  return new;
end $$;
drop trigger if exists achats_bl_choix_relecture_garde on public.lignes_facture_lues;
create trigger achats_bl_choix_relecture_garde before insert or update of archive_le on public.lignes_facture_lues for each row execute function public.achats_bl_choix_relecture_garde();
create or replace function public.ligne_lue_touchee(p_ligne_id uuid) returns text
language sql stable
set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from public.lignes_facture_corrigees c where c.ligne_id = p_ligne_id and cardinality(c.champs_corriges) > 0) then 'correction'
    when exists (select 1 from (select distinct on (a.question, a.ligne_id) a.reponse
                                  from public.affectations_achats a
                                 where a.niveau = 'ligne' and a.ligne_id = p_ligne_id
                                 order by a.question, a.ligne_id, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus') then 'reponse_ligne'
    when exists (select 1 from (select distinct on (a.question, a.bon_numero) a.reponse, a.lignes_du_bon
                                  from public.affectations_achats a
                                 where a.niveau = 'bon'
                                   and a.facture_id = (select l.facture_id from public.lignes_facture_lues l where l.id = p_ligne_id)
                                 order by a.question, a.bon_numero, a.ordre desc) x
                  where x.reponse <> 'comme_au_dessus' and p_ligne_id = any (x.lignes_du_bon)) then 'reponse_bon'
    when exists (select 1 from public.decisions_hausses d where d.ligne_origine_id = p_ligne_id) then 'hausse'
    when exists (select 1 from (select distinct on (c.ligne_id) c.reponse, c.origine from public.comptes_factures c   -- 181
                                 where c.niveau = 'ligne' and c.ligne_id = p_ligne_id order by c.ligne_id, c.ordre desc) y
                  where y.reponse <> 'comme_au_dessus' and y.origine = 'personne') then 'compte'
    when exists (select 1 from (select c.choix, c.pose_par from public.achats_bl_choix c   -- 222
                                 where c.endroit = 'ligne' and c.ligne_id = p_ligne_id order by c.ordre desc limit 1) z
                  where z.choix <> 'defaut' and z.pose_par = 'personne') then 'bl'
  end
$$;
comment on function public.ligne_lue_touchee(uuid) is 'Relecture par le code (141, complétée par 181 et 222) : la raison pour laquelle une ligne lue porte un geste d''une personne (correction, reponse_ligne, reponse_bon, hausse, compte, bl), ou vide. Lecture seule, droits de l''appelant.';

-- ------------------------------------------------------------------ 6. Registre, listes, « par où », mode d'emploi
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bl_choix', 'source', null, null, false,
   'Le bon de livraison qu''une personne a choisi pour une ligne d''une facture (un numéro, « Pas de BL », ou retour au numéro lu). Ajout seul : l''état d''un endroit est son dernier choix.',
   'Ajout seul : plusieurs lignes par endroit sont normales (un choix = une ligne de plus) ; l''état est la ligne au plus grand ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_listes_socle('achats_bl_choix');
select public.poser_contrainte_liste('achats_bl_choix', 'achats_bl_choix_endroit_liste', 'endroit = any (public.liste_bl_endroits())');
select public.poser_contrainte_liste('achats_bl_choix', 'achats_bl_choix_choix_liste', 'choix = any (public.liste_bl_choix())');
select public.poser_contrainte_liste('achats_bl_choix', 'achats_bl_choix_pose_par_liste', 'pose_par = any (public.liste_bl_choix_poseurs())');
select public.poser_liste_tables_journal();
select public.poser_par_ou('achats_bl_choix');
select public.poser_id_fige('achats_bl_choix');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set archive_le = null where objet = 'achats_bl_choix' and archive_le is not null;
update public.mode_emploi_champs set archive_le = null where objet = 'achats_bl_choix' and archive_le is not null;
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Le bon de livraison d''une ligne se choisit depuis la fiche de la facture, pas dans un tableau de données.'
 where objet = 'achats_bl_choix';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true, phrase_cadenas = 'Un choix posé ne change jamais : le suivant est une ligne de plus.'
 where objet = 'achats_bl_choix' and champ in ('facture_id', 'endroit', 'ligne_id', 'choix', 'bon_numero', 'pose_par');
select public.structure_fin();

-- ------------------------------------------------------------------ 7. Les droits. n8n et les robots : aucun, sauf lire la table (les gardes de la relecture tournent avec leurs droits).
revoke all on public.achats_bl_choix, public.v_bl_endroits, public.v_bl_lignes, public.v_bl_factures_avancement from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.achats_bl_choix to porte;
grant select on public.v_bl_endroits, public.v_bl_lignes, public.v_bl_factures_avancement to porte;
grant select on public.achats_bl_choix to robot_reflets, indicateurs, robot_lecture;
do $$
declare f record;
begin
  execute 'grant usage on sequence ' || pg_get_serial_sequence('public.achats_bl_choix', 'ordre') || ' to porte';
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('liste_bl_choix', 'liste_bl_endroits', 'liste_bl_choix_poseurs', 'achats_bl_choix_garde', 'achats_bl_choix_relecture_garde', 'bl_bons_en_vigueur', 'bl_choix_entrer', 'bl_choix_numero',
                                'bl_choix_lie', 'bl_choix_ecrire', 'choisir_bl', 'choisir_bl_bon', 'bl_choix_hors_ligne') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    if f.proname not in ('achats_bl_choix_garde', 'achats_bl_choix_relecture_garde') then execute format('grant execute on function %s to porte', f.sig); end if;
    if f.proname in ('liste_bl_choix', 'liste_bl_endroits', 'liste_bl_choix_poseurs') then execute format('grant execute on function %s to robot_reflets', f.sig); end if;
    if f.proname = 'bl_choix_hors_ligne' then execute format('grant execute on function %s to robot_reflets, indicateurs, robot_lecture', f.sig); end if;   -- les mêmes que facture_a_lignes_affectees (100)
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
