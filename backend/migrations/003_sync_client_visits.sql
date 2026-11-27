UPDATE `cliente` c
LEFT JOIN (
  SELECT `ClienteId`, COUNT(*) AS `TotalVisitas`
  FROM `cita`
  WHERE LOWER(TRIM(`Estado`)) = 'atendida'
  GROUP BY `ClienteId`
) atendidas ON atendidas.`ClienteId` = c.`Id`
SET c.`Visitas` = COALESCE(atendidas.`TotalVisitas`, 0);
