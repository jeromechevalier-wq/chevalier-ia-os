-- 01 : la structure respecte les règles de Jérôme, pour TOUTES les tables (pas seulement celles qu'on pense à tester).
\ir aides.inc
do $$
declare r record; v_liste text;
begin
  -- Règle 2 : chaque table est au registre, et le registre ne cite que des tables qui existent.
  select string_agg(c.relname, ', ') into v_liste from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and not exists (select 1 from pg_temp.registre() t where t.nom_table = c.relname);
  if v_liste is not null then raise exception 'Règle 2 : tables absentes du registre : %', v_liste; end if;
  select string_agg(t.nom_table, ', ') into v_liste from pg_temp.registre() t
   where to_regclass('public.' || t.nom_table) is null;
  if v_liste is not null then raise exception 'Règle 2 : le registre cite des tables qui n''existent pas : %', v_liste; end if;

  -- Règle 8 : chaque reflet a source_nom, source_ref, copie_le et une unicité (espace_id, source_nom, source_ref).
  for r in select t.nom_table from pg_temp.registre() t where t.nature = 'reflet' loop
    if (select count(*) from pg_attribute a where a.attrelid = ('public.' || r.nom_table)::regclass
          and a.attname in ('source_nom', 'source_ref', 'copie_le') and not a.attisdropped) <> 3 then
      raise exception 'Règle 8 : % n''a pas source_nom / source_ref / copie_le', r.nom_table;
    end if;
    if not exists (select 1 from pg_index i where i.indrelid = ('public.' || r.nom_table)::regclass and i.indisunique
                     and (select array_agg(a.attname::text order by k.n) from unnest(i.indkey) with ordinality k(attnum, n)
                          join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum) = array['espace_id', 'source_nom', 'source_ref']) then
      raise exception 'Règle 8 : % n''a pas l''unicité (espace_id, source_nom, source_ref)', r.nom_table;
    end if;
  end loop;

  -- Règle 2 (185) : une table « calcul » dit d'où elle vient (des tables du registre, jamais un autre calcul : on remonte toujours à la vraie source), porte un cadenas
  -- qui refuse toute écriture hors de sa fonction (déclencheur avant ajout ET modification, qui lit une marque app.*), et a sa vue de contrôle, nommée ici.
  for r in select t.nom_table, t.calcule_depuis from pg_temp.registre() t where t.nature = 'calcul' loop
    select string_agg(x, ', ') into v_liste from unnest(r.calcule_depuis) x
     where not exists (select 1 from pg_temp.registre() s where s.nom_table = x and s.nature in ('source', 'reflet') and s.archive_le is null);
    if v_liste is not null then raise exception 'Règle 2 : % est calculée depuis des tables inconnues ou elles-mêmes calculées : %', r.nom_table, v_liste; end if;
    if not exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
                    where g.tgrelid = ('public.' || r.nom_table)::regclass and not g.tgisinternal and g.tgenabled = 'O' and (g.tgtype & 23) = 23   -- par ligne, avant, ajout, modification
                      and p.proname ~ '_garde$' and p.prosrc ~ 'current_setting\(''app\.') then
      raise exception 'Règle 2 : le calcul % n''a pas de cadenas « seulement par sa fonction »', r.nom_table;
    end if;
    if not exists (select 1 from (values ('affectations_reparties', 'v_affectations_reparties_ecarts'), ('carnets_hausses', 'v_carnets_hausses_ecarts'),
                                         ('carnets_hausses_lignes', 'v_carnets_hausses_ecarts'), ('factures_controles', 'factures_controles_etat')) v(nom_table, vue)
                    where v.nom_table = r.nom_table and to_regclass('public.' || v.vue) is not null) then
      raise exception 'Règle 2 : le calcul % n''a pas de vue de contrôle (l''ajouter à la liste du test 01)', r.nom_table;
    end if;
  end loop;
  -- ... et n'oublie aucune de ses tables : toute table dont un déclencheur fait refaire le calcul est citée dans calcule_depuis.
  select string_agg(distinct x.calcul || ' <- ' || c.relname, ', ') into v_liste
    from (values ('affectations_reparties', '^repartition_apres_'), ('carnets_hausses', '^carnets_apres_'), ('carnets_hausses_lignes', '^carnets_apres_'),
                 ('factures_controles', '^factures_controles_apres_')) x(calcul, fonction)
    join pg_proc p on p.pronamespace = 'public'::regnamespace and p.proname ~ x.fonction
    join pg_trigger g on g.tgfoid = p.oid and not g.tgisinternal
    join pg_class c on c.oid = g.tgrelid
    join pg_temp.registre() t on t.nom_table = x.calcul
   where t.nature = 'calcul' and c.relname::text <> all (t.calcule_depuis);
  if v_liste is not null then raise exception 'Règle 2 : tables qui font refaire un calcul, oubliées dans calcule_depuis : %', v_liste; end if;
  select string_agg(t.nom_table, ', ') into v_liste from pg_temp.registre() t where t.nature <> 'calcul' and t.calcule_depuis is not null;
  if v_liste is not null then raise exception 'Règle 2 : calcule_depuis rempli sans l''étiquette « calcul » (rejouer 185) : %', v_liste; end if;

  -- Règle 2 (185) : une « source » n'a pas les colonnes d'une copie (source_nom, ou source_ref avec copie_le). Exception NOMMÉE, à trancher : achats_bl_recus, la copie d'une pièce du Courrier.
  select string_agg(t.nom_table, ', ') into v_liste from pg_temp.registre() t
   where t.nature = 'source' and t.archive_le is null and t.nom_table <> 'achats_bl_recus'
     and (exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || t.nom_table) and a.attname = 'source_nom' and not a.attisdropped)
          or (select count(*) from pg_attribute a where a.attrelid = to_regclass('public.' || t.nom_table) and a.attname in ('source_ref', 'copie_le') and not a.attisdropped) = 2);
  if v_liste is not null then raise exception 'Règle 2 : tables étiquetées « source » qui ont les colonnes d''une copie : %', v_liste; end if;

  -- Règle 2 (185) : une colonne origine, source ou provenance peut cacher une table « les deux » (une machine ET une personne). Chaque table qui en a une est nommée ici, avec sa raison.
  select string_agg(c.relname || '.' || a.attname, ', ') into v_liste
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not a.attisdropped and a.attname in ('origine', 'source', 'provenance')
     and c.relname not in ('achats_bl_lectures',          -- 139 : « les deux » (ia, personne), à trancher
                           'achats_bons_cites',           -- 243 : un bon lu sur une facture (analyse) ou une référence écartée par le propriétaire : « origine » le dit, ligne par ligne
                           'affectations_achats',         -- 100 : une réponse posée par une personne, ou reprise du chantier qu'elle a choisi
                           'chantiers_vendus',            -- 187 : le vendu tapé par une personne, ou repris une fois de notre ancien champ ; jamais une copie du logiciel de chantier
                           'comptes_factures',            -- 181 : le compte choisi par une personne, ou par le mode automatique qu'elle a réglé (comme validations_ia)
                           'erreurs_connues_ecarts',      -- 092 : un lien posé à la main ou proposé, chez nous seulement
                           'ibans_saisis',                -- 028 : deux écrans, toujours une personne
                           'previsionnel_changements',    -- 081 : l'histoire des changements, quelle qu'en soit l'origine
                           'tresorerie_lignes',           -- 082 : nos lignes : saisies, tirées des achats, répétées ou reprises une fois
                           'validations_ia');             -- 104 : la décision, prise par une personne ou par le mode automatique qu'elle a réglé
  if v_liste is not null then raise exception 'Règle 2 : colonnes d''origine à justifier (la table est-elle « les deux » ? sinon l''ajouter à la liste, avec sa raison) : %', v_liste; end if;

  -- Règle 2 (185) : aucune table rangée dans un autre schéma pour échapper au registre. Seule exception : outillage.suivi_migrations (119 : la structure de la base, pas un espace).
  select string_agg(n.nspname || '.' || c.relname, ', ') into v_liste from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where c.relkind in ('r', 'p') and n.nspname <> 'public' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
     and (n.nspname, c.relname::text) <> ('outillage', 'suivi_migrations');
  if v_liste is not null then raise exception 'Règle 2 : tables hors du schéma public : %', v_liste; end if;

  -- Règles 1, 4, 6 : espace_id (TOUTES les tables, registre et mode d'emploi compris : 050), cree_le, cree_par, modifie_le, modifie_par, archive_le, archive_par partout.
  for r in select c.oid, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    select string_agg(x, ', ') into v_liste from unnest(array['espace_id', 'cree_le', 'cree_par', 'modifie_le', 'modifie_par', 'archive_le', 'archive_par']) x
     where not exists (select 1 from pg_attribute a where a.attrelid = r.oid and a.attname = x and not a.attisdropped);
    if v_liste is not null then raise exception 'Règles 1/4/6 : il manque à % : %', r.relname, v_liste; end if;
    if not exists (select 1 from pg_attribute a where a.attrelid = r.oid and a.attname = 'espace_id' and a.attnotnull and not a.attisdropped) then
      raise exception 'Règle 1 : %.espace_id peut être vide', r.relname;
    end if;
    -- Déclencheurs communs présents.
    if not exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'aa_socle_qui_et_quand') then
      raise exception 'Règle 4 : % n''a pas le déclencheur qui-et-quand', r.relname;
    end if;
    if not exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'aa_socle_pas_de_suppression') then
      raise exception 'Règle 6 : % n''a pas le déclencheur qui refuse DELETE', r.relname;
    end if;
    -- Règle 7 : chaque table a son journal automatique (sauf le journal lui-même et le registre, qui change par migration).
    -- Exception NOMMÉE (081, Prévisionnel) : les tables `previsionnel_%` n'ont PAS de journal automatique, parce que journal_modifications est lu par d'autres rôles et
    -- y copierait des salaires. Leur histoire est tenue par des tables en ajout seul et des colonnes qui / quand (test 81 : aucune ligne du module dans le journal).
    if r.relname not in ('journal_modifications', 'registre_tables', 'mode_emploi_objets', 'mode_emploi_champs')
       -- 082 (exception nommée) : les tables de la trésorerie n'ont PAS de journal automatique (journal_modifications est lisible par n8n : des salaires s'y verraient) ;
       -- leur historique propre est en ajout seul. Seule tresorerie_acces (aucun montant) garde le journal automatique. 083 : la septième table de données, tresorerie_reglages (le jour J), suit la même règle. 085 : tresorerie_copies (le journal des copies de nuit, ajout seul, aucun montant) est son propre journal : même exception. 101 : tresorerie_pas_doublons (les paires « deux factures », ajout seul ; l'historique du module note chaque paire) : même exception.
       and r.relname <> all (array['tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes', 'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique', 'tresorerie_reglages', 'tresorerie_copies', 'tresorerie_pas_doublons'])
       -- 108 (exception nommée) : affectations_reparties n'a PAS de journal automatique : c'est un résultat calculé, refait par la base à chaque changement ; la source
       -- journalisée est affectations_achats (le journal recopierait chaque rangée pour rien).
       and r.relname <> 'affectations_reparties'
       -- 137 (exception nommée) : carnets_hausses et carnets_hausses_lignes n'ont PAS de journal automatique : ce sont des résultats calculés, refaits par la base à
       -- chaque changement d'une facture ; les sources journalisées sont les factures, leurs lignes et negociations_references (qui, elle, garde son journal).
       and r.relname <> all (array['carnets_hausses', 'carnets_hausses_lignes'])
       -- 138 (exceptions nommées) : factures_controles n'a PAS de journal automatique (la fonction d'écriture journalise elle-même chaque changement de pastille ; un recalcul sans
       -- changement ne doit pas écrire au journal) ; factures_controles_a_refaire non plus (registre technique : chaque écriture de facture est déjà au journal).
       and r.relname not in ('factures_controles', 'factures_controles_a_refaire')
       and r.relname not like 'previsionnel\_%'
       and r.relname not like 'echeances\_%'   -- 211 : Échéances (données du personnel), aucun journal automatique
       -- 207 (exception nommée) : les miroirs et l'historique du logiciel de chantier (ajout seul) n'ont PAS de journal automatique : des heures, des coûts et des noms s'y verraient.
       -- 224 (même exception) : achats_tiers, le miroir des achats du logiciel de chantier.
       and r.relname not in ('chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'achats_tiers')
       -- 209 (exception nommée) : les envois (ajout seul) n'ont PAS de journal automatique : des montants et les messages reçus s'y verraient.
       and r.relname not in ('envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements')
       -- 208 (exception nommée) : les taux horaires et les heures saisies (ajout seul) n'ont PAS de journal automatique : le journal est lu par n8n, des salaires s'y verraient.
       and r.relname not in ('ouvriers_taux', 'heures_saisies')
       -- 214 (exception nommée) : les visites (textes dictés, adresses, positions) n'ont PAS de journal automatique : le journal est lu par n8n.
       and r.relname not in ('crmsql_affaires', 'visites', 'visites_elements')
       -- 219 (exception nommée) : les demandes de création de chantier (ajout seul, noms et montants) n'ont PAS de journal automatique.
       and r.relname not in ('creations_tiers', 'creations_tiers_evenements')
       -- 231 (exception nommée) : les e-mails envoyés depuis l'appli (ajout seul, adresses des destinataires) n'ont PAS de journal automatique : le journal est lu par n8n.
       and r.relname not in ('courriels_envois', 'courriels_envois_issues')
       and not exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 : % n''a pas le déclencheur du journal', r.relname;
    end if;
    if r.relname like 'echeances\_%'
       and exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid where g.tgrelid = r.oid and p.proname = 'socle_journal') then
      raise exception 'Règle 7 : la table % (Échéances) ne doit PAS avoir de journal automatique', r.relname;
    end if;
    -- ... et l'exception tient dans les DEUX sens : une table `previsionnel_%` qui reçoit un journal automatique fait échouer le test (fuite de salaires).
    if r.relname like 'previsionnel\_%'
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 081) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    -- Même chose, dans les DEUX sens, pour la copie du logiciel de chantier.
    if r.relname in ('chantiers_tiers', 'taches_tiers', 'heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers', 'tiers_echanges', 'achats_tiers')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 207) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    if r.relname in ('envois_lots', 'envois_tiers', 'envois_tiers_parts', 'envois_evenements')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 209) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    if r.relname in ('ouvriers_taux', 'heures_saisies')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 208) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    if r.relname in ('crmsql_affaires', 'visites', 'visites_elements')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 214) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    if r.relname in ('creations_tiers', 'creations_tiers_evenements')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 219) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
    if r.relname in ('courriels_envois', 'courriels_envois_issues')
       and exists (select 1 from pg_trigger g where g.tgrelid = r.oid and g.tgname = 'zz_socle_journal') then
      raise exception 'Règle 7 (exception 231) : % ne doit PAS avoir de journal automatique', r.relname;
    end if;
  end loop;

  -- 223 : tant que ses valeurs reçues existent, la vue « en vigueur » les montre (221 rejouée SEULE la referait sans elles, sans aucune erreur : l'écran perdrait en silence client, dates et adresse).
  if to_regclass('public.v_chantiers_infos_recues') is not null
     and position('v_chantiers_infos_recues' in pg_get_viewdef('public.v_chantiers_en_vigueur'::regclass)) = 0 then
    raise exception '223 : v_chantiers_en_vigueur ne lit pas les informations reçues (rejouer 223)';
  end if;

  -- 224 : tant que les achats du logiciel de chantier existent, la marge lit la source en vigueur (la vue de 212 ou d'avant, rejouée sans 224, remettrait nos factures à la place des leurs).
  if to_regclass('public.achats_tiers') is not null
     and position('v_achats_chantier_en_vigueur' in pg_get_viewdef('public.v_rentabilite_chantiers'::regclass)) = 0 then
    raise exception '224 : v_rentabilite_chantiers ne lit pas les achats en vigueur (rejouer 224)';
  end if;

  -- Règle 1 : toute unicité d'une table à espace commence par espace_id (sauf la clé primaire uuid, unique partout).
  select string_agg(i.indexrelid::regclass::text, ', ') into v_liste
    from pg_index i join pg_class c on c.oid = i.indrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and i.indisunique and not i.indisprimary
     and (select a.attname from pg_attribute a where a.attrelid = c.oid and a.attnum = i.indkey[0]) is distinct from 'espace_id';
  if v_liste is not null then raise exception 'Règle 1 : unicités sans espace_id en tête : %', v_liste; end if;

  -- Règle 1 : chaque clé étrangère contient espace_id (un lien ne peut pas viser une ligne d'un autre espace).
  select string_agg(k.conrelid::regclass::text || '.' || k.conname, ', ') into v_liste
    from pg_constraint k
   where k.contype = 'f' and k.connamespace = 'public'::regnamespace
     and not exists (select 1 from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'espace_id' and a.attnum = any (k.conkey));
  if v_liste is not null then raise exception 'Règle 1 : clés étrangères sans espace_id : %', v_liste; end if;

  -- C2 : sécurité par ligne activée ET forcée sur toutes les tables à espace ; une règle « espace_courant » sur chacune.
  select string_agg(c.relname, ', ') into v_liste from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and not (c.relrowsecurity and c.relforcerowsecurity
              and exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polname = 'espace_courant'));
  if v_liste is not null then raise exception 'C2 : sécurité par ligne absente ou non forcée : %', v_liste; end if;

  -- C2 : aucune autre règle de sécurité par ligne (ex. « lecture indicateurs USING (true) » d'avant) : la seule est celle de l'espace.
  select string_agg(p.polrelid::regclass::text || '.' || p.polname, ', ') into v_liste from pg_policy p
    join pg_class c on c.oid = p.polrelid where c.relnamespace = 'public'::regnamespace and p.polname <> 'espace_courant'
     -- 082 (exception nommée) : la règle « restrictive » de la trésorerie (accès réservé à une liste de personnes), seulement sous ce nom, sur ces sept tables (083 ajoute tresorerie_reglages, 085 tresorerie_copies, 101 tresorerie_pas_doublons),
     -- et seulement restrictive. Elle s'ajoute à la règle de l'espace, qui reste.
     and not (p.polname = 'tresorerie_acces_ouvert' and not p.polpermissive and c.relname in ('tresorerie_societes', 'tresorerie_repetitions', 'tresorerie_lignes',
                                                                                              'tresorerie_echeances', 'tresorerie_soldes', 'tresorerie_historique', 'tresorerie_reglages', 'tresorerie_copies', 'tresorerie_pas_doublons'))
     -- Exception NOMMÉE (081) : une seule autre règle, sur les tables `previsionnel_%` : restrictive, voie écran et rôle porte (le test 51 la lit mot pour mot).
     and not (c.relname like 'previsionnel\_%' and p.polname = 'previsionnel_ecran_seulement' and not p.polpermissive)
     -- Exception NOMMÉE (211) : les tables `echeances_%` : restrictive, « echeances_voies » (le test 51 la vérifie aussi).
     and not (c.relname like 'echeances\_%' and p.polname = 'echeances_voies' and not p.polpermissive)
     -- Exception NOMMÉE (207) : les heures et les personnes du logiciel de chantier, réservées à porte et robot_tiers.
     and not (c.relname in ('heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers') and p.polname = 'tiers_lecture_reservee' and not p.polpermissive)
     -- Exception NOMMÉE (208) : les taux horaires et les heures saisies, réservés à porte.
     and not (c.relname in ('ouvriers_taux', 'heures_saisies') and p.polname = 'heures_lecture_reservee' and not p.polpermissive)
     -- Exception NOMMÉE (214) : les visites, restrictive « visites_voies » (le test 51 la vérifie aussi).
     and not (c.relname in ('crmsql_affaires', 'visites', 'visites_elements') and p.polname = 'visites_voies' and not p.polpermissive)
     -- Exception NOMMÉE (231) : les e-mails envoyés depuis l'appli, restrictive « courriels_ecran_seulement » (le test 51 la lit mot pour mot).
     and not (c.relname in ('courriels_envois', 'courriels_envois_issues') and p.polname = 'courriels_ecran_seulement' and not p.polpermissive)
     -- Exceptions NOMMÉES (198) : trois règles de LECTURE restrictives (elles retirent des lignes après « Ce sont deux factures différentes », n'en ouvrent aucune).
     and not (not p.polpermissive and p.polcmd = 'r' and (c.relname, p.polname) in (('factures_scans', 'factures_scans_defaits'), ('factures_meme_confirmes', 'factures_meme_confirmes_defaits'), ('lignes_facture_lues', 'lignes_facture_lues_defaites')));
  if v_liste is not null then raise exception 'C2 : règles en trop : %', v_liste; end if;

  -- 207 : la réserve est bien là, restrictive, sur les trois tables.
  select string_agg(t, ', ') into v_liste from unnest(array['heures_tiers_jours', 'heures_tiers', 'ouvriers_tiers']) t
   where to_regclass('public.' || t) is not null
     and not exists (select 1 from pg_policy p where p.polrelid = to_regclass('public.' || t) and p.polname = 'tiers_lecture_reservee' and not p.polpermissive
                        and pg_get_expr(p.polqual, p.polrelid) like '%porte%' and pg_get_expr(p.polqual, p.polrelid) like '%robot_tiers%');
  if v_liste is not null then raise exception 'C2 : règle tiers_lecture_reservee absente : %', v_liste; end if;
  -- 208 : la règle « porte seulement » est bien là, restrictive, sur les deux tables.
  select string_agg(t, ', ') into v_liste from unnest(array['ouvriers_taux', 'heures_saisies']) t
   where to_regclass('public.' || t) is not null
     and not exists (select 1 from pg_policy p where p.polrelid = to_regclass('public.' || t) and p.polname = 'heures_lecture_reservee' and not p.polpermissive
                        and pg_get_expr(p.polqual, p.polrelid) ~ 'porte' and pg_get_expr(p.polwithcheck, p.polrelid) ~ 'porte');
  if v_liste is not null then raise exception 'C2 : règle heures_lecture_reservee absente : %', v_liste; end if;

  -- 214 : les trois tables des visites ont leur règle restrictive.
  select string_agg(x, ', ') into v_liste from unnest(array['crmsql_affaires', 'visites', 'visites_elements']) x
   where to_regclass('public.' || x) is not null
     and not exists (select 1 from pg_policy p where p.polrelid = to_regclass('public.' || x) and p.polname = 'visites_voies' and not p.polpermissive);
  if v_liste is not null then raise exception 'C2 : règle visites_voies absente : %', v_liste; end if;

  -- 231 : les deux tables des e-mails envoyés ont leur règle restrictive.
  select string_agg(x, ', ') into v_liste from unnest(array['courriels_envois', 'courriels_envois_issues']) x
   where to_regclass('public.' || x) is not null
     and not exists (select 1 from pg_policy p where p.polrelid = to_regclass('public.' || x) and p.polname = 'courriels_ecran_seulement' and not p.polpermissive);
  if v_liste is not null then raise exception 'C2 : règle courriels_ecran_seulement absente : %', v_liste; end if;

  -- 211 : les onze tables du module Échéances ont leur règle restrictive.
  select string_agg(t, ', ') into v_liste from unnest(array['echeances_familles', 'echeances_documents', 'echeances_fiches', 'echeances_fichiers', 'echeances_objets',
    'echeances_non_concernes', 'echeances_dossiers', 'echeances_reglages', 'echeances_envois', 'echeances_ouvertures', 'echeances_changements']) t
   where to_regclass('public.' || t) is not null
     and not exists (select 1 from pg_policy p where p.polrelid = to_regclass('public.' || t) and p.polname = 'echeances_voies' and not p.polpermissive);
  if v_liste is not null then raise exception 'C2 : règle echeances_voies absente : %', v_liste; end if;

  -- C2 : toutes les vues en security_invoker.
  select string_agg(c.relname, ', ') into v_liste from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
     and not coalesce('security_invoker=true' = any (c.reloptions) or 'security_invoker=on' = any (c.reloptions), false);
  if v_liste is not null then raise exception 'C2 : vues sans security_invoker : %', v_liste; end if;
  if exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'm') then
    raise exception 'C2 : une vue matérialisée ne respecte pas la sécurité par ligne';
  end if;

  -- C2 : aucune fonction SECURITY DEFINER.
  select string_agg(p.oid::regprocedure::text, ', ') into v_liste from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef;
  if v_liste is not null then raise exception 'C2 : fonctions SECURITY DEFINER : %', v_liste; end if;

  -- Rôles : aucun ne contourne la sécurité par ligne, aucun n'est superutilisateur.
  select string_agg(rolname, ', ') into v_liste from pg_roles
   where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers') and (rolbypassrls or rolsuper or rolcreaterole or rolcreatedb);
  if v_liste is not null then raise exception 'Rôles trop puissants : %', v_liste; end if;
  -- 054 (Courrier PR 1) : robot_courrier, le quatrième rôle (le robot qui dépose les e-mails reçus) ; 058 (PR 7b) : robot_lecture, le cinquième (la lecture des factures).
  if (select count(*) from pg_roles where rolname in ('porte', 'robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture', 'robot_tiers')) <> 6 then
    raise exception 'Les six rôles porte, robot_reflets, indicateurs, robot_courrier, robot_lecture, robot_tiers doivent exister';
  end if;
  if exists (select 1 from pg_roles where rolname in ('metabase_ro', 'indicateurs_ro', 'anon', 'authenticated', 'service_role')) then
    raise exception 'C6 : un ancien rôle (Supabase ou metabase_ro / indicateurs_ro) existe encore';
  end if;

  -- Règle 6 : personne n'a le droit DELETE ni TRUNCATE ; indicateurs ne peut ni ajouter ni modifier.
  select string_agg(c.relname || ':' || r2.rolname, ', ') into v_liste
    from pg_class c cross join (values ('porte'), ('robot_reflets'), ('indicateurs'), ('robot_courrier'), ('robot_lecture'), ('robot_tiers')) r2(rolname)
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
     and (has_table_privilege(r2.rolname, c.oid, 'DELETE') or has_table_privilege(r2.rolname, c.oid, 'TRUNCATE'));
  if v_liste is not null then raise exception 'Règle 6 : DELETE ou TRUNCATE accordé : %', v_liste; end if;
  select string_agg(c.relname, ', ') into v_liste from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
     and (has_table_privilege('indicateurs', c.oid, 'INSERT') or has_table_privilege('indicateurs', c.oid, 'UPDATE'));
  if v_liste is not null then raise exception 'indicateurs peut écrire dans : %', v_liste; end if;
  if has_table_privilege('porte', 'public.registre_tables', 'INSERT') or has_table_privilege('porte', 'public.registre_tables', 'UPDATE') then
    raise exception 'La porte ne doit pas modifier le registre';
  end if;
  if has_table_privilege('robot_courrier', 'public.registre_tables', 'INSERT') or has_table_privilege('robot_courrier', 'public.registre_tables', 'UPDATE') then
    raise exception 'Le robot courrier ne doit pas modifier le registre';
  end if;
  if has_table_privilege('robot_lecture', 'public.registre_tables', 'INSERT') or has_table_privilege('robot_lecture', 'public.registre_tables', 'UPDATE') then
    raise exception 'Le robot de lecture ne doit pas modifier le registre';
  end if;

  -- Règle 5 : aucune date-heure sans fuseau.
  select string_agg(c.relname || '.' || a.attname, ', ') into v_liste
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped
     and a.atttypid = 'timestamp'::regtype;
  if v_liste is not null then raise exception 'Règle 5 : colonnes timestamp sans fuseau : %', v_liste; end if;

  -- Règle 10 : les montants (montant, prix, budget, coût) sont en numeric, jamais en nombre à virgule flottante.
  select string_agg(c.relname || '.' || a.attname, ', ') into v_liste
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
     and a.attname ~ '(montant|prix|budget|cout|somme)' and a.atttypid <> 'numeric'::regtype;
  if v_liste is not null then raise exception 'Règle 10 : montants qui ne sont pas en numeric : %', v_liste; end if;
  if exists (select 1 from pg_attribute a join pg_class c on c.oid = a.attrelid
              where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
                and a.atttypid in ('real'::regtype, 'double precision'::regtype, 'money'::regtype)) then
    raise exception 'Règle 10 : un nombre à virgule flottante ou money est utilisé';
  end if;

  -- Règle 11 : identifiants uuid (exception écrite : le compteur du journal, pour l'ordre exact des écritures).
  select string_agg(c.relname, ', ') into v_liste
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attname = 'id' and not a.attisdropped
     and a.atttypid <> 'uuid'::regtype and c.relname <> 'journal_modifications';
  if v_liste is not null then raise exception 'Règle 11 : identifiants qui ne sont pas des uuid : %', v_liste; end if;

  -- Règle 9 : chaque colonne *_id (sauf exceptions écrites) qui désigne une ligne d'une autre table a sa clé étrangère.
  select string_agg(c.relname || '.' || a.attname, ', ') into v_liste
    from pg_attribute a join pg_class c on c.oid = a.attrelid
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
     and a.attname ~ '_id$' and a.attname not in ('espace_id', 'decide_par_id', 'confirme_par_id', 'revoque_par_id', 'qui_id', 'saisi_par_id', 'conteste_par_id', 'contacte_par_id', 'note_suivi_par_id', 'auteur_id', 'copie_par_id',
                                                   'workflow_id', 'execution_id', 'enregistrement_id')
     and a.atttypid = 'uuid'::regtype
     -- 074 (exceptions écrites, cette table seulement) : lot_id ne désigne aucune table (il relie les écritures d'un même geste) ; ligne_id désigne une ligne lue
     -- OU une ligne ajoutée à la main : pas de clé étrangère possible, le déclencheur factures_corrections_avant vérifie que la ligne existe (test 74).
     and not (c.relname = 'factures_corrections' and a.attname in ('ligne_id', 'lot_id'))
     -- 075 : même exception : ligne_id désigne une ligne lue (et, à la migration suivante, une ligne ajoutée à la main) ; le cadenas de la table vérifie (test 75).
     and not (c.relname = 'lignes_facture_corrigees' and a.attname = 'ligne_id')
     -- 079 : même exception que lot_id : appel_id ne désigne aucune table (il relie les lignes du journal d'un même appel, fait par la base) ; annule_id a sa clé.
     and not (c.relname = 'journal_negociation' and a.attname = 'appel_id')
     -- 162 : même exception : negociations_copies.appel_id reprend l'identifiant d'appel du journal (il ne désigne aucune table).
     and not (c.relname = 'negociations_copies' and a.attname = 'appel_id')
     -- 088 : même exception que lot_id de 074 : reglages_ia.lot_id est l'identifiant d'un LOT de réglages (passage en bloc futur) ; il ne désigne aucune table.
     and not (c.relname = 'reglages_ia' and a.attname = 'lot_id')
     -- 091 : ecarts_causes.ecart_id désigne une ligne d'ecarts_lecture OU de factures_corrections (selon source_ecart) : pas de clé étrangère possible, le déclencheur ecarts_causes_garde vérifie (test 91).
     and not (c.relname = 'ecarts_causes' and a.attname = 'ecart_id')
     -- 092 : erreurs_connues_ecarts.ecart_id désigne une ligne d'ecarts_lecture OU de factures_corrections (selon source_ecart) : pas de clé étrangère possible ; le déclencheur ba_erreurs_connues_ecarts_garde vérifie qu'elle existe (test 92). erreur_id a sa clé : pas d'exception.
     and not (c.relname = 'erreurs_connues_ecarts' and a.attname = 'ecart_id')
    -- 104 : même exception que lot_id de 074 : marques_traitee_ia.lot_id relie les marques d'un même ordre en bloc (posé par la base) ; il ne désigne aucune table.
    and not (c.relname = 'marques_traitee_ia' and a.attname = 'lot_id')
     -- 107 : ecarts_acquittements.ecart_id désigne une ligne d'ecarts_lecture OU de factures_corrections (selon source_ecart) : pas de clé étrangère possible ; le déclencheur ba_ecarts_acquittements_garde vérifie qu'elle existe (test 107).
     and not (c.relname = 'ecarts_acquittements' and a.attname = 'ecart_id')
     -- 231 : même exception que lot_id de 074 : courriels_envois.demande_id est le numéro de demande tiré au hasard par la fenêtre d'envoi (anti double envoi) ; il ne désigne aucune table.
     and not (c.relname = 'courriels_envois' and a.attname = 'demande_id')
     and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'f' and a.attnum = any (k.conkey));
  if v_liste is not null then raise exception 'Règle 9 : colonnes sans clé étrangère : %', v_liste; end if;

  -- C1 / C5 : plus de reste de Supabase ni du badge Firebase.
  if exists (select 1 from pg_namespace where nspname in ('auth', 'storage', 'extensions')) then
    raise exception 'C5 : un schéma de Supabase (auth, storage, extensions) existe';
  end if;
  if to_regclass('public.acces_firebase_reglage') is not null or exists (select 1 from pg_proc where proname in ('acces_base_autorise', 'initialiser_acces_firebase')) then
    raise exception 'C1 : un reste du badge Firebase existe';
  end if;
  if exists (select 1 from pg_extension where extname = 'pgcrypto') then
    raise exception 'C10 : pgcrypto ne doit pas être utilisé';
  end if;
end $$;
