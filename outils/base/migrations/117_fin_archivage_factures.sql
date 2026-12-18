-- 117 : FIN DE L'ARCHIVAGE DES FACTURES (décision de Jérôme du 18/12/2026 : « supprime l'archivage de bout en bout »).
-- PLAN : PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, APRÈS la mise en ligne du code de la PR « Factures : fin de l'archivage » (le code d'avant lit encore archivee_le sans erreur :
-- la colonne reste), avec l'accord de Jérôme : sauvegarde avant, répétition à blanc, une transaction, chaque espace qui a des factures. scripts/117-volume.sql mesure AVANT (combien de factures
-- archivées par espace). Retour arrière : scripts/117-revenir.sql.
--
-- POURQUOI : l'« archivage » d'une facture n'a plus de sens (états À traiter / En cours / Traitée / Rejetée ; plus de vue « Archives »). Une facture rejetée puis archivée dont on annulait le rejet
-- restait archivée, cachée de toutes les vues. Plus aucune facture ne doit être cachée à cause de `archivee_le`.
--
-- CE QUE FAIT CE FICHIER (une transaction, rejouable) :
--   1. DÉSARCHIVE toutes les factures archivées, espace par espace : `factures_identite.archive_le` et `archive_par` repassent à vide. Le STATUT ne change pas (une facture archivée garde son
--      statut, décidé comme avant). Une ligne de journal par facture : action « desarchiver », personne « migration », avant = { archivee_le, archivee_par } (l'information d'origine est GARDÉE ICI),
--      après = { par_ou: migration, motif: « fin de l'archivage 18/12/2026 » }. Le journal automatique du socle ajoute sa propre ligne « update » (avant / après de la fiche) : deux lignes par facture.
--   2. RETIRE les deux portes : les fonctions archiver_facture et desarchiver_facture (005) et leurs droits (un « drop function » emporte les droits).
--   3. GARDE les colonnes archivee_le et archivee_par de la vue factures et archive_le / archive_par de factures_identite (AUCUNE colonne n'est supprimée : une PR de ménage ultérieure le fera),
--      mais PLUS RIEN NE LES ÉCRIT : un déclencheur (aa_fin_archivage) refuse toute écriture de ces deux colonnes de factures_identite, par n'importe quel chemin (vue factures, table, fonction),
--      avec le détail « archivage_supprime ». Les gardes de 004, 026, 034, 074, 100 et 114 qui regardent archivee_le / archive_le (« facture archivée : sors-la des archives ») ne peuvent donc
--      plus jamais se déclencher : elles restent écrites (inertes), sans être recopiées ici.
--   4. Met à jour le MODE D'EMPLOI de la colonne archive_le (013 la disait « modifiable après la décision ») : elle n'est plus modifiable. Le modèle ET chaque espace.
--   5. Compte avant / après et s'arrête (annule toute la transaction) s'il reste une facture archivée.
-- AUCUNE AUTRE DONNÉE NE CHANGE : pas de statut, pas de ligne de facture, pas de chantier, pas d'agence.
--
-- COMPTAGES (à remplir à l'installation) : factures archivées avant = ___ ; après = 0 ; lignes de journal « desarchiver » ajoutées = ___ ; factures au total avant = après = ___.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE, après 004, 005, 013 et 050 (sinon elle s'arrête avec une erreur claire).
--   (2) APRÈS UN REJEU DE 005, 004, 074 ou 013 (013 remet le mode d'emploi de archive_le à « modifiable après décision ») : rejouer 117 (005 recrée archiver_facture et desarchiver_facture ; le déclencheur les empêche d'agir, mais elles réapparaîtraient).
--   (3) Après tout rejeu de 007 (droits) : rien à refaire (aucune fonction ni vue neuve).
--   (4) scripts/117-revenir.sql remet les deux fonctions de 005 (mot pour mot) et retire le déclencheur ; il NE RÉ-ARCHIVE PAS (les dates d'origine sont dans le journal).
-- Rejouable : au second passage, plus aucune facture archivée, plus de ligne écrite.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.mode_emploi_champs') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.journaliser_modification(text,uuid,text,text,uuid,jsonb,jsonb)') is null then
    raise exception '117 demande les migrations 004, 005, 013 et 050';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Le déclencheur est retiré le temps du désarchivage (remis plus bas, dans la même transaction)
drop trigger if exists aa_fin_archivage on public.factures_identite;

-- ------------------------------------------------------------------ 2. Désarchiver toutes les factures archivées, espace par espace (la sécurité par ligne forcée vaut aussi pour le propriétaire)
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_f record; v_n integer; v_total integer := 0; v_apres integer := 0;
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    v_n := 0;
    -- « i.espace_id = v_e » écrit exprès : un compte superutilisateur (base d'essai) passe outre la sécurité par ligne et verrait tous les espaces d'un coup.
    for v_f in select i.id, i.archive_le, i.archive_par from public.factures_identite i where i.archive_le is not null and i.espace_id = v_e order by i.id loop
      perform public.journaliser_modification('factures', v_f.id, 'desarchiver', 'migration', null,
        jsonb_build_object('archivee_le', v_f.archive_le, 'archivee_par', v_f.archive_par),
        jsonb_build_object('par_ou', 'migration', 'motif', 'fin de l''archivage 18/12/2026'));
      update public.factures_identite set archive_le = null, archive_par = null where id = v_f.id and espace_id = v_e;
      v_n := v_n + 1;
    end loop;
    v_total := v_total + v_n;
    v_apres := v_apres + coalesce((select count(*)::integer from public.factures_identite where archive_le is not null and espace_id = v_e), 0);
    if v_n > 0 then raise notice '117 : espace %, % facture(s) désarchivée(s)', v_e, v_n; end if;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
  if v_apres > 0 then raise exception '117 : % facture(s) restent archivées : annulé', v_apres; end if;
  raise notice '117 : % facture(s) désarchivée(s) en tout, 0 archivée restante', v_total;
end $$;

-- ------------------------------------------------------------------ 3. Plus rien n'écrit l'archivage : le déclencheur refuse, par tous les chemins
create or replace function public.factures_fin_archivage() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.archive_le is not null or new.archive_par is not null then
      raise exception 'L''archivage des factures n''existe plus (décision du 18/12/2026)' using errcode = 'P0001', detail = 'archivage_supprime';
    end if;
  elsif new.archive_le is distinct from old.archive_le or new.archive_par is distinct from old.archive_par then
    raise exception 'L''archivage des factures n''existe plus (décision du 18/12/2026)' using errcode = 'P0001', detail = 'archivage_supprime';
  end if;
  return new;
end $$;
revoke all on function public.factures_fin_archivage() from public;
create trigger aa_fin_archivage before insert or update on public.factures_identite for each row execute function public.factures_fin_archivage();

-- ------------------------------------------------------------------ 4. Les deux portes sont retirées (leurs droits partent avec elles)
drop function if exists public.archiver_facture(uuid, text, uuid);
drop function if exists public.desarchiver_facture(uuid, text, uuid);

-- ------------------------------------------------------------------ 5. Le mode d'emploi : la colonne n'est plus modifiable (le modèle, puis chaque espace)
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array array_append(public.espaces_connus(), public.espace_modele()) loop
    perform set_config('app.espace_id', v_e, true);
    update public.mode_emploi_champs
       set modifiable = 'non', phrase_cadenas = 'L''archivage des factures n''existe plus : cette case reste vide.'
     where objet = 'factures_identite' and champ = 'archive_le' and (modifiable <> 'non' or phrase_cadenas is distinct from 'L''archivage des factures n''existe plus : cette case reste vide.');
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;


do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
