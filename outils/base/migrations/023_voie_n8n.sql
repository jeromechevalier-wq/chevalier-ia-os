-- 023 : de quoi fermer à n8n l'ancienne voie des décisions (Achats, PR A1 du 29/11/2026, règle de Jérôme du 28/11/2026 :
-- « n8n = seulement le pont avec le client ; n8n n'écrit jamais directement une décision : il passe par une porte, comme tout le monde »).
--
-- L'INSTALLER NE FERME RIEN. Ce fichier pose seulement des fonctions ENDORMIES ; la base reste exactement comme avant (n8n peut encore
-- décider par l'ancienne voie) tant que personne ne lance l'ordre de fermeture. Pourquoi : entre l'installation et le changement des
-- workflows n8n, rien ne doit casser (onglet resté ouvert, retour arrière du site), et les tests des migrations 001 à 021 restent vrais.
--
-- LA BASCULE (après le changement des workflows n8n) : UN ordre SQL, lancé par le compte propriétaire de la base :
--     select public.fermer_voie_n8n();
-- RETOUR ARRIÈRE : UN ordre SQL, même compte :
--     select public.rouvrir_voie_n8n();
--
-- Ce que fait fermer_voie_n8n() :
--   1. « qui » = l'identité vérifiée (règle 4) : les déclencheurs ac_journal_qui_verifie (journal_modifications) et ac_qui_verifie
--      (factures_decisions, rapprochements_articles_tous, suggestions_refusees_tous, ibans_confirmes) remplacent le nom envoyé par
--      l'appelant par app.utilisateur, posé par la porte (e-mail du jeton, e-mail de la connexion de l'assistant, « n8n »).
--      Mêmes fonctions que a-activer/003 (posées ici, sans les déclencheurs, jusqu'à la bascule).
--   2. Les gestes d'une personne ne se lancent plus avec le rôle de n8n (robot_reflets) : rouvrir, relier un chantier, rapprocher, refuser
--      ou reprendre une suggestion, dissocier, et les gestes IBAN. Ils passent par la porte (/action), voie de l'écran ou de l'assistant.
--   3. robot_reflets n'écrit plus de décision : ni dans factures_decisions, ni dans ibans_confirmes, ni dans suggestions_refusees_tous
--      (une décision écrite par la vue factures est donc refusée : 42501). Il garde tout ce qu'il fait encore : ajouter une facture et
--      la relire (vue factures), écrire ses lignes (remplacer_lignes_facture), les suggestions de l'IA (rapprochements_articles_tous),
--      ses reflets, et les actions /action permises à n8n (signées « n8n »).
--   4. La marque public.porte_n8n_fermee() : la porte la voit dans le catalogue du rôle (5 minutes au plus) et applique alors à n8n ses
--      listes fermées (fonctions et colonnes permises, functions/src/base/porte-base.js).
-- rouvrir_voie_n8n() fait exactement l'inverse (marque retirée, droits rendus, déclencheurs retirés).
--
-- Les deux fonctions d'installation ne sont lancées que par le propriétaire de la base (aucun droit aux rôles porte, robot_reflets,
-- indicateurs). Fin du fichier : si la base est DÉJÀ fermée (la marque existe), elle est refermée, car le rejeu de 007 redonne tous les
-- droits à robot_reflets ; une base pas encore fermée reste ouverte. Tout rejeu des migrations va jusqu'à la DERNIÈRE.
-- Rejouable. Aucune ligne d'un espace n'est réécrite. Application : avec 022, avec le compte propriétaire des tables.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.decider_facture(uuid, text, uuid, uuid, text, jsonb, text, uuid)') is null then
    raise exception '023 demande la migration 022';
  end if;
  if to_regprocedure('public.revoquer_iban_type(uuid, text, text, text, uuid)') is null or to_regprocedure('public.utilisateur_obligatoire()') is null then
    raise exception '023 demande les migrations 001 et 019';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les deux fonctions de déclencheur (sans les déclencheurs)
-- Le journal : même une ligne ajoutée en direct prend la personne de la requête, jamais le nom envoyé.
create or replace function public.journal_qui_verifie() returns trigger
language plpgsql as $$
begin
  new.qui := public.utilisateur_obligatoire();
  return new;
end $$;
revoke all on function public.journal_qui_verifie() from public;
grant execute on function public.journal_qui_verifie() to porte, robot_reflets, indicateurs;

create or replace function public.qui_verifie() returns trigger
language plpgsql as $$
declare v_qui text := public.utilisateur_obligatoire();
begin
  if tg_table_name = 'factures_decisions' then
    new.decide_par := v_qui;
  elsif tg_table_name = 'suggestions_refusees_tous' then
    if tg_op = 'INSERT' then new.refuse_par := v_qui; else new.refuse_par := old.refuse_par; end if;
  elsif tg_table_name = 'rapprochements_articles_tous' then
    if new.valide_le is not null then
      if tg_op = 'INSERT' then new.valide_par := v_qui;
      elsif old.valide_le is null then new.valide_par := v_qui;
      else new.valide_par := old.valide_par;   -- une validation déjà faite garde sa personne
      end if;
    end if;
  elsif tg_table_name = 'ibans_confirmes' then
    if tg_op = 'INSERT' then new.confirme_par := v_qui; end if;
    if tg_op = 'UPDATE' then
      if new.revoque_le is not null and old.revoque_le is null then new.revoque_par := v_qui; end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.qui_verifie() from public;
grant execute on function public.qui_verifie() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 2. Fermer l'ancienne voie de n8n (endormie jusqu'à la bascule)
create or replace function public.fermer_voie_n8n() returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_t text; v_f text;
begin
  -- « qui » = l'identité vérifiée.
  execute 'drop trigger if exists ac_journal_qui_verifie on public.journal_modifications';
  execute 'create trigger ac_journal_qui_verifie before insert on public.journal_modifications for each row execute function public.journal_qui_verifie()';
  foreach v_t in array array['factures_decisions', 'rapprochements_articles_tous', 'suggestions_refusees_tous', 'ibans_confirmes'] loop
    execute format('drop trigger if exists ac_qui_verifie on public.%I', v_t);
    execute format('create trigger ac_qui_verifie before insert or update on public.%I for each row execute function public.qui_verifie()', v_t);
  end loop;
  -- Les gestes d'une personne : plus avec le rôle de n8n.
  foreach v_f in array array['rouvrir_facture(uuid, text, text, uuid)', 'relier_facture_chantier(uuid, uuid, text, uuid)',
                             'valider_rapprochement(uuid, uuid, numeric, text, uuid)', 'refuser_suggestion(uuid, text, uuid)',
                             'reprendre_suggestion(uuid, text, uuid)', 'dissocier_rapprochement(uuid, text, uuid)',
                             'confirmer_iban(uuid, text, uuid, text, text, uuid)', 'revoquer_iban(uuid, text, text, uuid)',
                             'revoquer_iban_type(uuid, text, text, text, uuid)', 'declarer_iban_faux(uuid, text, uuid, text, text, uuid)'] loop
    execute format('revoke execute on function public.%s from robot_reflets', v_f);
  end loop;
  -- Plus aucune décision écrite par le rôle de n8n.
  foreach v_t in array array['factures_decisions', 'ibans_confirmes', 'suggestions_refusees_tous'] loop
    execute format('revoke insert, update on public.%I from robot_reflets', v_t);
  end loop;
  -- La marque lue par la porte.
  execute 'create or replace function public.porte_n8n_fermee() returns boolean language sql immutable as ''select true''';
  execute 'revoke all on function public.porte_n8n_fermee() from public';
  execute 'grant execute on function public.porte_n8n_fermee() to robot_reflets, porte';
end $$;

create or replace function public.rouvrir_voie_n8n() returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_t text; v_f text;
begin
  execute 'drop function if exists public.porte_n8n_fermee()';
  foreach v_f in array array['rouvrir_facture(uuid, text, text, uuid)', 'relier_facture_chantier(uuid, uuid, text, uuid)',
                             'valider_rapprochement(uuid, uuid, numeric, text, uuid)', 'refuser_suggestion(uuid, text, uuid)',
                             'reprendre_suggestion(uuid, text, uuid)', 'dissocier_rapprochement(uuid, text, uuid)',
                             'confirmer_iban(uuid, text, uuid, text, text, uuid)', 'revoquer_iban(uuid, text, text, uuid)',
                             'revoquer_iban_type(uuid, text, text, text, uuid)', 'declarer_iban_faux(uuid, text, uuid, text, text, uuid)'] loop
    execute format('grant execute on function public.%s to robot_reflets', v_f);
  end loop;
  foreach v_t in array array['factures_decisions', 'ibans_confirmes', 'suggestions_refusees_tous'] loop
    execute format('grant insert, update on public.%I to robot_reflets', v_t);
  end loop;
  execute 'drop trigger if exists ac_journal_qui_verifie on public.journal_modifications';
  foreach v_t in array array['factures_decisions', 'rapprochements_articles_tous', 'suggestions_refusees_tous', 'ibans_confirmes'] loop
    execute format('drop trigger if exists ac_qui_verifie on public.%I', v_t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 3. Droits : le propriétaire de la base seulement
do $$
declare f text;
begin
  foreach f in array array['fermer_voie_n8n()', 'rouvrir_voie_n8n()'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 4. Une base déjà fermée le reste au rejeu (007 redonne tout à robot_reflets)
do $$ begin
  if to_regprocedure('public.porte_n8n_fermee()') is not null then
    perform public.fermer_voie_n8n();
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
