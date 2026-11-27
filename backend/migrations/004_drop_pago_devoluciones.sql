USE `eko_plus`;

SET @has_col := (
  SELECT COUNT(*)
    FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'pago'
     AND COLUMN_NAME = 'Devoluciones'
);

SET @sql_drop := IF(
  @has_col > 0,
  'ALTER TABLE `pago` DROP COLUMN `Devoluciones`',
  'SELECT 1'
);

PREPARE stmt FROM @sql_drop;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
