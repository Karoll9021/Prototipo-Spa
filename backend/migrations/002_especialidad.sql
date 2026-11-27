USE `eko_plus`;

CREATE TABLE IF NOT EXISTS `especialidad` (
  `Id` INT NOT NULL AUTO_INCREMENT,
  `Nombre` VARCHAR(120) NOT NULL,
  `Activo` TINYINT(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`Id`),
  UNIQUE KEY `UQ_ESPECIALIDAD_Nombre` (`Nombre`)
);

INSERT IGNORE INTO `especialidad` (`Nombre`, `Activo`)
SELECT DISTINCT TRIM(`Especialidad`), 1
  FROM `servicio`
 WHERE `Especialidad` IS NOT NULL
   AND TRIM(`Especialidad`) <> '';

ALTER TABLE `servicio`
  ADD COLUMN `EspecialidadId` INT NULL AFTER `Especialidad`;

UPDATE `servicio` s
JOIN `especialidad` e ON LOWER(e.`Nombre`) = LOWER(TRIM(s.`Especialidad`))
   SET s.`EspecialidadId` = e.`Id`
 WHERE s.`EspecialidadId` IS NULL;

ALTER TABLE `servicio`
  ADD INDEX `IX_SERVICIO_EspecialidadId` (`EspecialidadId`),
  ADD CONSTRAINT `FK_SERVICIO_Especialidad`
    FOREIGN KEY (`EspecialidadId`) REFERENCES `especialidad` (`Id`)
    ON UPDATE CASCADE
    ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS `usuario_especialidad` (
  `UsuarioId` INT NOT NULL,
  `EspecialidadId` INT NOT NULL,
  PRIMARY KEY (`UsuarioId`, `EspecialidadId`),
  INDEX `IX_USUARIO_ESPECIALIDAD_EspecialidadId` (`EspecialidadId`),
  CONSTRAINT `FK_USUARIO_ESPECIALIDAD_Usuario`
    FOREIGN KEY (`UsuarioId`) REFERENCES `usuario` (`Id`)
    ON UPDATE CASCADE
    ON DELETE CASCADE,
  CONSTRAINT `FK_USUARIO_ESPECIALIDAD_Especialidad`
    FOREIGN KEY (`EspecialidadId`) REFERENCES `especialidad` (`Id`)
    ON UPDATE CASCADE
    ON DELETE RESTRICT
);
