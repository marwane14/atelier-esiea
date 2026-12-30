import type { RseData } from './types';

export interface SprintTaskTemplate {
  dayIndex: number;
  dayLabel: string;
  startTime: string;
  endTime: string;
  title: string;
  description: string;
  plannedMinutes: number;
}

export const ESIEA_SPRINT_TASKS: readonly SprintTaskTemplate[] = [
  // Lundi – Comprendre
  {
    dayIndex: 1,
    dayLabel: 'Lundi – Comprendre',
    startTime: '09:00',
    endTime: '10:10',
    title: 'Présentation & pitch des porteurs',
    description: 'Découverte des sujets proposés, prise de notes sur les enjeux et contraintes initiales.',
    plannedMinutes: 70,
  },
  {
    dayIndex: 1,
    dayLabel: 'Lundi – Comprendre',
    startTime: '10:20',
    endTime: '12:00',
    title: 'Création des équipes & échange porteurs',
    description: 'Constitution de l’équipe, cadrage des attentes et premières questions aux porteurs.',
    plannedMinutes: 100,
  },
  {
    dayIndex: 1,
    dayLabel: 'Lundi – Comprendre',
    startTime: '13:30',
    endTime: '15:30',
    title: 'Interviews',
    description: 'Conduite des entretiens terrain / utilisateurs et collecte des verbatims clés.',
    plannedMinutes: 120,
  },
  {
    dayIndex: 1,
    dayLabel: 'Lundi – Comprendre',
    startTime: '15:30',
    endTime: '17:30',
    title: 'Synthèse & définition de la problématique',
    description: 'Regroupement des insights, identification des frictions et formulation de la problématique validée.',
    plannedMinutes: 120,
  },

  // Mardi – Diverger
  {
    dayIndex: 2,
    dayLabel: 'Mardi – Diverger',
    startTime: '09:00',
    endTime: '10:20',
    title: 'Bataille de la Tech',
    description: 'Veille rapide sur les solutions techniques pertinentes, leur sobriété et leurs limites.',
    plannedMinutes: 80,
  },
  {
    dayIndex: 2,
    dayLabel: 'Mardi – Diverger',
    startTime: '10:30',
    endTime: '12:00',
    title: "Génération d'idées",
    description: 'Atelier de divergence individuelle puis collective (post-its, croquis rapides).',
    plannedMinutes: 90,
  },
  {
    dayIndex: 2,
    dayLabel: 'Mardi – Diverger',
    startTime: '13:30',
    endTime: '15:00',
    title: 'Priorisation & proposition de valeur',
    description: 'Vote, matrice impact/effort/RSE et formalisation de la proposition de valeur.',
    plannedMinutes: 90,
  },
  {
    dayIndex: 2,
    dayLabel: 'Mardi – Diverger',
    startTime: '15:00',
    endTime: '17:30',
    title: 'Storyboard & parcours utilisateur',
    description: 'Découpage du scénario clé écran par écran pour préparer le prototypage.',
    plannedMinutes: 150,
  },

  // Mercredi – Prototyper
  {
    dayIndex: 3,
    dayLabel: 'Mercredi – Prototyper',
    startTime: '09:00',
    endTime: '10:40',
    title: 'Construction du contenu',
    description: 'Rédaction des textes réalistes, données d’exemple et messages clés du parcours.',
    plannedMinutes: 100,
  },
  {
    dayIndex: 3,
    dayLabel: 'Mercredi – Prototyper',
    startTime: '10:50',
    endTime: '12:00',
    title: 'Prototype papier - wireframes',
    description: 'Validation rapide des écrans et de la hiérarchie de l’information sur papier.',
    plannedMinutes: 70,
  },
  {
    dayIndex: 3,
    dayLabel: 'Mercredi – Prototyper',
    startTime: '13:30',
    endTime: '17:30',
    title: 'Conception du prototype interactif',
    description: 'Assemblage du prototype cliquable (Figma / FigJam) prêt pour les tests utilisateurs.',
    plannedMinutes: 240,
  },

  // Jeudi – Tester
  {
    dayIndex: 4,
    dayLabel: 'Jeudi – Tester',
    startTime: '09:00',
    endTime: '10:20',
    title: 'Ajustement du prototype',
    description: 'Vérification des interactions, cohérence des écrans et dernières retouches avant tests.',
    plannedMinutes: 80,
  },
  {
    dayIndex: 4,
    dayLabel: 'Jeudi – Tester',
    startTime: '10:30',
    endTime: '12:00',
    title: 'Préparation aux tests utilisateurs',
    description: 'Rédaction du protocole, des tâches à tester et de la grille d’observation.',
    plannedMinutes: 90,
  },
  {
    dayIndex: 4,
    dayLabel: 'Jeudi – Tester',
    startTime: '13:30',
    endTime: '16:00',
    title: 'Tests utilisateurs',
    description: 'Passation des sessions de test et prise de notes structurée en binôme.',
    plannedMinutes: 150,
  },
  {
    dayIndex: 4,
    dayLabel: 'Jeudi – Tester',
    startTime: '16:10',
    endTime: '17:30',
    title: 'Synthèse et priorisation',
    description: 'Analyse des retours, identification des blocages majeurs et plan d’itérations.',
    plannedMinutes: 80,
  },

  // Vendredi – Restitution
  {
    dayIndex: 5,
    dayLabel: 'Vendredi – Restitution',
    startTime: '09:00',
    endTime: '12:00',
    title: 'Préparation à la soutenance',
    description: 'Structuration du pitch, support visuel, démo prototype et répétition chronométrée.',
    plannedMinutes: 180,
  },
  {
    dayIndex: 5,
    dayLabel: 'Vendredi – Restitution',
    startTime: '13:30',
    endTime: '17:00',
    title: 'Soutenance devant le Jury',
    description: 'Présentation finale, démonstration et questions-réponses avec le jury.',
    plannedMinutes: 210,
  },
  {
    dayIndex: 5,
    dayLabel: 'Vendredi – Restitution',
    startTime: '17:00',
    endTime: '17:30',
    title: 'Remise des prix',
    description: 'Clôture du Design Sprint et bilan d’équipe.',
    plannedMinutes: 30,
  },
] as const;

export const ESIEA_NOTE_FOLDERS: readonly string[] = [
  '01 - Comprendre & Interviews',
  '02 - Idées & Décisions',
  '03 - RSE, Réglementaire & KPI',
  '04 - Tests Utilisateurs',
  '05 - Soutenance',
] as const;

export const ESIEA_BOARD_FOLDERS: readonly string[] = [
  '01 - Exploration & Idées',
  '02 - Parcours & Prototypage',
] as const;

export const DEFAULT_STANDARD_RSE_DATA: RseData = {
  problemStatement: '',
  oddIds: [],
  constraints: [],
  kpis: [],
};

export const DEFAULT_ESIEA_RSE_DATA: RseData = {
  problemStatement: '',
  oddIds: [],
  constraints: [
    {
      id: 'rgpd-default',
      category: 'rgpd',
      label: 'RGPD & minimisation des données',
      details: 'Collecter uniquement les données strictement nécessaires, préciser la durée de conservation et le consentement.',
      status: 'to_check',
    },
    {
      id: 'sobriete-default',
      category: 'sobriete',
      label: 'Sobriété numérique & écoconception',
      details: 'Limiter le poids des médias, la charge serveur et les traitements superflus.',
      status: 'to_check',
    },
    {
      id: 'accessibilite-default',
      category: 'accessibilite',
      label: 'Accessibilité (RGAA / WCAG)',
      details: 'Assurer des contrastes lisibles, une navigation claire au clavier et des libellés explicites.',
      status: 'to_check',
    },
    {
      id: 'securite-default',
      category: 'securite',
      label: 'Sécurité & confidentialité',
      details: 'Protéger l’accès aux données sensibles et documenter les risques identifiés.',
      status: 'to_check',
    },
  ],
  kpis: [],
};

export interface NoteTemplateDefinition {
  id: 'blank' | 'interview' | 'idea_rse' | 'user_test' | 'pitch';
  label: string;
  description: string;
  defaultTitle: string;
  contentMd: string;
}

export const NOTE_TEMPLATES: readonly NoteTemplateDefinition[] = [
  {
    id: 'blank',
    label: 'Note vierge',
    description: 'Page libre en Markdown.',
    defaultTitle: 'Nouvelle note',
    contentMd: '# Titre de la note\n\n',
  },
  {
    id: 'interview',
    label: "Compte-rendu d'interview",
    description: 'Contexte, verbatims, frictions et opportunités.',
    defaultTitle: 'Interview – Prénom / Profil',
    contentMd: `# Compte-rendu d'interview

- **Profil / Rôle** : 
- **Date** : 
- **Interviewer(s)** : 

## Contexte & habitudes actuelles
- 

## Verbatims marquants
> « … »

## Points de friction observés
- 

## Besoins & opportunités
- 

## Synthèse en 3 lignes
1. 
2. 
3. 
`,
  },
  {
    id: 'idea_rse',
    label: 'Fiche idée / arbitrage RSE',
    description: 'Évaluer une idée selon la valeur, la faisabilité et son impact RSE.',
    defaultTitle: 'Fiche idée – Nom',
    contentMd: `# Fiche idée / arbitrage RSE

- **Porteur de l'idée** : 
- **Problème adressé** : 

## Description de la solution
…

## Valeur utilisateur
- 

## Faisabilité technique & délai
- Complexité : faible / moyenne / élevée
- Dépendances : 

## Impact RSE / ODD / Réglementaire
- **ODD concernés** : 
- **Sobriété** : 
- **RGPD / éthique** : 
- **Accessibilité** : 

## Décision de l'équipe
- [ ] Retenue
- [ ] À retravailler
- [ ] Écartée

**Justification** : 
`,
  },
  {
    id: 'user_test',
    label: 'Grille de test utilisateur',
    description: 'Scénario, observations factuelles et actions correctives.',
    defaultTitle: 'Test utilisateur – Participant #',
    contentMd: `# Grille de test utilisateur

- **Participant** : 
- **Date** : 
- **Modérateur / Preneur de notes** : 
- **Version du prototype** : 

## Scénario & tâches observées
| Tâche | Réussie ? | Temps / hésitations | Observations factuelles |
| :--- | :--- | :--- | :--- |
| 1. | Oui / Partiel / Non | | |
| 2. | Oui / Partiel / Non | | |
| 3. | Oui / Partiel / Non | | |

## Retours à chaud
- Ce qui a plu : 
- Ce qui a bloqué : 
- Questions posées : 

## Priorités d'ajustement
- [ ] Bloquant : 
- [ ] Important : 
- [ ] Bonus : 
`,
  },
  {
    id: 'pitch',
    label: 'Trame de soutenance',
    description: 'Structure claire pour la présentation devant le jury.',
    defaultTitle: 'Trame de soutenance',
    contentMd: `# Trame de soutenance – Design Sprint

## 1. Accroche & problématique (1 min)
- Constat terrain & chiffres clés
- Problématique validée

## 2. Notre démarche (1 min)
- Interviews & apprentissages majeurs
- Divergence, arbitrage et choix clés

## 3. Démonstration du prototype (2–3 min)
- Parcours principal illustré
- Ce que l'utilisateur obtient concrètement

## 4. Tests utilisateurs & itérations (1 min)
- Nombre de tests & résultats
- Ajustements réalisés ou planifiés

## 5. Impact RSE, conformité & KPI (1 min)
- ODD visés
- RGPD, sobriété, accessibilité
- Indicateurs de succès

## 6. Transparence sur la démarche & suite
- Prochaines étapes post-sprint
- Répartition des prises de parole
`,
  },
] as const;

export const ESIEA_WELCOME_NOTE_MD = `# Bienvenue dans votre Design Sprint ESIEA

Cet espace est pré-structuré pour vous permettre de travailler efficacement à plusieurs, sans dispersion :

- **Vue d'ensemble** : progression de l'équipe, présence en temps réel, liens Figma/FigJam/Drive et cadrage RSE.
- **Calendrier & Tâches** : les **18 créneaux** de la semaine (Lundi à Vendredi) sont déjà chargés.
- **Notes** : les 5 dossiers thématiques suivent le rythme du sprint.
- **Tableaux blancs** : deux dossiers sont prêts pour l'idéation et le prototypage.
- **Journal & Transparence IA** : tracez vos décisions d'équipe et les usages externes d'IA pour la soutenance.

> Rappel : aucune IA n'est intégrée dans ${'Atelier'}. Tout le contenu ici appartient à l'équipe et peut être exporté en JSON à tout moment.
`;
