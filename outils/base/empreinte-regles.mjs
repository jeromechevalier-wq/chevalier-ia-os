#!/usr/bin/env node
// B6b (migration 140) : affiche la VERSION DES RÈGLES de lecture des factures que le serveur rangera dans chaque fiche d'enquête « relue par le code »
// (12 premiers caractères du SHA-256 des fichiers du dossier functions/src/base/lecture-factures, triés par chemin ; « inconnue » si illisible).
// Sert à savoir, avant un lot, si une seconde relecture laissera une fiche de plus (autre version) ou non (même version : « identique », aucune fiche).
import { versionRegles } from '../../functions/src/base/version-regles-lecture.js';

console.log(await versionRegles());
