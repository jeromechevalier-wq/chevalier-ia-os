-- 14 : le mode d'emploi de la base (migration 013, règles 23 et 24) dit la même chose que les vrais verrous.
-- 1. Il est complet : chaque table du registre (et la vue factures) a sa ligne, chaque colonne a la sienne, et rien de plus.
-- 2. Il suit les droits et les déclencheurs : « + » seulement sur une source que la porte peut écrire ; un champ « oui » est vraiment écrivable.
-- 3. Un ESSAI RÉEL sous le rôle de la porte, pour chaque champ (annulé ensuite) : un champ « oui » prend la valeur demandée ;
--    un champ « non » (ou « avant la décision » sur une facture décidée) la refuse ou la remplace. Données INVENTÉES.
\ir aides.inc
reset role;
\ir interrupteur-eteint.inc

-- 1 et 2 : complet, et d'accord avec les droits et les déclencheurs.
do $$
declare v text;
begin
  select string_agg(o, ', ') into v from (
    select t.nom_table as o from pg_temp.registre() t
    union all select 'factures'
    except select m.objet from pg_temp.mode_objets() m) x;
  if v is not null then raise exception 'Mode d''emploi : objets sans ligne : %', v; end if;

  select string_agg(c.relname || '.' || a.attname, ', ') into v
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace
     and (c.relname in (select nom_table from pg_temp.registre()) or c.relname = 'factures')
     and not exists (select 1 from pg_temp.mode_champs() m where m.objet = c.relname and m.champ = a.attname);
  if v is not null then raise exception 'Mode d''emploi : champs sans ligne (rappeler remplir_mode_emploi() ou écrire le cas) : %', v; end if;

  select string_agg(m.objet || '.' || m.champ, ', ') into v from pg_temp.mode_champs() m
   where not exists (select 1 from pg_attribute a where a.attrelid = ('public.' || m.objet)::regclass and a.attname = m.champ and a.attnum > 0 and not a.attisdropped);
  if v is not null then raise exception 'Mode d''emploi : champs qui n''existent pas : %', v; end if;

  -- L'identifiant ne change jamais : chaque table a le déclencheur (essayé pour de vrai plus bas).
  select string_agg(c.relname, ', ') into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_trigger g where g.tgrelid = c.oid and g.tgname = 'ab_socle_id_fige');
  if v is not null then raise exception 'Tables sans « identifiant figé » (rappeler poser_id_fige) : %', v; end if;

  -- « + » : seulement sur une source que la porte peut écrire ; jamais sur un reflet.
  select string_agg(m.objet, ', ') into v from pg_temp.mode_objets() m
    left join pg_temp.registre() t on t.nom_table = m.objet
   where m.creer and (t.nature is distinct from 'source' or not has_table_privilege('porte', ('public.' || m.objet)::regclass, 'INSERT'));
  if v is not null then raise exception 'Mode d''emploi : « + » promis sans le droit de créer : %', v; end if;

  -- « oui » : la porte a le droit de modifier la colonne, la table n'est ni un reflet ni en ajout seul, la colonne n'est pas calculée.
  select string_agg(m.objet || '.' || m.champ, ', ') into v
    from pg_temp.mode_champs() m
    join pg_class c on c.relname = m.objet and c.relnamespace = 'public'::regnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = m.champ
    left join pg_temp.registre() t on t.nom_table = m.objet
   where m.modifiable <> 'non' and c.relkind in ('r', 'p')
     and (not has_column_privilege('porte', c.oid, a.attnum, 'UPDATE') or t.nature = 'reflet' or a.attgenerated <> ''
          or exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid = c.oid and p.proname = 'ajout_seul'));
  if v is not null then raise exception 'Mode d''emploi : champs dits modifiables mais verrouillés par les droits ou un déclencheur : %', v; end if;

  -- Le mode d'emploi lui-même : lu par les trois rôles, écrit par aucun (il n'a pas de sécurité par ligne : les droits sont le seul verrou).
  select string_agg(r || ' ' || d || ' ' || t, ', ') into v
    from unnest(array['porte', 'robot_reflets', 'indicateurs']) r, unnest(array['mode_emploi_objets', 'mode_emploi_champs']) t,
         unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'SELECT']) d
   where has_table_privilege(r, ('public.' || t)::regclass, d) is distinct from (d = 'SELECT');
  if v is not null then raise exception 'Mode d''emploi : droits faux (lecture seule pour les trois rôles) : %', v; end if;
end $$;

-- 3. L'essai réel.
-- autre_valeur(colonne, type) : une expression SQL qui donne une AUTRE valeur VALABLE du même type ; null si on ne sait pas en fabriquer une.
create or replace function pg_temp.autre_valeur(p_col text, p_type regtype) returns text language plpgsql stable as $$
begin
  if p_type in ('text'::regtype, 'varchar'::regtype) then
    -- Une personne : un autre e-mail (une valeur hors liste serait refusée par la liste fermée, sans rien prouver).
    if p_col ~ '(_par$|^qui$|^utilisateur$)' then
      return format('case when %I = ''bob@exemple.test'' then ''carol@exemple.test'' else ''bob@exemple.test'' end', p_col);
    end if;
    return format('coalesce(%I, '''') || ''-essai''', p_col);
  elsif p_type in ('integer'::regtype, 'bigint'::regtype, 'smallint'::regtype, 'numeric'::regtype) then return format('coalesce(%I, 0) + 1', p_col);
  elsif p_type = 'boolean'::regtype then return format('not coalesce(%I, false)', p_col);
  elsif p_type = 'date'::regtype then return format('coalesce(%I, current_date) + 1', p_col);
  elsif p_type = 'timestamptz'::regtype then return format('coalesce(%I, now()) + interval ''1 day''', p_col);
  elsif p_type = 'uuid'::regtype then return 'gen_random_uuid()';
  elsif p_type = 'jsonb'::regtype then return format('coalesce(%I, ''{}''::jsonb) || ''{"essai": 1}''::jsonb', p_col);
  elsif p_type = 'text[]'::regtype then return format('coalesce(%I, ''{}''::text[]) || array[''essai'']', p_col);
  elsif p_type = 'uuid[]'::regtype then return format('coalesce(%I, ''{}''::uuid[]) || gen_random_uuid()', p_col);   -- 100 : lignes_du_bon
  elsif exists (select 1 from pg_type t where t.oid = p_type and t.typtype = 'e') then
    return format('(select e.enumlabel::%s from pg_enum e where e.enumtypid = %s and e.enumlabel::%s is distinct from %I order by e.enumsortorder limit 1)',
                  p_type, p_type::oid, p_type, p_col);
  end if;
  return null;
end $$;
-- essayer(objet, champ, id) : modifie le champ d'une ligne, regarde ce qui est écrit, et ANNULE.
-- Renvoie 'pris', 'remplace' (la base a écrit autre chose), 'refuse: <message>', 'format: <message>' (valeur refusée par un contrôle de
-- format, une clé étrangère ou une garde de lien : ne prouve rien) ou 'type' (on ne sait pas fabriquer une valeur).
-- La valeur est calculée UNE fois puis écrite telle quelle ; pour « id », la ligne est relue à sa nouvelle place.
create or replace function pg_temp.essayer(p_objet text, p_champ text, p_id text) returns text language plpgsql as $$
declare v_type regtype; v_type_exact text; v_expr text; v_voulu text; v_ecrit text; v_msg text; v_etat text; v_n int;
begin
  select a.atttypid::regtype, format_type(a.atttypid, a.atttypmod) into v_type, v_type_exact
    from pg_attribute a where a.attrelid = ('public.' || p_objet)::regclass and a.attname = p_champ;
  v_expr := pg_temp.autre_valeur(p_champ, v_type);
  if v_expr is null then return 'type'; end if;
  begin
    execute format('select ((%s)::%s)::text from public.%I where id::text = %L', v_expr, v_type_exact, p_objet, p_id) into v_voulu;
    execute format('update public.%I set %I = %L::%s where id::text = %L', p_objet, p_champ, v_voulu, v_type_exact, p_id);
    get diagnostics v_n = row_count;
    if p_champ = 'id' then
      execute format('select %I::text from public.%I where id::text = %L', p_champ, p_objet, v_voulu) into v_ecrit;
    else
      execute format('select %I::text from public.%I where id::text = %L', p_champ, p_objet, p_id) into v_ecrit;
    end if;
    if v_n = 0 then
      v_etat := 'remplace';   -- la vue ou la sécurité par ligne n'a rien écrit
    elsif p_champ = 'archive_le' then
      v_etat := case when (v_ecrit is null) = (v_voulu is null) then 'pris' else 'remplace' end;   -- la base met sa propre heure
    else
      v_etat := case when v_ecrit is not distinct from v_voulu then 'pris' else 'remplace' end;
    end if;
    raise exception 'annuler' using errcode = 'P0099', detail = v_etat;
  exception when others then
    get stacked diagnostics v_msg = message_text, v_ecrit = pg_exception_detail;
    if sqlstate = 'P0099' then return v_ecrit; end if;
    if sqlstate in ('23514', '23503', '23505') then return 'format: ' || v_msg; end if;
    return 'refuse: ' || v_msg;
  end;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = pg_my_temp_schema() loop
    execute format('grant execute on function %s to public', f.sig);
  end loop;
end $$;

set role porte;
create temp table ids_a as select * from pg_temp.peupler('espace-a', 'MARQA', '7300001');
grant select on ids_a to public;
-- Une facture encore à valider (écrite par le robot), et une ligne dans chaque table que peupler() ne remplit pas.
select pg_temp.entrer('espace-a', 'alice-marqa@exemple.test');
-- 050 : le registre et le mode d'emploi de l'espace A (sa copie du modèle), faits par le compte propriétaire : l'essai réel les modifie aussi.
reset role;
select public.preparer_espace('espace-a');
set role porte;
do $$
declare v_f uuid;
begin
  perform pg_temp.robot('n8n');
  insert into public.factures (fournisseur, numero, montant_ht, extraction)
  values ('Fournisseur MARQA', 'AV-1', 100, jsonb_build_object('fournisseur', jsonb_build_object('siren', pg_temp.siren('7300002')))) returning id into v_f;
  perform pg_temp.redevenir('porte', 'alice-marqa@exemple.test');
  create temp table a_valider as select v_f as id;
  perform set_config('app.par_ou', 'ecran', false);   -- 074 : le numéro ne se corrige qu'à l'écran
  update public.factures set numero = 'AV-1 corrigé' where id = v_f;   -- une correction
  perform set_config('app.par_ou', '', false);
  insert into public.suggestions_refusees_tous (article_fournisseur_id, refuse_par, article_reference_id, coefficient)
  values ((select article_id from ids_a), 'alice-marqa@exemple.test', (select reference_id from ids_a), 1);
  insert into public.suggestions_tentees (article_fournisseur_id) values ((select article_id from ids_a));
  insert into public.favoris (utilisateur, genre, cle) values ('alice-marqa@exemple.test', 'chantier', 'x');
  perform public.demander_ticket_n8n('validation');
  -- Le catalogue de vente (014) : une famille et un article, créés par la personne (« + »).
  insert into public.familles_articles (nom, type) values ('Famille MARQA', 'type01');
  insert into public.articles_vente (libelle, unite, prix_achat, code, famille_id)
  values ('Article MARQA', 'u', 10, 'ART-1', (select id from public.familles_articles where nom = 'Famille MARQA'));
end $$;
-- Les composants des ouvrages (015) : un ouvrage et sa ligne, dans un bloc À PART (cree_le = heure de la transaction : l'ouvrage doit être
-- plus récent que « Article MARQA », pour que la première ligne d'articles_vente essayée plus bas reste l'article).
do $$ begin
  insert into public.articles_vente (libelle, unite, type) values ('Ouvrage MARQA', 'u', 'compose');
  insert into public.articles_vente_composants (article_compose_id, composant_id, quantite, ordre)
  values ((select id from public.articles_vente where libelle = 'Ouvrage MARQA'), (select id from public.articles_vente where libelle = 'Article MARQA'), 2, 1);
end $$;
-- Un IBAN déclaré faux (019) : un autre IBAN que celui vérifié, sans facture.
do $$ begin
  perform public.declarer_iban_faux((select fournisseur_id from ids_a), 'DE89370400440532013000', null, 'Pas son compte', 'alice-marqa@exemple.test');
end $$;
-- Un IBAN saisi à la main (028, A48) : IBAN d'essai inventé (banque 19901).
do $$ begin
  perform public.saisir_iban((select fournisseur_id from ids_a), 'FR7619901000010000000000113', 'alice-marqa@exemple.test');
end $$;
-- Le lien article de vente ↔ référence des Achats (016), dans un bloc À PART : « Article MARQA » et la référence de peupler (active).
do $$ begin
  insert into public.articles_vente_references (article_vente_id, article_reference_id, quantite_vente_par_reference)
  values ((select id from public.articles_vente where libelle = 'Article MARQA'), (select reference_id from ids_a), 1);
end $$;
-- Les devis (017), D11 : la PREMIÈRE ligne de devis, devis_sections et devis_lignes est un brouillon (le contenu s'y essaie), dans un
-- bloc À PART (cree_le = heure de la transaction).
do $$
declare v_d uuid; v_s uuid;
begin
  insert into public.devis (nom) values ('Devis brouillon MARQA') returning id into v_d;
  insert into public.devis_sections (devis_id, titre) values (v_d, 'Section MARQA') returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type, unite, quantite, prix_achat, libelle) values (v_d, v_s, 'type01', 'u', 1, 10, 'Ligne MARQA');
end $$;
-- Puis, dans un AUTRE bloc, la première ligne de devis_figes, devis_pdf et devis_compteurs : un 2e devis finalisé, sa photo et son PDF
-- dans la même transaction (la photo est contrôlée à la fin de la transaction).
do $$
declare v_d uuid; v_s uuid;
begin
  insert into public.devis (nom) values ('Devis finalisé MARQA') returning id into v_d;
  insert into public.devis_sections (devis_id, titre) values (v_d, 'Section MARQA') returning id into v_s;
  insert into public.devis_lignes (devis_id, section_id, type, unite, quantite, prix_achat, libelle) values (v_d, v_s, 'type01', 'u', 1, 10, 'Ligne MARQA');
  update public.devis set statut = 'en_attente_envoi', total_ht = 10, total_tva = 2, total_ttc = 12 where id = v_d;
  insert into public.devis_figes (devis_id, photo) values (v_d, '{"marque": "MARQA"}');
  insert into public.devis_pdf (devis_id) values (v_d);
end $$;
-- Une décision sur une hausse (043) : écrite ici en direct avec le réglage local que pose decider_hausse (le jeu de peupler n'a qu'une date de prix,
-- donc pas de hausse ; le test 45 essaie la vraie fonction).
do $$ begin
  perform set_config('app.hausse_par_fonction', 'oui', true);
  insert into public.decisions_hausses (article_fournisseur_id, decision, prix_decision, date_vue, article_reference_id, coefficient_decision, decide_par)
  values ((select article_id from ids_a), 'a_negocier', 50, date '2026-11-02', (select reference_id from ids_a), 1, 'alice-marqa@exemple.test');
  perform set_config('app.hausse_par_fonction', '', true);
end $$;
-- Le résultat d'une négociation (048) : écrit ici en direct avec le réglage local que pose noter_resultat_decision (le test 49 essaie la vraie fonction).
do $$ begin
  perform set_config('app.resultat_par_fonction', 'oui', true);
  insert into public.resultats_decisions (decision_id, resultat, prix_obtenu, prix_avant, date_avant, saisi_par)
  values ((select id from public.decisions_hausses order by cree_le limit 1), 'obtenu', 45, 50, date '2026-11-02', 'alice-marqa@exemple.test');
  perform set_config('app.resultat_par_fonction', '', true);
end $$;
-- Le réglage d'une négociation (137) : écrit ici en direct avec le réglage local que pose regler_reference_negociation (le test 137 essaie la vraie fonction).
do $$ begin
  perform set_config('app.reference_par_fonction', 'oui', true);
  insert into public.negociations_references (decision_id, date_reference, prix_tape, origine_tape, facture_id, facture_reliee_par, decide_par)
  values ((select id from public.decisions_hausses order by cree_le limit 1), date '2026-11-02', 45, 'tape', (select facture_id from ids_a), 'personne', 'alice-marqa@exemple.test');
  perform set_config('app.reference_par_fonction', '', true);
end $$;
-- La copie d'un message (162) : écrite ici en direct avec le réglage local que pose noter_contacts_groupes (le test 162 essaie la vraie fonction).
do $$ begin
  perform set_config('app.copie_par_fonction', 'oui', true);
  insert into public.negociations_copies (decision_id, total_euros, prix_reference, date_reference, copie_par)
  values ((select id from public.decisions_hausses order by cree_le limit 1), 20, 100, date '2026-11-02', 'alice-marqa@exemple.test');
  perform set_config('app.copie_par_fonction', '', true);
end $$;
-- Une ligne du journal des négociations (063) : écrite ici en direct avec le réglage local que posent les trois portes (le test 65 essaie les vraies portes).
do $$ begin
  perform set_config('app.journal_negociation_par_fonction', 'oui', true);
  insert into public.journal_negociation (decision_id, article_fournisseur_id, type, auteur)
  values ((select id from public.decisions_hausses order by cree_le limit 1), (select article_id from ids_a), 'contact', 'alice-marqa@exemple.test');
  perform set_config('app.journal_negociation_par_fonction', '', true);
end $$;
-- Une contestation et son résultat (051) : écrits ici en direct avec les réglages locaux que posent contester_prix_ligne et noter_resultat_contestation
-- (le test 52 essaie les vraies fonctions).
do $$
declare v_c uuid;
begin
  perform set_config('app.contestation_par_fonction', 'oui', true);
  insert into public.contestations (ligne_id, facture_id, article_fournisseur_id, resultat_decision_id, prix_negocie, prix_facture, quantite, montant_demande, conteste_par)
  values ((select l.id from public.lignes_facture_lues l where l.facture_id = (select facture_id from ids_a) and l.archive_le is null order by l.position limit 1),
          (select facture_id from ids_a), (select article_id from ids_a), (select id from public.resultats_decisions order by cree_le limit 1),
          45, 50, 2, 10, 'alice-marqa@exemple.test')
  returning id into v_c;
  perform set_config('app.contestation_par_fonction', '', true);
  perform set_config('app.resultat_contestation_par_fonction', 'oui', true);
  insert into public.resultats_contestations (contestation_id, resultat, montant_obtenu, saisi_par) values (v_c, 'avoir_obtenu', 10, 'alice-marqa@exemple.test');
  perform set_config('app.resultat_contestation_par_fonction', '', true);
end $$;
-- Le réglage des Achats (044) : écrit ici en direct avec le réglage local que pose regler_periode_achats (le test 46 essaie la vraie fonction).
do $$ begin
  perform set_config('app.reglage_achats_par_fonction', 'oui', true);
  insert into public.reglages_achats (periode_mois) values (12);
  perform set_config('app.reglage_achats_par_fonction', '', true);
end $$;
-- Le module Courrier (055) : une boîte, son journal, une étiquette, un e-mail, sa pièce et une tournée (données inventées). Écrites par le propriétaire
-- (la porte n'écrit pas les tables des boîtes avant la PR 5) ; la porte les essaie ensuite en lecture et en modification (refusée).
reset role;
do $$
declare v_b uuid; v_c uuid;
begin
  insert into public.courrier_boites (code, adresse, nom_secret) values ('1', 'assistant-marqa@exemple.test', 'ESPACEA_COURRIER_IMAP_1') returning id into v_b;
  insert into public.courrier_boites_journal (boite_id, geste) values (v_b, 'ajoutee');
  insert into public.courrier_etiquettes (code, nom_affiche, module_cible, rang) values ('facture', 'Facture', 'achats', 1);
  insert into public.courrier_courriels (boite_id, cle_unicite, cle_type, recu_le, objet) values (v_b, md5('marqa') || md5('marqa-bis'), 'message_id', now(), 'Objet MARQA') returning id into v_c;
  insert into public.courrier_pieces (courriel_id, rang, nom_fichier, type_mime, taille_octets, fichier_path) values (v_c, 1, 'facture-marqa.pdf', 'application/pdf', 10, 'courrier/1/' || md5('marqa') || '/1');
  insert into public.courrier_tournees (boite_id, etat) values (v_b, 'reussie');
  insert into public.courrier_uids (boite_id, uidvalidity, uid, etat) values (v_b, 1, 1, 'vu');
end $$;
-- Le tri et les règles du Courrier (056) : une règle, son journal, la proposition de la pièce, puis son tri (jugé contre cette proposition).
do $$
declare v_r uuid; v_c uuid; v_p uuid; v_pr uuid;
begin
  insert into public.courrier_regles (numero, debut_objet, debut_objet_compare, etiquette) values (1, 'Objet', 'objet', 'facture') returning id into v_r;
  insert into public.courrier_regles_journal (regle_id, geste) values (v_r, 'ajoutee');
  select id into v_c from public.courrier_courriels order by cree_le limit 1;
  select id into v_p from public.courrier_pieces order by cree_le limit 1;
  insert into public.courrier_propositions (courriel_id, piece_id, proposition, regle_id) values (v_c, v_p, 'facture', v_r) returning id into v_pr;
  insert into public.courrier_tris (courriel_id, piece_id, etiquette, proposition_id, etiquette_proposee, regle_id, juste) values (v_c, v_p, 'facture', v_pr, 'facture', v_r, true);
end $$;
-- Le pont vers Achats (057) : le rangement d'un tri (une erreur, pour ne pas bloquer un futur tri) et un bordereau de livraison reçu.
do $$
declare v_t uuid; v_c uuid; v_p uuid;
begin
  select id, courriel_id, piece_id into v_t, v_c, v_p from public.courrier_tris order by cree_le limit 1;
  insert into public.courrier_rangements (tri_id, geste, cible_module, erreur) values (v_t, 'range', 'achats', 'essai du mode d''emploi');
  insert into public.achats_bl_recus (source_nom, source_ref, origine_module, origine_courriel_id, origine_piece_id, fichier_path, nom_fichier, type_mime, recu_le)
    values ('courriel:courrier', v_c || '/' || v_p, 'courrier', v_c, v_p, 'courrier/' || v_c || '/' || v_p, 'bl-essai.pdf', 'application/pdf', now());
end $$;
-- La lecture des factures de Courrier (058) : une ligne « lecture commencée » (sur un scan existant) et le réglage du moteur (écrit avec le réglage local que pose la fonction du réglage).
do $$
begin
  insert into public.factures_lectures_courrier (scan_id, essai, geste) values ((select id from public.factures_scans order by rang limit 1), 1, 'commencee');
  perform set_config('app.reglage_lecture_par_fonction', 'oui', true);
  insert into public.reglages_lecture_factures (lecture_factures_moteur) values ('notre_code');
  perform set_config('app.reglage_lecture_par_fonction', '', true);
end $$;
-- La lecture des BL scannés (139) : un essai et une lecture, écrits sous le rôle de la lecture (sa garde refuse toute autre voie), puis une demande de reprise par sa fonction.
select id as bl_139 from public.achats_bl_recus order by cree_le limit 1 \gset
select set_config('app.par_ou', 'robot:lecture', false);
select set_config('app.utilisateur', 'robot:lecture', false);
set role robot_lecture;
insert into public.achats_bl_lectures_commencees (bl_recu_id, essai, geste) values (:'bl_139', 1, 'commencee');
insert into public.achats_bl_lectures (bl_recu_id, origine, geste, numero, etat, essai, modele, lecture_ref)
  values (:'bl_139', 'ia', 'lecture', 'BL-100', 'lu', 1, 'exemple/modele', :'bl_139' || '/1');
insert into public.achats_bl_ecritures_main (bl_recu_id, rang, texte, ligne_reference, ligne_designation, lecture_ref) values (:'bl_139', 1, 'Chantier essai', 'R-1', 'Sac A', :'bl_139' || '/1');   -- 180
reset role;
select set_config('app.par_ou', '', false);
select set_config('app.utilisateur', 'alice-marqa@exemple.test', false);
do $$ begin
  perform set_config('app.bl_reprise_par_fonction', 'oui', true);
  insert into public.achats_bl_reprises (bl_recu_id, lot) select id, gen_random_uuid() from public.achats_bl_recus order by cree_le limit 1;
  perform set_config('app.bl_reprise_par_fonction', '', true);
end $$;
-- Les préférences par personne (059) : une préférence de vue (donnée inventée), écrite ici par le propriétaire ; seule la colonne archive_le est ouverte à la porte.
do $$ begin
  insert into public.preferences_personnes (utilisateur, genre, type_liste, cle, contenu)
    values ('alice-marqa@exemple.test', 'vue', 'factures', 'Essai du mode d''emploi', '{"filtre": {}}'::jsonb);
end $$;
-- La trésorerie (082) : la liste des personnes qui la voient, écrite par le propriétaire de la base (le geste d'installation) ; la porte ne l'écrit pas.
insert into public.tresorerie_acces (utilisateur) values ('alice-marqa@exemple.test');
set role porte;
grant select on a_valider to public;
-- La correction des lignes d'une facture (075) : une ligne d'état (donnée inventée), écrite sous le rôle de la porte avec la marque que posent les
-- fonctions de correction ; sans cette marque, rien ne s'y écrit (cadenas : c'est ce que l'essai plus bas vérifie).
do $$
declare v_l record;
begin
  select l.id, l.facture_id into v_l from public.lignes_facture_lues l where l.archive_le is null order by l.cree_le, l.id limit 1;
  perform set_config('app.m16_porte', '1', true);
  insert into public.lignes_facture_corrigees (ligne_id, facture_id, designation, champs_corriges)
    values (v_l.id, v_l.facture_id, 'Essai du mode d''emploi', array['ligne_designation']);
  perform set_config('app.m16_porte', '', true);
end $$;
-- Les contacts d'un fournisseur (078) : un contact (donnée inventée), écrit sous le rôle de la porte avec la marque que posent les fonctions des contacts ;
-- sans cette marque, rien ne s'y écrit (cadenas : c'est ce que l'essai plus bas vérifie).
do $$ begin
  perform set_config('app.contacts_fournisseur_porte', '1', true);
  insert into public.contacts_fournisseur (fournisseur_id, nom, telephone, email, principal)
    values ((select id from public.fournisseurs order by cree_le, id limit 1), 'Contact du mode d''emploi', '04 00 00 00 00', 'contact-essai@exemple.test', true);
  perform set_config('app.contacts_fournisseur_porte', '', true);
end $$;
-- 234 : l'agence d'un contact (contacts_fournisseur.etablissement_id) est au mode d'emploi, « non modifiable » en direct comme les autres champs d'un contact
-- (l'essai plus bas vérifie le vrai verrou).
do $$ begin
  if not exists (select 1 from pg_temp.mode_champs() m where m.objet = 'contacts_fournisseur' and m.champ = 'etablissement_id' and m.modifiable = 'non' and m.archive_le is null) then
    raise exception '234 : contacts_fournisseur.etablissement_id manque au mode d''emploi (ou n''y est pas « non »)';
  end if;
end $$;
-- 121 : la marque « saisie à la main » et un refus de rapprochement (données inventées), écrits sous le rôle de la porte avec la marque que posent les fonctions de la saisie ;
-- sans cette marque, rien ne s'y écrit (cadenas : c'est ce que l'essai plus bas vérifie).
do $$
declare v_a uuid; v_b uuid;
begin
  select i.id into v_a from public.factures_identite i order by i.cree_le, i.id limit 1;
  select i.id into v_b from public.factures_identite i where i.id <> v_a order by i.cree_le, i.id limit 1;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_a_la_main (facture_id) values (v_a);
  insert into public.factures_meme_refus (manuelle_id, autre_id) values (v_a, v_b);
  perform set_config('app.facture_main_porte', '', true);
end $$;
-- 128 : une confirmation « Oui, c'est la même facture » et un écart gardé (données inventées), même marque que ci-dessus.
do $$
declare v_a uuid; v_b uuid;
begin
  select i.id into v_a from public.factures_identite i order by i.cree_le, i.id limit 1;
  select i.id into v_b from public.factures_identite i where i.id <> v_a order by i.cree_le, i.id limit 1;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_confirmes (manuelle_id, autre_id, scan_id) values (v_a, v_b, (select s.id from public.factures_scans s order by s.cree_le, s.id limit 1));
  insert into public.factures_saisie_ecarts_gardes (facture_id, champ, valeur_lue) values (v_a, 'montant_ttc', '1');
  -- 194 : un PDF joint à une saisie à la main (données inventées), même marque.
  insert into public.factures_pdf_joints (facture_id, scan_id) values (v_a, (select s.id from public.factures_scans s order by s.cree_le, s.id limit 1));
  perform set_config('app.facture_main_porte', '', true);
end $$;
-- 198 : une annulation de « Oui » (données inventées), sur un SECOND « Oui » (l'annulation cache le sien : le premier doit rester visible aux autres contrôles).
do $$
declare v_a uuid; v_b uuid; v_c uuid;
begin
  select i.id into v_a from public.factures_identite i order by i.cree_le, i.id limit 1;
  select i.id into v_b from public.factures_identite i where i.id <> v_a order by i.cree_le, i.id limit 1;
  perform set_config('app.facture_main_porte', '1', true);
  insert into public.factures_meme_confirmes (manuelle_id, autre_id, scan_id) values (v_b, v_a, (select s.id from public.factures_scans s order by s.cree_le, s.id limit 1)) returning id into v_c;
  insert into public.factures_meme_defaits (confirmation_id, manuelle_id, autre_id, scan_id, dernier_rang)
    values (v_c, v_b, v_a, (select s.id from public.factures_scans s order by s.cree_le, s.id limit 1), 0);
  perform set_config('app.facture_main_porte', '', true);
end $$;
-- 136 : une écriture de chantier retenue (donnée inventée), posée avec la marque de la base (seule façon d'y écrire).
do $$
begin
  perform set_config('app.noms_chantiers_lus_porte', '1', true);
  insert into public.noms_chantiers_lus (ecrit, chantier_id, fournisseur_id)   -- 158 : une écriture vaut pour un fournisseur
  values ('chantier essai lot 1', (select c.id from public.chantiers c order by c.cree_le, c.id limit 1), (select f.id from public.fournisseurs f order by f.cree_le, f.id limit 1));
  perform set_config('app.noms_chantiers_lus_porte', '', true);
end $$;
-- 177 : ce qu'une personne a fait de la proposition de ce lien (donnée inventée).
insert into public.choix_ia_verdicts (lien_id, facture_id, endroit, verdict)
select n.id, i.id, 'facture', 'valide' from (select id from public.noms_chantiers_lus order by cree_le, id limit 1) n, (select id from public.factures_identite order by cree_le, id limit 1) i;
-- 181 : un compte (chargé par le compte propriétaire, seul à le pouvoir), un lien du carnet, ce qu'une personne en a fait, et un compte choisi (données inventées), avec la marque de la porte.
select current_user as role_181 \gset
reset role;
select public.charger_comptes('[{"numero": "601000", "libelle": "Achats de matières", "utile": true, "categories": ["materiaux"]}]'::jsonb);
set role :"role_181";
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_l record; v_c uuid := (select c.id from public.comptes_comptables c limit 1); v_n uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.comptes_porte', 'personne', true);
  select l.id, l.facture_id into v_l from public.lignes_facture_lues l order by l.cree_le, l.id limit 1;
  insert into public.carnet_comptes (fournisseur_id, cle, code, designation, compte_id)
    values ((select f.id from public.fournisseurs f order by f.cree_le, f.id limit 1), 'c:essai 1', 'ESSAI-1', 'Article essai', v_c) returning id into v_n;
  insert into public.carnet_comptes_verdicts (lien_id, facture_id, ligne_id, verdict) values (v_n, v_l.facture_id, v_l.id, 'appris');
  insert into public.comptes_factures (facture_id, niveau, ligne_id, reponse, compte_id) values (v_l.facture_id, 'ligne', v_l.id, 'compte', v_c);
  perform set_config('app.comptes_porte', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 187 : le vendu d'un chantier et le mode de la rentabilité (données inventées), écrits PAR LES FONCTIONS (seule façon d'y écrire) ; l'écran et une personne le temps du bloc.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.changer_vendu_chantier((select c.id from public.chantiers c where not c.archive order by c.cree_le, c.id limit 1), 1000, 'alice@exemple.test');
  perform public.regler_mode_rentabilite('autonome', date '2026-12-01', 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 219 : une demande de création chez le logiciel de chantier (données inventées).
do $$
declare v_id uuid := gen_random_uuid(); v_c uuid := (select c.id from public.chantiers c order by c.cree_le, c.id limit 1);
begin
  perform set_config('app.creation_tiers', '1', true);
  insert into public.creations_tiers (id, connecteur, nom, client, date_debut, date_fin, adresse, vendu_ht, budget_ht, qui)
  values (v_id, 'essai', 'Demande essai', 'Client essai', date '2027-01-11', date '2027-02-26', '1 rue des Exemples', 100, 100, 'alice@exemple.test');
  insert into public.creations_tiers_evenements (creation_id, type, essai, chantier_ref, chantier_id, qui)
  values (v_id, 'cree', 1, 'c1', v_c, 'alice@exemple.test');
  perform set_config('app.creation_tiers', '', true);
end $$;
-- 207 : la copie du logiciel de chantier (données inventées) : les miroirs et l'historique par la voie du robot, le lien par une personne à l'écran.
do $$
declare v_role text := current_user; v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_lot uuid;
begin
  set role robot_tiers;
  perform set_config('app.par_ou', 'robot:tiers', false);
  perform set_config('app.utilisateur', 'robot:tiers', false);
  perform public.tiers_entrer_copie();
  v_lot := public.tiers_commencer_echange('essai', 'copie_nuit', 'nuit');
  perform public.tiers_ranger_objets(v_lot, 'chantiers', null, '[{"ref":"c1","nom":"Chantier essai","statut":"en_cours","vendu_ht":100}]', true);
  perform public.tiers_ranger_objets(v_lot, 'taches', 'c1', '[{"ref":"t1","chantier_ref":"c1","nom":"Tâche essai"}]', true);
  perform public.tiers_ranger_heures(v_lot, date '2026-12-01', date '2026-12-01', '[{"jour":"2026-12-01","chantier_ref":"c1","personne_ref":"p1","personne_nom":"Personne essai","heures":1,"cout_ht":100}]');
  perform public.tiers_ranger_achats(v_lot, date '2026-12-01', date '2026-12-01', '[{"ref":"a1","chantier_ref":"c1","total_ht":100,"date_validation":"2026-12-01"}]');   -- 224
  perform public.tiers_finir_echange(v_lot, 'reussi');
  perform set_config('app.tiers_copie', '', false);
  execute format('set role %I', v_role);
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.relier_chantier_tiers('c1', (select c.id::text from public.chantiers c where not c.archive order by c.cree_le, c.id limit 1), 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 209 : un envoi (données inventées), écrit avec la marque que posent ses fonctions ; l'écran et une personne le temps du bloc.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_lot uuid; v_e uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.envoi_fn', '1', true);
  insert into public.envois_lots (connecteur, empreinte, mots, voie, qui) values ('essai', 'empreinte essai', 'Oui, envoyer cette ligne', 'clic', 'alice@exemple.test') returning id into v_lot;
  insert into public.envois_tiers (lot_id, connecteur, objet_id, numero_origine, numero_envoye, rang_essai, fournisseur_id, fournisseur_nom, date_objet, contenu)
    values (v_lot, 'essai', (select i.id from public.factures_identite i order by i.cree_le, i.id limit 1), 'E-1', 'E-1', 1,
            (select f.id from public.fournisseurs f order by f.cree_le, f.id limit 1), 'Fournisseur essai', date '2026-12-01', '{}') returning id into v_e;
  insert into public.envois_tiers_parts (envoi_id, rang, cle, cible_id, cible_ref, categorie, designation, montant_ht)
    values (v_e, 1, 'essai', (select c.id from public.chantiers c order by c.cree_le, c.id limit 1), 'c1', 'materiaux', 'Article essai', 100);
  insert into public.envois_evenements (envoi_id, type, qui) values (v_e, 'note', 'alice@exemple.test');
  perform public.regler_date_envois(date '2026-12-01', 'alice@exemple.test');
  perform set_config('app.envoi_fn', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 190 : un lien de la mémoire des catégories et ce qu'une personne en a fait (données inventées), avec la marque de la porte.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_l record; v_n uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.categories_porte', 'geste', true);
  select l.id, l.facture_id into v_l from public.lignes_facture_lues l order by l.cree_le, l.id limit 1;
  insert into public.carnet_categories (fournisseur_id, cle, code, designation, categorie)
    values ((select f.id from public.fournisseurs f order by f.cree_le, f.id limit 1), 'c:essai 1', 'ESSAI-1', 'Article essai', 'materiaux') returning id into v_n;
  insert into public.carnet_categories_verdicts (lien_id, facture_id, ligne_id, verdict) values (v_n, v_l.facture_id, v_l.id, 'appris');
  perform set_config('app.categories_porte', '', true);
  -- 225 : un lien de la mémoire de « Aucun BL » et son verdict (données inventées), avec la marque de la porte.
  perform set_config('app.pas_de_bl_porte', 'geste', true);
  insert into public.carnet_pas_de_bl (fournisseur_id, cle, code, designation)
    values ((select f.id from public.fournisseurs f order by f.cree_le, f.id limit 1), 'c:essai 1', 'ESSAI-1', 'Article essai') returning id into v_n;
  insert into public.carnet_pas_de_bl_verdicts (lien_id, facture_id, ligne_id, verdict) values (v_n, v_l.facture_id, v_l.id, 'appris');
  perform set_config('app.pas_de_bl_porte', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 243 : un numéro de bon cité (donnée inventée).
insert into public.achats_bons_cites (facture_id, numero, cle)
  values ((select i.id from public.factures_identite i order by i.cree_le, i.id limit 1), 'BL-MODE-1', 'BLMODE1') on conflict do nothing;
-- 244 : une ligne du journal des regroupements (donnée inventée), écrite par le compte propriétaire (la porte ne fait que la lire).
do $$
declare v_role text := current_user;
begin
  reset role;
  insert into public.achats_regroupements_fiches (groupe, genre, fiche_gardee_id, reference_retiree)
    values (gen_random_uuid(), 'reference', (select a.id from public.articles_fournisseur a where a.espace_id = current_setting('app.espace_id') order by a.cree_le, a.id limit 1), 'ESSAI-1');
  execute format('set role %I', v_role);
end $$;
-- 247 : une règle de fiche (donnée inventée), écrite par le compte propriétaire (la porte ne fait que la lire).
do $$
declare v_role text := current_user;
begin
  reset role;
  insert into public.achats_regles_fiche (fournisseur_id, contient, unites, designation_fiche, unite_fiche)
    values ((select f.id from public.fournisseurs f where f.espace_id = current_setting('app.espace_id') order by f.cree_le, f.id limit 1), 'essai', array['u'], 'Article essai', 'u');
  execute format('set role %I', v_role);
end $$;
-- 142 : un point acquitté (donnée inventée), écrit sous le rôle de la porte avec la marque que pose la fonction ; l'écran et une personne le temps du bloc (la garde les exige).
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.points_acquittes_fonction', '1', true);
  insert into public.factures_points_acquittes (facture_id, controle, geste, etat_constate, constat, raison)
    values ((select i.id from public.factures_identite i order by i.cree_le, i.id limit 1), 'totaux', 'acquitter', 'alerte', 'Point du mode d''emploi', 'Essai du mode d''emploi');
  perform set_config('app.points_acquittes_fonction', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 157 : un BL lié à une facture (donnée inventée), écrit sous le rôle de la porte avec la marque que posent ses fonctions ; l'écran et une personne le temps du bloc.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.bl_par_fonction', 'oui', true);
  insert into public.achats_bl_liens (facture_id, bon_numero, bl_recu_id, geste, cle_facture_vue, cle_bl_vue, autre_facture_vue)
    select f.id, 'BL 1', (select b.id from public.achats_bl_recus b order by b.cree_le, b.id limit 1), 'valide', '1', '1', f.id
      from (select i.id from public.factures_identite i order by i.cree_le, i.id limit 1) f;
  perform set_config('app.bl_par_fonction', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 222 : le choix « BL » d'une ligne (donnée inventée), avec la marque que posent ses fonctions.
do $$
begin
  perform set_config('app.bl_par_fonction', 'oui', true);
  insert into public.achats_bl_choix (facture_id, endroit, ligne_id, choix)
    select l.facture_id, 'ligne', l.id, 'pas_de_bl' from public.lignes_facture_lues l order by l.cree_le, l.id limit 1;
  perform set_config('app.bl_par_fonction', '', true);
end $$;
-- 242 : un rejet de bon (donnée inventée), avec la marque que posent ses fonctions. Un « rejet annulé » : le bon reste normal pour la suite du test.
do $$
begin
  perform set_config('app.bl_rejet_par_fonction', 'oui', true);
  perform set_config('app.par_ou', 'ecran', true);
  insert into public.achats_bl_rejets (bl_recu_id, geste)
    select b.id, 'rejet_annule' from public.achats_bl_recus b order by b.cree_le, b.id limit 1;
  perform set_config('app.par_ou', '', true);
  perform set_config('app.bl_rejet_par_fonction', '', true);
end $$;
-- 246 : une correction posée sur la fiche d'un bon (donnée inventée), avec la marque que posent ses fonctions. Une remise : le bon garde ses valeurs.
do $$
begin
  perform set_config('app.bl_correction_par_fonction', 'oui', true);
  insert into public.achats_bl_corrections (bl_recu_id, champ, geste)
    select b.id, 'montant_ht', 'remis' from public.achats_bl_recus b order by b.cree_le, b.id limit 1;
  perform set_config('app.bl_correction_par_fonction', '', true);
end $$;
-- 206 : la trace d'une suppression (donnée inventée), avec la marque que posent ses fonctions. Un « remettre » : la pièce reste visible pour la suite du test.
do $$
begin
  perform set_config('app.suppression_par_fonction', 'oui', true);
  perform set_config('app.par_ou', 'ecran', true);   -- la garde n'accepte que l'écran ou l'assistant
  insert into public.achats_suppressions (bl_recu_id, geste, raison)
    select b.id, 'remettre', 'Essai du mode d''emploi' from public.achats_bl_recus b order by b.cree_le, b.id limit 1;
  perform set_config('app.par_ou', '', true);
  perform set_config('app.suppression_par_fonction', '', true);
end $$;
-- 233 : un bon de livraison saisi à la main (donnée inventée), écrit PAR SA FONCTION (le bon, sa lecture « saisie » et la ligne de la saisie).
do $$
begin
  perform set_config('app.par_ou', 'ecran', true);   -- une personne, par l'écran
  perform public.saisir_bon_main((select f.id from public.fournisseurs f order by f.id limit 1), 'BL-ESSAI-233', current_date);
  perform set_config('app.par_ou', '', true);
end $$;
-- 211 : une ligne dans chacune des onze tables des Échéances (données inventées), écrites PAR LES FONCTIONS du module ; la dernière (l'envoi) par la voie de la routine.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_p uuid; v_o uuid; v_f uuid; v_d uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.crmsql_poser_etiquettes_protegees();
  v_p := public.crmsql_creer_personne('Salarié A', null, null, null, null, null, null, null, array[(select e.id from public.crmsql_etiquettes e where e.code = 'salarie')], false, 'alice@exemple.test');
  perform public.echeances_poser_listes_de_depart();
  v_o := (public.echeances_creer_objet('Utilitaire 1', 'vehicule') ->> 'id')::uuid;
  v_d := (select d.id from public.echeances_documents d where d.code = 'ct_utilitaire_leger');
  v_f := (public.echeances_ajouter(v_d, v_o, public.echeances_jour() + 100) ->> 'id')::uuid;
  perform public.echeances_modifier(v_f, '{"rappel_jours": 15}');
  v_f := (public.echeances_ajouter_fichier(v_f, 'echeances/' || v_f || '/' || repeat('a', 64) || '.pdf', 'controle.pdf', 100, repeat('a', 64)) ->> 'id')::uuid;
  perform public.echeances_noter_ouverture(v_f);
  perform public.echeances_poser_non_concerne((select d.id from public.echeances_documents d where d.code = 'mutuelle'), v_p);
  perform public.echeances_regler_dossier(v_p, '{"poste": "Maçon"}');
  perform public.echeances_regler_courriel(true, array['bureau@exemple.fr']);
  perform set_config('app.par_ou', 'robot:routine', false);
  perform set_config('app.utilisateur', 'robot:routine', false);
  perform public.echeances_noter_envoi(date '2026-12-21', 1, 1);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- La trésorerie (082) : une ligne dans chaque table, écrites PAR LES FONCTIONS du module (seule façon d'y écrire), sous le rôle de la porte, voie « écran » le temps du bloc
-- (la règle de sécurité par ligne ne montre rien aux autres voies). Données inventées.
do $$
declare v_avant text := coalesce(current_setting('app.par_ou', true), ''); v_s uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  v_s := (public.tresorerie_creer_societe('Société A', 'fournisseur') ->> 'id')::uuid;
  perform public.tresorerie_ajouter_ligne(v_s, 'F-1', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 10, 'virement', false);
  perform public.tresorerie_saisir_solde(1000, public.tresorerie_aujourdhui());
  perform public.tresorerie_creer_repetition(v_s, 'mois', 5, 100, 'virement', false);
  perform public.tresorerie_regler_depart(public.tresorerie_aujourdhui());   -- 083 : le jour J du pont (table tresorerie_reglages)
  perform set_config('app.par_ou', v_avant, false);
end $$;
-- 085 : le journal des copies de nuit (tresorerie_copies) : une ligne, écrite par la fonction du robot de copie (voie « robot:copie »), puis la voie et la personne d'avant sont remises.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.par_ou', 'robot:copie', false);
  perform set_config('app.utilisateur', 'robot:copie', false);
  perform public.tresorerie_noter_copie(true, 'ok');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 101 : une paire « Ce sont deux factures » (tresorerie_pas_doublons), écrite PAR LA FONCTION du module, voie « écran » le temps du bloc : une ligne des Achats (une facture
-- inventée de l'espace, ajoutée par le bouton de l'écran) et une ligne saisie.
do $$
declare v_avant text := coalesce(current_setting('app.par_ou', true), ''); v_s uuid; v_l1 uuid; v_l2 uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  v_s := (select s.id from public.tresorerie_societes s order by s.cree_le, s.id limit 1);
  v_l1 := (public.tresorerie_ajouter_ligne_facture((select i.id from public.factures_identite i order by i.id limit 1)) ->> 'id')::uuid;
  v_l2 := (public.tresorerie_ajouter_ligne(v_s, 'F-3', public.tresorerie_aujourdhui(), 100, false, public.tresorerie_aujourdhui() + 10, 'virement', false) ->> 'id')::uuid;
  perform public.tresorerie_pas_doublon(v_l1, v_l2);
  perform set_config('app.par_ou', v_avant, false);
end $$;
-- 120 : le répertoire cœur (crmsql_) : une ligne dans chacune des cinq tables, écrites PAR LES FONCTIONS (seule façon d'y écrire : le cadenas refuse tout insert direct), voie « écran »
-- le temps du bloc. Les étiquettes protégées se posent à la première création. Données inventées.
do $$
declare v_avant text := coalesce(current_setting('app.par_ou', true), ''); v_o uuid; v_p uuid; v_e uuid; v_f uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_e from public.crmsql_etiquettes e where e.code = 'client_entreprise';
  select e.id into v_f from public.crmsql_etiquettes e where e.code = 'client_particulier';
  v_o := public.crmsql_creer_organisation('Société du mode d''emploi', null, null, null, null, null, null, null, null, array[v_e], false, 'personne-a@exemple.test');
  v_p := public.crmsql_creer_personne('Personne du mode d''emploi', v_o, null, null, null, null, null, null, array[v_f], false, 'personne-a@exemple.test');
  perform set_config('app.par_ou', v_avant, false);
end $$;
-- 214 : les visites (crmsql_affaires, visites, visites_elements) : une ligne de chaque, PAR LA FONCTION (seule façon d'y écrire), rôle porte, voie « écran » ; puis le rôle et la voie d'avant.
select current_user as role_214 \gset
set role porte;
do $$
declare v_e uuid; v_p uuid; v_par text := coalesce(current_setting('app.par_ou', true), '');
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform public.crmsql_poser_etiquettes_protegees();
  select e.id into v_e from public.crmsql_etiquettes e where e.code = 'client_particulier';
  v_p := public.crmsql_creer_personne('Client visité du mode d''emploi', null, null, null, null, null, null, null, array[v_e], false, 'alice@exemple.test');
  perform public.visite_envoyer(gen_random_uuid(), 'personne', v_p, gen_random_uuid(), '1 rue Essai', gen_random_uuid(), 'texte', 'Visite du mode d''emploi', null, null, null, null, null, 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
end $$;
set role :"role_214";
-- gabarit:debut mode-emploi
-- gabarit:verrou-debut
-- Module témoin : sa table n'est installée dans aucune base, ce bloc ne fait donc rien ici. Un module né du gabarit le recopie et sa table y reçoit une ligne.
-- gabarit:verrou-fin
select current_user as role_temoin \gset
set role porte;
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  if to_regprocedure('public.temoin_ajouter(text, date, numeric)') is null then return; end if;
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.temoin_ajouter('Ligne du mode d''emploi', date '2026-12-27', 100);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
set role :"role_temoin";
-- gabarit:mode-emploi
select current_user as role_208 \gset
set role porte;
-- 208 : un taux et une case d'heures, écrits par leurs fonctions (le cadenas refuse tout insert direct), sur un salarié inventé ; voie « écran », puis la voie et la personne d'avant.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_p uuid; v_s uuid; v_lundi date := date_trunc('week', (now() at time zone 'Europe/Paris'))::date;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  select e.id into v_s from public.crmsql_etiquettes e where e.code = 'salarie';
  v_p := public.crmsql_creer_personne('Salarié du mode d''emploi', null, null, null, null, null, null, null, array[v_s], false, 'alice@exemple.test');
  perform public.poser_taux_personne(v_p, 100, 'alice@exemple.test');
  perform public.enregistrer_heures_semaine(v_lundi, jsonb_build_array(jsonb_build_object('personne_id', v_p,
    'chantier_id', (select c.id from public.chantiers c where not c.archive and c.statut not in ('termine', 'suspendu') order by c.cree_le, c.id limit 1), 'jour', v_lundi, 'heures', 1)), 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
set role :"role_208";
-- 088 : le réglage de l'IA (reglages_ia) : une ligne, écrite par une PERSONNE à l'écran (donnée inventée), puis la voie et la personne d'avant sont remises.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  insert into public.reglages_ia (module, case_code, cible_type, cible_cle, mode) values ('achatsfactures', 'agence', 'fournisseur', 'fournisseur-mode-emploi', 'manuel');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 090 : une passe de suggestions de l'IA, un lot et un article de lot (écrits comme le service : par l'écran, une personne ; données inventées), puis la voie et la personne d'avant sont remises.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_passe uuid; v_lot uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  insert into public.suggestions_ia_passes (lancee_par, bail_expire_le, plafond_eur, modele) values ('alice@exemple.test', now() + interval '150 seconds', 2, 'modele-essai') returning id into v_passe;
  insert into public.suggestions_ia_lots (passe_id, rang, essai, source_ref) values (v_passe, 1, 1, v_passe::text || '/1/1') returning id into v_lot;
  insert into public.suggestions_ia_lots_articles (lot_id, passe_id, article_fournisseur_id) select v_lot, v_passe, a.id from public.articles_fournisseur a limit 1;
  update public.suggestions_ia_passes set etat = 'terminee', fin_le = now() where id = v_passe;
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 232 : une passe de suggestions de comptes et une réponse (écrites comme le service : par l'écran, une personne, sous la marque de la passe ; données inventées), puis la voie et la
-- personne d'avant sont remises.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_passe uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform set_config('app.suggestions_comptes_porte', 'passe', true);
  insert into public.suggestions_comptes_passes (lancee_par, bail_expire_le, plafond_eur, modele) values ('alice@exemple.test', now() + interval '150 seconds', 2, 'modele-essai') returning id into v_passe;
  insert into public.suggestions_comptes_reponses (passe_id, niveau, cle, designation, surete, modele, issue) values (v_passe, 'designation', 'd:article essai', 'Article essai', 0.5, 'modele-essai', 'rien');
  perform set_config('app.suggestions_comptes_porte', '', true);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 091 : un écart de lecture et sa cause (écrits comme le service : par l'écran, une personne ; données inventées), puis la voie et la personne d'avant sont remises.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_e uuid; v_x uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  insert into public.ecarts_lecture (type_lecture, objet_type, objet_id, champ, valeur_lue_brute, valeur_humaine, lu_le) values ('facture_achat', 'facture', 'f-mode-emploi', 'montant_ttc', '100', '120', now() - interval '1 day') returning id into v_e;
  insert into public.ecarts_causes (source_ecart, ecart_id, cause) values ('ecarts_lecture', v_e, 'autre');
  -- 092 : une erreur connue, un geste de son journal et le rattachement de l'écart ci-dessus (dans le même bloc, pour réutiliser l'écart), écrits comme le service (écran, une personne ; données inventées).
  insert into public.erreurs_connues (libelle, type_lecture, champ) values ('Erreur du mode d''emploi', 'facture_achat', 'montant_ttc') returning id into v_x;
  insert into public.erreurs_connues_journal (erreur_id, geste, correctif_type, description) values (v_x, 'correctif_note', 'autre', 'Correctif d''essai du mode d''emploi');
  insert into public.erreurs_connues_ecarts (erreur_id, source_ecart, ecart_id, origine) values (v_x, 'ecarts_lecture', v_e, 'main');
  -- 107 : un acquittement d'un écart (écran, une personne ; données inventées).
  insert into public.ecarts_acquittements (source_ecart, ecart_id, geste, phrase) values ('ecarts_lecture', v_e, 'resolu', 'Acquittement du mode d''emploi');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 093 : un IBAN reconnu, écrit PAR LA FONCTION (le cadenas refuse toute écriture directe : la ligne d'essai ne peut pas venir d'un insert), pour la facture acceptée de peupler (F-1) ; l'écran, une personne, données inventées.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_f uuid := (select facture_id from ids_a);
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.reconnaitre_iban(v_f, (select f.fournisseur_siren from public.factures f where f.id = v_f), null, 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 100 : une affectation, écrite PAR LA FONCTION (le cadenas refuse toute écriture directe), sur la facture acceptée de peupler (F-1) : la catégorie de toute la facture ; l'écran, une personne.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_f uuid := (select facture_id from ids_a);
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.affecter_facture(v_f, 'quoi', 'facture', null, null, null, 'categorie', null, 'materiaux', null, null, null, 'alice@exemple.test');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 104 : une marque « Traitée » (ordre en bloc), écrite comme la fonction du bloc (l'écran, une personne) sur une facture acceptée SANS cases ; données inventées.
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_f uuid;
begin
  select i.id into v_f from public.factures_identite i
   where public.statut_facture_ia(i.id) = 'acceptee'
     and not exists (select 1 from public.propositions_ia p where p.objet_type = 'facture' and p.objet_cle = i.id::text)
   order by i.id limit 1;
  if v_f is null then raise exception '104 : aucune facture acceptée sans cases dans peupler'; end if;
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  insert into public.marques_traitee_ia (facture_id, action, lot_id, motif) values (v_f, 'poser', gen_random_uuid(), 'Ordre en bloc du mode d''emploi');
  -- Les cases d'une facture « à valider » (propositions_ia, dont une proposition de l'IA posée par la voie du robot des règles) puis le jugement de la proposition
  -- (validations_ia) par LA FONCTION de la porte, comme l'écran (elle écrit aussi la réponse « Où » de la facture, 100).
  select i.id into v_f from public.factures_identite i
   where public.statut_facture_ia(i.id) = 'a_valider' and i.chantier_id is null and i.archive_le is null
     and not exists (select 1 from public.affectations_achats a where a.facture_id = i.id)
   order by i.id limit 1;
  if v_f is null then raise exception '104 : aucune facture à valider dans peupler'; end if;
  perform public.assurer_cases_facture(v_f, 'arrivee');
  perform set_config('app.par_ou', 'robot:regles', false);
  perform set_config('app.utilisateur', 'robot:regles', false);
  insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur) values ('achatsfactures', 'chantier', 'facture', v_f::text, 'aucun', 'manuel', 'lecture');
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'personne1@exemple.fr', false);
  perform public.valider_cases_ia(v_f, '[{"case_code": "chantier", "valeur": "aucun", "valeur_affichee": "aucun", "proposition_attendue": "aucun"}]'::jsonb);
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 097 : une note d'article interne, écrite PAR LA FONCTION (le cadenas refuse toute écriture directe), sur l'article de référence de peupler ; une personne, données inventées.
do $$
declare v_qui text := coalesce(current_setting('app.utilisateur', true), '');
begin
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  perform public.ajouter_note_article_reference((select reference_id from ids_a), 'Note d''essai du mode d''emploi', 'alice@exemple.test');
  perform set_config('app.utilisateur', v_qui, false);
end $$;
-- 074 : l'essai réel est celui de l'ÉCRAN (le numéro d'une facture ne se corrige que par cette voie) ; la voie est remise à vide après le bloc.
select set_config('app.par_ou', 'ecran', false);

-- Le prévisionnel (081) : une ligne dans chacune des onze tables, écrite SOUS LE RÔLE DE LA PORTE par la voie écran, avec les fonctions du module (les tables n'ont
-- ni journal automatique ni autre chemin : la règle de sécurité par ligne ne laisse passer que porte + écran). Données inventées.
do $$
declare v_r uuid; v_l uuid; v_d uuid; v_d2 uuid; v_s uuid; v_ch uuid;
begin
  perform public.previsionnel_ajouter_fichier(2026, 'previsionnel-essai.xlsx', md5('f1') || md5('f2'), 'previsionnel/essai/f1', 1000, 2);
  v_r := (public.previsionnel_ajouter_rubrique(2026, 'masse_salariale', 'Masse salariale', 'salaires_bruts', 1) ->> 'rubrique_id')::uuid;
  v_l := (public.previsionnel_ajouter_ligne(2026, 'salarie_1', 'masse_salariale', 'Salarié 1', '641100', false, 1) ->> 'ligne_id')::uuid;
  v_d := (public.previsionnel_ajouter_document('balance', 'balance-essai.pdf', md5('d1') || md5('d2'), 'previsionnel/essai/d1', 'application/pdf', date '2026-03-01', null) ->> 'document_id')::uuid;
  v_d2 := (public.previsionnel_ajouter_document('bulletin', 'bulletin-essai.pdf', md5('e1') || md5('e2'), 'previsionnel/essai/e1', 'application/pdf', date '2026-03-01', 'M001') ->> 'document_id')::uuid;
  v_s := (public.previsionnel_ajouter_solde(v_d, '641100', 10000, 0) ->> 'solde_id')::uuid;
  perform public.previsionnel_ajouter_valeur_lue(v_l, 3, 10000, v_d, 'code', null, 1, 2, null, v_s, null, array['641100']);
  v_ch := (public.previsionnel_changer_montant(v_l, 3, 12000, 'fichier_client', null, null) ->> 'changement_id')::uuid;
  perform public.previsionnel_confirmer_fichier(v_ch, 'c_est_bon');
  perform public.previsionnel_ajouter_correspondance('compte', '641100', v_l, 2026);
  perform public.previsionnel_poser_question('autre', 'essai', 'Une question d''essai du mode d''emploi ?', v_l, 3);
  perform public.previsionnel_valider_mois(2026, 3);
  -- 125 : un repère (cadre du chiffre sur la page du PDF) de la balance d'essai, rangé par la fonction de la voie écran.
  perform public.previsionnel_noter_reperes(v_d, jsonb_build_array(jsonb_build_object('nature', 'debit', 'cle', '641100', 'page', 1, 'x', 0.5, 'y', 0.15, 'largeur', 0.05, 'hauteur', 0.01)));
  -- 127 : un repère (cadre d'une ligne sur la page du PDF) de la facture d'essai, rangé par la fonction de la voie écran.
  perform public.factures_noter_reperes((select facture_id from ids_a), jsonb_build_array(jsonb_build_object('nature', 'ligne', 'position',
    (select min(l."position") from public.lignes_facture_lues l where l.facture_id = (select facture_id from ids_a) and l.archive_le is null), 'page', 1, 'x', 0.1, 'y', 0.3, 'largeur', 0.8, 'hauteur', 0.02)));
  -- 130 : un passage (la facture d'essai recensée dans un lot d'essai), rangé par la fonction de la voie écran.
  perform public.factures_passages_noter(gen_random_uuid(), 'essai', jsonb_build_array(jsonb_build_object('facture_id', (select facture_id from ids_a), 'genre', 'pdf_texte')));
  -- 138 : un statut des contrôles (écrit par la fonction du serveur, voie écran) et le réglage de l'espace (empreinte inventée) ; la file a déjà ses demandes (déclencheurs de peupler).
  perform public.factures_controles_ecrire(jsonb_build_array(jsonb_build_object('facture_id', (select facture_id from ids_a), 'cle', 'n:fournisseur essai', 'etat', 'aucun',
    'nb_anomalies', 0, 'nb_a_verifier', 0, 'version_regle', 1, 'pastille', jsonb_build_object('niveau', 'ok', 'rouge', false, 'texte', 'Contrôles automatiques : tout va bien'))), 'remplissage');
  perform public.factures_controles_noter_empreinte(repeat('a', 64), 1);
end $$;
-- 231 : les e-mails envoyés depuis l'appli (courriels_envois, courriels_envois_issues) : une réservation et son issue, PAR LES FONCTIONS (seule façon d'y écrire),
-- rôle porte, voie « écran », une personne ; puis la personne d'avant. Données inventées.
select current_user as role_231 \gset
set role porte;
do $$
declare v_par text := coalesce(current_setting('app.par_ou', true), ''); v_qui text := coalesce(current_setting('app.utilisateur', true), ''); v_e uuid;
begin
  perform set_config('app.par_ou', 'ecran', false);
  perform set_config('app.utilisateur', 'alice@exemple.test', false);
  v_e := (public.courriel_reserver(gen_random_uuid(), 'essai', '{"essai": "mode-emploi"}', array['bureau@exemple.fr'], null, null, 0, 0, null) ->> 'envoi_id')::uuid;
  perform public.courriel_noter_issue(v_e, 'parti');
  perform set_config('app.par_ou', v_par, false);
  perform set_config('app.utilisateur', v_qui, false);
end $$;
set role :"role_231";

do $$
declare m record; v_id text; v_res text; v_fautes text := ''; v_ecarts text := ''; v_decidee text := (select facture_id from ids_a)::text;
  v_a_valider text := (select id from a_valider)::text;
  -- Sur la fiche facture, ces champs se remplissent AVEC la décision (statut, motifs, décideur) ou sont des liens : l'essai « sur une facture
  -- à valider » ne les regarde pas seuls (le refus après la décision, lui, est essayé pour tous).
  v_avec_decision text[] := array['statut', 'motif_refus', 'motif_acceptation', 'acceptee_malgre_alerte', 'type_document',
                                  'fournisseur_id', 'etablissement_id', 'chantier_id', 'decide_par', 'decide_par_id', 'date_decision'];
  -- Écarts connus : le mode d'emploi dit « non » (c'est la règle), mais la porte peut encore écrire ces champs en direct. Écrits dans
  -- REGLES.md (« à cadenasser ») ; a-activer/003 ferme valide_par et refuse_par. Signalés par un avis, pas bloquants.
  v_ecarts_connus text[] := array['rapprochements_articles_tous.valide_le', 'rapprochements_articles_tous.valide_par',
                                  'suggestions_refusees_tous.refuse_le', 'suggestions_refusees_tous.refuse_par'];
  v_bloque boolean;
begin
  for m in select * from pg_temp.mode_champs() where archive_le is null order by objet, champ loop
    -- La ligne essayée : la facture décidée (F-1) pour les objets de facture, sinon la première ligne visible.
    if m.objet in ('factures', 'factures_identite') then
      v_id := v_decidee;
    else
      execute format('select id::text from public.%I order by cree_le limit 1', m.objet) into v_id;
    end if;
    if v_id is null then
      v_fautes := v_fautes || format(E'\n  %s : aucune ligne de test (ajoute-en une plus haut)', m.objet);
      continue;
    end if;
    v_res := pg_temp.essayer(m.objet, m.champ, v_id);
    if v_res = 'type' then
      v_fautes := v_fautes || format(E'\n  %s.%s : type non géré par autre_valeur()', m.objet, m.champ);
      continue;
    end if;
    v_bloque := v_res like 'refuse:%' or v_res = 'remplace';
    if (m.objet || '.' || m.champ) = any (v_ecarts_connus) then
      if not v_bloque then v_ecarts := v_ecarts || ' ' || m.objet || '.' || m.champ; end if;
      continue;
    end if;
    if m.modifiable in ('oui', 'apres_decision') then
      -- Sur la ligne essayée (facture décidée pour « après la décision »), la modification doit être prise ; un refus de format ne compte pas.
      -- Un lien vers une autre ligne prise au hasard peut être refusé par une garde de lien (même entreprise…) : ne prouve rien.
      if v_bloque and v_res like 'refuse:%' and m.champ ~ '(_id$|^fusionne_dans$)' then
        null;
      elsif v_bloque then
        v_fautes := v_fautes || format(E'\n  %s.%s dit « %s » mais : %s', m.objet, m.champ, m.modifiable, v_res);
      end if;
    elsif not v_bloque then
      -- non, avant_decision (sur une facture décidée), tant_que_vide (sur une ligne remplie) : il faut un vrai refus.
      v_fautes := v_fautes || format(E'\n  %s.%s dit « %s » mais la modification n''est pas bloquée : %s', m.objet, m.champ, m.modifiable, v_res);
    end if;
    -- Sur une facture encore à valider : « avant » se modifie vraiment ; « non » et « après » restent bloqués.
    if m.objet in ('factures', 'factures_identite') then
      v_res := pg_temp.essayer(m.objet, m.champ, v_a_valider);
      v_bloque := v_res like 'refuse:%' or v_res = 'remplace';
      if m.modifiable = 'avant_decision' and not (m.champ = any (v_avec_decision)) and v_bloque then
        v_fautes := v_fautes || format(E'\n  %s.%s dit « avant la décision » mais sur une facture à valider : %s', m.objet, m.champ, v_res);
      elsif m.modifiable in ('non', 'apres_decision') and not v_bloque then
        v_fautes := v_fautes || format(E'\n  %s.%s dit « %s » mais se modifie sur une facture à valider : %s', m.objet, m.champ, m.modifiable, v_res);
      end if;
    end if;
  end loop;
  if v_fautes <> '' then raise exception 'Le mode d''emploi ne dit pas la même chose que les vrais verrous :%', v_fautes; end if;
  if v_ecarts <> '' then raise notice 'Écarts connus (à cadenasser) :%', v_ecarts; end if;
end $$;
select set_config('app.par_ou', '', false);
reset role;
