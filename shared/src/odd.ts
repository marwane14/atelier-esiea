export interface OddDefinition {
  id: number;
  shortTitle: string;
  title: string;
  color: string;
}

export const ODD_LIST: readonly OddDefinition[] = [
  { id: 1, shortTitle: 'Pas de pauvreté', title: 'Éliminer la pauvreté sous toutes ses formes', color: '#E5243B' },
  { id: 2, shortTitle: 'Faim « zéro »', title: 'Éliminer la faim et promouvoir une agriculture durable', color: '#DDA63A' },
  { id: 3, shortTitle: 'Bonne santé', title: 'Permettre à tous de vivre en bonne santé et promouvoir le bien-être', color: '#4C9F38' },
  { id: 4, shortTitle: 'Éducation de qualité', title: 'Assurer une éducation de qualité inclusive et équitable', color: '#C5192D' },
  { id: 5, shortTitle: 'Égalité des sexes', title: 'Parvenir à l’égalité des sexes et autonomiser les femmes', color: '#FF3A21' },
  { id: 6, shortTitle: 'Eau propre', title: 'Garantir l’accès à l’eau propre et à l’assainissement', color: '#26BDE2' },
  { id: 7, shortTitle: 'Énergie propre', title: 'Garantir l’accès à une énergie fiable, durable et moderne', color: '#FCC30B' },
  { id: 8, shortTitle: 'Travail décent', title: 'Promouvoir une croissance durable et un travail décent', color: '#A21942' },
  { id: 9, shortTitle: 'Industrie & innovation', title: 'Bâtir une infrastructure résiliente et encourager l’innovation', color: '#FD6925' },
  { id: 10, shortTitle: 'Inégalités réduites', title: 'Réduire les inégalités dans les pays et d’un pays à l’autre', color: '#DD1367' },
  { id: 11, shortTitle: 'Villes durables', title: 'Faire en sorte que les villes soient inclusives, sûres et durables', color: '#FD9D24' },
  { id: 12, shortTitle: 'Consommation durable', title: 'Établir des modes de consommation et de production durables', color: '#BF8B2E' },
  { id: 13, shortTitle: 'Action climatique', title: 'Prendre d’urgence des mesures de lutte contre les changements climatiques', color: '#3F7E44' },
  { id: 14, shortTitle: 'Vie aquatique', title: 'Conserver et exploiter de manière durable les océans et les mers', color: '#0A97D9' },
  { id: 15, shortTitle: 'Vie terrestre', title: 'Préserver et restaurer les écosystèmes terrestres', color: '#56C02B' },
  { id: 16, shortTitle: 'Paix & justice', title: 'Promouvoir des sociétés pacifiques, justes et inclusives', color: '#00689D' },
  { id: 17, shortTitle: 'Partenariats', title: 'Renforcer les moyens du partenariat mondial pour le développement durable', color: '#19486A' },
] as const;
