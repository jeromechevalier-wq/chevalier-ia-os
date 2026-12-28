-- 141 : RETOUR ARRIÈRE (pas une migration ; joué par le test 141). Compte propriétaire des tables, EN UNE TRANSACTION (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'),
-- avec l'accord du propriétaire et une sauvegarde avant. Rejouable. N'ÉCRIT NI NE RETIRE AUCUNE LIGNE : les lignes gardées, les lignes remplacées (et les anciennes, archivées)
-- et les traces du journal RESTENT (ajout seul).
--   Ce script : (1) remet la garde des lignes lues de 100 (corps recopié ci-dessous, mot pour mot) ; (2) remet relecture_code_remplacer_lignes de 140 (corps recopié, mot pour
--   mot : le « tout ou rien ») ; (3) retire ligne_lue_touchee.
--   GARDE : si une migration plus récente que 141 redéfinit l'un des deux corps, le script s'arrête avant toute écriture (la rejouer à la place).
--   Pour revenir aussi sur 140 : CE script d'abord, puis 140-revenir.sql. Pour tout remettre : migrations/141_relecture_code_ligne_touchee.sql (rejouable).
\set autres `d=""; for x in ../migrations outils/base/migrations migrations; do [ -f "$x/141_relecture_code_ligne_touchee.sql" ] && d="$x" && break; done; [ -n "$d" ] && grep -lE "function public.(lignes_lues_affectees_garde|relecture_code_remplacer_lignes)" "$d"/*.sql | sed 's#.*/##' | awk -F_ '$1+0 > 141' | wc -l || echo 1`
select ((:'autres')::int > 0) as stop \gset
\if :stop
  \echo ARRÊT : une migration plus récente que 141 redéfinit la garde des lignes lues ou la fonction de remplacement (ou le dossier des migrations est introuvable). Rien n est fait.
  select 1/0;
\endif
-- Depuis 222 (choix « BL » par ligne) : son retour arrière est joué D'ABORD, sinon la protection de ces choix à la relecture partirait sans le dire.
do $$ begin
  if to_regprocedure('public.choisir_bl(uuid, text, uuid, text, text, bigint)') is not null then
    raise exception '141-revenir : la migration 222 est installée, joue d''abord scripts/222-revenir.sql';
  end if;
end $$;
do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- (1) La garde des lignes lues : le corps de 100.
create or replace function public.lignes_lues_affectees_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.archive_le is not null and old.archive_le is null and public.facture_a_lignes_affectees(old.facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  return new;
end $$;

-- (2) relecture_code_remplacer_lignes : le corps de 140.
create or replace function public.relecture_code_remplacer_lignes(p_facture_id uuid, p_lignes jsonb, p_qui text)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_dec record; v_scan record; v_statut public.statut_facture; v_main boolean := false;
        v_nouvelles integer; v_somme numeric; v_avant jsonb; v_cles jsonb;
        v_archivees integer := 0; v_posees integer := 0; v_reportes integer := 0; v_sans integer := 0;
begin
  if current_user <> 'robot_lecture' or coalesce(current_setting('app.par_ou', true), '') <> 'robot:lecture' then
    raise exception 'Relecture par le code : seulement par le rôle de lecture' using errcode = 'P0001', detail = 'appel_refuse';
  end if;
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Relecture par le code : l''identité (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    raise exception 'Relecture par le code : facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  if jsonb_typeof(p_lignes) is distinct from 'array' or jsonb_array_length(p_lignes) = 0 then
    raise exception 'Relecture par le code : une liste de lignes est attendue' using errcode = 'P0001', detail = 'lignes_invalides';
  end if;
  -- Le scan affiché (même choix que scan_affiche_facture, 074) doit être le scan relu qui vient d'être écrit (le dernier par rang).
  select d0.decision, d0.decide_le into v_dec from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1;
  select s0.id, s0.source_nom, s0.montant_ht, s0.type_document, s0.rang into v_scan from public.factures_scans s0
   where s0.facture_id = p_facture_id
   order by (v_dec.decision is null or v_dec.decision not in ('accepter', 'refuser') or s0.copie_le <= v_dec.decide_le) desc, s0.rang desc
   limit 1;
  if v_scan.source_nom is distinct from 'relecture:facture' or v_scan.montant_ht is null
     or v_scan.rang is distinct from (select max(m.rang) from public.factures_scans m where m.facture_id = p_facture_id)
     -- Une seule fois par scan relu (relecture Fable du 22/12) : des lignes posées depuis CE scan = déjà remplacées.
     or exists (select 1 from public.lignes_facture_lues l where l.scan_id = v_scan.id) then
    raise exception 'Relecture par le code : le scan affiché de cette facture n''est pas une relecture par le code' using errcode = 'P0001', detail = 'relecture_refusee';
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    raise exception 'Relecture par le code : une facture rejetée garde ses lignes' using errcode = 'P0001', detail = 'rejetee';
  end if;
  -- Saisie à la main : 140 donne au rôle de lecture le droit de LIRE la marque : la base refuse elle-même (le serveur le vérifie aussi avant, sous la porte).
  if to_regclass('public.factures_a_la_main') is not null and has_table_privilege('public.factures_a_la_main', 'select') then
    execute 'select exists (select 1 from public.factures_a_la_main h where h.facture_id = $1)' into v_main using p_facture_id;
    if v_main then
      raise exception 'Relecture par le code : une facture saisie à la main garde ses lignes' using errcode = 'P0001', detail = 'saisie_a_la_main';
    end if;
  end if;
  -- 140 : gestes, début
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0))
     or public.facture_a_lignes_affectees(p_facture_id)
     or exists (select 1 from public.contestations c where c.facture_id = p_facture_id)
     or exists (select 1 from public.decisions_hausses d where d.facture_origine_id = p_facture_id
                   or d.ligne_origine_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id)) then
    raise exception 'Relecture par le code : une ligne de cette facture porte un geste d''une personne : ses lignes sont gardées' using errcode = 'P0001', detail = 'geste_sur_ligne';
  end if;
  -- 140 : gestes, fin
  select count(*), sum(nullif(e ->> 'montant_ht', '')::numeric) into v_nouvelles, v_somme from jsonb_array_elements(p_lignes) e;
  if v_scan.type_document = 'avoir' then v_somme := abs(v_somme); end if;
  if v_somme is null or abs(v_somme - v_scan.montant_ht) > 0.01 * (v_nouvelles + 1) then
    raise exception 'Relecture par le code : les nouvelles lignes ne font pas le total HT' using errcode = 'P0001', detail = 'lecture_pas_juste';
  end if;

  perform set_config('app.relecture_code', p_facture_id::text, true);
  if v_statut = 'acceptee' then
    perform set_config('app.rattachement_interne', p_facture_id::text, true);   -- le lien d'une ligne d'une facture dont l'agence est choisie (verrou des liens, 004)
  end if;
  begin
    select coalesce(jsonb_agg(to_jsonb(l) order by l."position"), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;
    select coalesce(jsonb_agg(jsonb_build_object('cle', jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text,
                                                 'article', a.article_fournisseur_id)), '[]'::jsonb) into v_cles
      from public.lignes_facture_lues l
      left join public.lignes_facture_articles a on a.ligne_id = l.id and a.archive_le is null
     where l.facture_id = p_facture_id and l.archive_le is null;
    -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
    update public.lignes_facture_articles a set archive_le = now()
     where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
    update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
    get diagnostics v_archivees = row_count;
    insert into public.lignes_facture_lues
      (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
    select p_facture_id, v_scan.id, e.ord::integer,
           nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
           e.val ->> 'designation',
           nullif(e.val ->> 'quantite', '')::numeric,
           nullif(btrim(e.val ->> 'unite'), ''),
           nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
           nullif(e.val ->> 'remise_pct', '')::numeric,
           nullif(e.val ->> 'montant_ht', '')::numeric,
           nullif(e.val ->> 'taux_tva', '')::numeric
      from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
    get diagnostics v_posees = row_count;
    insert into public.lignes_facture_articles (ligne_id, article_fournisseur_id)
    select l.id, o.article
      from public.lignes_facture_lues l
      join (select x.cle, min(x.article::text)::uuid as article from jsonb_to_recordset(v_cles) x(cle text, article uuid)
             group by x.cle having count(x.article) = count(*) and count(distinct x.article) = 1) o
        on o.cle = jsonb_build_array(upper(btrim(coalesce(l.reference_fournisseur, ''))), l.designation_normalisee, l.unite_normalisee)::text
     where l.facture_id = p_facture_id and l.archive_le is null
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    get diagnostics v_reportes = row_count;
    select count(*)::int into v_sans from public.lignes_facture_lues l
     where l.facture_id = p_facture_id and l.archive_le is null
       and not exists (select 1 from public.lignes_facture_articles a where a.ligne_id = l.id and a.archive_le is null);
    perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, null, v_avant,
      jsonb_build_object('quoi', 'relue par le code', 'scan_id', v_scan.id, 'lignes', p_lignes, 'liens_reportes', v_reportes));
  exception when others then
    perform set_config('app.relecture_code', '', true);
    perform set_config('app.rattachement_interne', '', true);
    raise;
  end;
  perform set_config('app.relecture_code', '', true);
  perform set_config('app.rattachement_interne', '', true);
  return jsonb_build_object('archivees', v_archivees, 'posees', v_posees, 'liens_reportes', v_reportes, 'sans_article', v_sans);
end $$;
comment on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) is 'Relecture par le code (140) : remplace les lignes lues d''une facture, même décidée, par celles du scan relu. Rôle de lecture seul. Refuse une facture rejetée, saisie à la main, ou dont une ligne porte un geste.';

-- (3) La fonction de 141 est retirée ; les droits de 100 et de 140 sont reposés.
drop function if exists public.ligne_lue_touchee(uuid);
revoke all on function public.lignes_lues_affectees_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.lignes_lues_affectees_garde() to porte, robot_reflets, indicateurs, robot_lecture;
revoke all on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.relecture_code_remplacer_lignes(uuid, jsonb, text) to robot_lecture;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
