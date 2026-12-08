-- 071 : le TRI AUTOMATIQUE du Courrier (une règle active classe seule la pièce à son arrivée).
-- PLAN : pas encore appliquée. À installer APRÈS 070 (relecture d.une facture), avec l'accord de Jérôme. Tant qu'elle manque, le code ne classe RIEN seul (il le vérifie).
--
-- AUCUN DROIT AJOUTÉ à aucun rôle : `robot_courrier` ne trie toujours pas (056). Le serveur classe dans une seconde transaction, après le dépôt, par la même porte que « Valider »
-- (rôle `porte`, personne et « par où » = « robot:courrier »). Ce fichier POSE DES CADENAS sur ce que « robot:courrier » peut écrire :
--   1. un tri : seulement le PREMIER d'une pièce gardée, arrivée depuis moins de 15 minutes (une pièce ancienne n'est jamais reclassée), d'un e-mail dont l'authentification n'a pas échoué, qui suit exactement la proposition
--      d'une règle encore active (etiquette = proposition) ;
--      ET dont l'expéditeur est AUTORISÉ : une personne a déjà classé à la main (pas « Sans suite ») au moins un e-mail de la même ADRESSE exacte, sans la casse, jamais le
--      domaine ; les classements à la main d'avant l'installation comptent (rien à recopier : c'est une vue) ;
--   2. un rangement : seulement celui d'un tri automatique (jamais celui d'une personne).
-- La base impose juste = vrai sur un tel tri (056 : justesse jugée contre la dernière proposition) : le bilan des règles (v_courrier_regles_etat) ÉCARTE donc les tris
-- automatiques, que personne n'a jugés. Une personne qui trie ensuite la même pièce compte normalement.
-- Rejouable ; aucune ligne réécrite. Après un rejeu de 056, rejouer ce fichier (056 redéfinit la vue du bilan). Prouvée par le test 71_courrier_tri_automatique.sql et tester-porte.mjs.
-- Retour arrière : « drop trigger courrier_tris_automatique on public.courrier_tris; drop trigger courrier_rangements_automatique on public.courrier_rangements;
-- drop function public.courrier_tri_automatique() ; » (les deux vues d'expéditeurs peuvent rester) (le code ne classe alors plus rien) ; garder la vue : les tris automatiques déjà écrits restent hors du bilan.

do $$ begin
  if to_regclass('public.courrier_rangements') is null or to_regclass('public.courrier_tris') is null or not exists (select 1 from pg_roles where rolname = 'robot_courrier') then
    raise exception '071 demande les migrations 056 (tri), 057 (rangements) et 054 (robot_courrier)';
  end if;
end $$;

-- La marque lue par le serveur : sans elle, aucun classement automatique.
create or replace function public.courrier_tri_automatique() returns boolean language sql immutable as $$ select true $$;
revoke all on function public.courrier_tri_automatique() from public;
grant execute on function public.courrier_tri_automatique() to porte;

-- L'adresse d'un « De : » : la seule adresse hors du nom entre guillemets, en minuscules ; aucune ou plusieurs : null (jamais autorisé).
create or replace function public.courrier_adresse(brut text) returns text language sql immutable as $$
  select case when length(x.t) - length(replace(x.t, '@', '')) = 1 then lower(substring(x.t from '[^<>[:space:],;"()]+@[^<>[:space:],;"()]+')) end
    from (select regexp_replace(coalesce(brut, ''), '"(\\.|[^"\\])*"', ' ', 'g') as t) x
$$;
revoke all on function public.courrier_adresse(text) from public;
grant execute on function public.courrier_adresse(text) to porte;

create or replace view public.v_courrier_adresses_autorisees with (security_invoker = true) as
select distinct t.espace_id, public.courrier_adresse(c.expediteur_brut) as adresse
  from public.courrier_tris t
  join public.courrier_courriels c on c.espace_id = t.espace_id and c.id = t.courriel_id
 where t.cree_par is distinct from 'robot:courrier' and t.etiquette <> 'sans_suite' and public.courrier_adresse(c.expediteur_brut) is not null;

-- Pour l'écran : les pièces gardées, sans tri, qu'une règle désigne mais que le robot a laissées parce que l'expéditeur n'est pas autorisé.
create or replace view public.v_courrier_expediteurs_inconnus with (security_invoker = true) as
select p.id as piece_id
  from public.courrier_pieces p
  join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
  join lateral (select x.regle_id from public.courrier_propositions x where x.espace_id = p.espace_id and x.piece_id = p.id order by x.ordre desc limit 1) pr on pr.regle_id is not null
 where p.raison_non_gardee is null
   and not exists (select 1 from public.courrier_tris t where t.espace_id = p.espace_id and t.piece_id = p.id)
   and not exists (select 1 from public.v_courrier_adresses_autorisees a where a.espace_id = p.espace_id and a.adresse = public.courrier_adresse(c.expediteur_brut));
revoke all on public.v_courrier_adresses_autorisees, public.v_courrier_expediteurs_inconnus from public, porte, robot_reflets, indicateurs, robot_courrier;
grant select on public.v_courrier_adresses_autorisees, public.v_courrier_expediteurs_inconnus to porte;

create or replace function public.courrier_tri_automatique_borne() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.utilisateur_obligatoire() is distinct from 'robot:courrier' and public.par_ou_courant() is distinct from 'robot:courrier' then
    return new;
  end if;
  if new.juste is not true or new.regle_id is null
     or exists (select 1 from public.courrier_tris t where t.espace_id = new.espace_id and t.piece_id = new.piece_id)
     or exists (select 1 from public.courrier_regles_journal j where j.espace_id = new.espace_id and j.regle_id = new.regle_id and j.geste = 'retiree')
     or not exists (select 1 from public.courrier_pieces p join public.courrier_courriels c on c.espace_id = p.espace_id and c.id = p.courriel_id
                    where p.espace_id = new.espace_id and p.id = new.piece_id and p.raison_non_gardee is null and c.authentification <> 'echouee'
                      and p.cree_le > now() - interval '15 minutes'
                      and exists (select 1 from public.v_courrier_adresses_autorisees a where a.espace_id = c.espace_id and a.adresse = public.courrier_adresse(c.expediteur_brut))) then
    raise exception 'courrier_tris : un tri automatique suit une règle active, une seule fois, pour une pièce gardée qui vient d''arriver' using errcode = 'P0001', detail = 'tri_automatique_refuse';
  end if;
  return new;
end $$;
revoke all on function public.courrier_tri_automatique_borne() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_tris_automatique on public.courrier_tris;
create trigger courrier_tris_automatique before insert on public.courrier_tris for each row execute function public.courrier_tri_automatique_borne();

create or replace function public.courrier_rangement_automatique_borne() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if public.utilisateur_obligatoire() is distinct from 'robot:courrier' and public.par_ou_courant() is distinct from 'robot:courrier' then
    return new;
  end if;
  if not exists (select 1 from public.courrier_tris t where t.espace_id = new.espace_id and t.id = new.tri_id and t.cree_par = 'robot:courrier') then
    raise exception 'courrier_rangements : le classement automatique ne range que ses propres tris' using errcode = 'P0001', detail = 'tri_automatique_refuse';
  end if;
  return new;
end $$;
revoke all on function public.courrier_rangement_automatique_borne() from public, porte, robot_reflets, indicateurs, robot_courrier;
drop trigger if exists courrier_rangements_automatique on public.courrier_rangements;
create trigger courrier_rangements_automatique before insert on public.courrier_rangements for each row execute function public.courrier_rangement_automatique_borne();

-- Le bilan des règles (056), les tris automatiques en moins : le dernier tri de chaque pièce, et seulement s'il vient d'une personne.
create or replace view public.v_courrier_regles_etat with (security_invoker = true) as
with derniers as (
  select distinct on (t.espace_id, t.piece_id) t.espace_id, t.piece_id, t.regle_id, t.juste, t.cree_par
    from public.courrier_tris t
   order by t.espace_id, t.piece_id, t.ordre desc
), bilan as (
  select d.espace_id, d.regle_id, count(*) as nb_triees, count(*) filter (where d.juste) as nb_justes
    from derniers d where d.regle_id is not null and d.cree_par is distinct from 'robot:courrier' group by d.espace_id, d.regle_id
)
select r.id as regle_id, r.numero, r.debut_objet, r.etiquette, e.nom_affiche as etiquette_nom, e.module_cible, r.cree_par as creee_par, r.cree_le as creee_le,
       coalesce(b.nb_triees, 0) as nb_triees, coalesce(b.nb_justes, 0) as nb_justes
  from public.courrier_regles r
  join public.courrier_etiquettes e on e.espace_id = r.espace_id and e.code = r.etiquette
  left join bilan b on b.espace_id = r.espace_id and b.regle_id = r.id
 where not exists (select 1 from public.courrier_regles_journal j where j.espace_id = r.espace_id and j.regle_id = r.id and j.geste = 'retiree');
