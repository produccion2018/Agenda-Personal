-- Reemplaza el ícono por defecto de los hábitos (sin estrellas de "IA")
ALTER TABLE habits ALTER COLUMN icon SET DEFAULT '🌱';
UPDATE habits SET icon = '🌱' WHERE icon = '✨';
