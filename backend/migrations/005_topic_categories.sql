-- Normalize legacy topic categories into the fixed four-category taxonomy:
-- tech_test (技术测试), modeling_test (建模测试), ui_test (UI测试), game (游戏).
UPDATE eval_topics SET category = 'game' WHERE category IN ('game_dev');
UPDATE eval_topics SET category = 'tech_test' WHERE category NOT IN ('tech_test', 'modeling_test', 'ui_test', 'game');
