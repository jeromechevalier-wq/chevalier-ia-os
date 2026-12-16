-- 100 : RETOUR ARRIÈRE (pas une migration). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), avec l'accord de Jérôme et une sauvegarde avant. Rejouable.
-- N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : la table affectations_achats et ses lignes restent (jamais « retirer la table »), lisibles par le propriétaire.
-- Il fait : (1) plus personne n'affecte ni ne lit par la porte (droits de porte et des robots retirés sur la table, les vues et les fonctions) ; (2) remplacer_lignes_facture
-- redevient celle de 075 (sans le refus « lignes affectées ») ; (3) le déclencheur jumeau des lignes lues et le miroir du cadre « Chantier » sont retirés ; (4) la fonction
-- repère affectation_achats() est retirée : le serveur répond « pas installé ».
-- ATTENTION : un rejeu de 007 APRÈS ce retour arrière redonne des droits à porte et aux robots (le cadenas refuse tout de même toute écriture directe). Le rejouer après tout rejeu de 007.
-- Pour tout remettre : migrations/100_affectations_achats.sql (rejouable).
-- Depuis 103 (AF2, 15/12/2026) : si 103 est installée (v_factures_destinations existe), son retour arrière (scripts/103-revenir.sql) est joué D'ABORD, dans la même
-- transaction : ce fichier reprend à porte la lecture de v_affectation_lignes, et les vues de chiffres de 103 (v_td_chantiers…) ne se liraient plus. 103-revenir remet
-- les vues de 006 et 036 mot pour mot ; il n'écrit ni ne retire aucune ligne de données. Pour tout remettre : 100 puis 103.
-- Depuis 108 (AF3a, 16/12/2026) : si 108 est installée (fonction repère repartition_rangee()), son retour arrière (scripts/108-revenir.sql) est joué D'ABORD, dans la
-- même transaction : la vue de contrôle de 108 dépend des vues que ce fichier retire, et les déclencheurs de 108 liraient des vues absentes. 108-revenir n'efface
-- aucune ligne (la table affectations_reparties reste). Pour tout remettre : 100, 103 puis 108.
select (to_regprocedure('public.repartition_rangee()') is not null) as revenir_108_d_abord \gset
\if :revenir_108_d_abord
do $$ begin raise notice '108 est installée : jouer scripts/108-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 108-revenir.sql
\endif
select (to_regclass('public.v_factures_destinations') is not null) as revenir_103_d_abord \gset
\if :revenir_103_d_abord
do $$ begin raise notice '103 est installée : jouer scripts/103-revenir.sql d''abord (fait ici, dans la même transaction).'; end $$;
\ir 103-revenir.sql
\endif
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;
drop trigger if exists ac_lignes_affectees_garde on public.lignes_facture_lues;
drop trigger if exists zy_affectation_miroir_chantier on public.factures_identite;
drop function if exists public.affectation_achats();
-- remplacer_lignes_facture : la version de 075, mot pour mot (mêmes paramètres, droits gardés).
create or replace function public.remplacer_lignes_facture(p_facture_id uuid, p_lignes jsonb, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_n integer; v_scan uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes : l''identité de la personne (qui) est obligatoire';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau JSON est attendu';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable : %', p_facture_id; end if;
  if public.statut_de_facture(p_facture_id) <> 'a_valider' then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer';
  end if;
  -- 075 : une correction de ligne en vigueur (ou une ligne ajoutée à la main) : les lignes ne se remplacent plus.
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) then
    raise exception 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.position), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;   -- 075 : le détail, pour que le journal garde aussi les lignes vides
  -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
  select s.id into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
  from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, p_qui_id, v_avant, p_lignes);
  return v_n;
end $$;
revoke all on public.affectations_achats from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on public.v_affectation_endroits, public.v_affectation_lignes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('affecter_facture', 'affectation_au_dessus', 'bons_de_facture', 'bons_de_extraction', 'bons_centimes', 'facture_a_lignes_affectees',
                                'liste_categories_affectation') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
