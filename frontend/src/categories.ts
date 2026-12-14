export type TopicCategory = 'tech_test' | 'modeling_test' | 'ui_test' | 'game';

export interface TopicCategoryMeta {
  id: TopicCategory;
  label: string;
}

export const TOPIC_CATEGORIES: TopicCategoryMeta[] = [
  { id: 'tech_test', label: '技术测试' },
  { id: 'modeling_test', label: '建模测试' },
  { id: 'ui_test', label: 'UI测试' },
  { id: 'game', label: '游戏' },
];

export const DEFAULT_TOPIC_CATEGORY: TopicCategory = 'tech_test';

const labels: Record<string, string> = Object.fromEntries(
  TOPIC_CATEGORIES.map((category) => [category.id, category.label]),
);

export function categoryLabel(id: string): string {
  return labels[id] ?? id;
}
