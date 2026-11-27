USE `eko_plus`;

SET @has_col := (
  SELECT COUNT(*)
    FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'cita'
     AND COLUMN_NAME = 'FechaHoraLlegada'
);

SET @sql_add := IF(
  @has_col = 0,
  'ALTER TABLE `cita` ADD COLUMN `FechaHoraLlegada` DATETIME NULL AFTER `FechaHoraInicio`',
  'SELECT 1'
);

PREPARE stmt FROM @sql_add;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
