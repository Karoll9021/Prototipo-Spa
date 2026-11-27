import "dotenv/config";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(currentDirectory, "../migrations");
const statePath = path.resolve(currentDirectory, "../.migration-state.json");
const connection = await mysql.createConnection({
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? "root",
  password: process.env.DB_PASSWORD ?? "",
  database: process.env.DB_NAME ?? "eko_plus",
  multipleStatements: true,
});

try {
  const [tables] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'usuario'",
  );
  if (tables.length === 0) {
    throw new Error("No existe la tabla eko_plus.usuario. Importa primero el SQL oficial de MySQL Workbench.");
  }

  let applied: string[] = [];
  try {
    applied = JSON.parse(await readFile(statePath, "utf8")) as string[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const files = (await readdir(migrationsDirectory)).filter(file => file.endsWith(".sql")).sort();
  for (const file of files) {
    if (applied.includes(file)) continue;
    await connection.query(await readFile(path.join(migrationsDirectory, file), "utf8"));
    if (file === "002_especialidad.sql") {
      await syncLegacySpecialties(connection);
    }
    applied.push(file);
    await writeFile(statePath, JSON.stringify(applied, null, 2), "utf8");
    console.log(`Migración aplicada: ${file}`);
  }
  if (files.every(file => applied.includes(file))) console.log("Las migraciones están al día.");
} finally {
  await connection.end();
}

async function syncLegacySpecialties(connection: mysql.Connection) {
  const [adminRows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT Preferencias FROM usuario WHERE Preferencias IS NOT NULL",
  );
  for (const row of adminRows) {
    try {
      const prefs = typeof row.Preferencias === "string" ? JSON.parse(row.Preferencias) : row.Preferencias;
      const list = Array.isArray(prefs?.["eko-specialties"]) ? prefs["eko-specialties"] : [];
      for (const item of list) {
        const name = typeof item?.name === "string" ? item.name.trim() : "";
        if (!name) continue;
        const active = item?.active === false ? 0 : 1;
        await connection.execute(
          "INSERT INTO especialidad (Nombre, Activo) VALUES (?, ?) ON DUPLICATE KEY UPDATE Activo = VALUES(Activo)",
          [name, active],
        );
      }
    } catch {
      // Ignore malformed legacy preferences JSON.
    }
  }

  const [userRows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT Id, Especialidades FROM usuario WHERE Especialidades IS NOT NULL",
  );
  for (const row of userRows) {
    let list: string[] = [];
    try {
      const parsed = typeof row.Especialidades === "string" ? JSON.parse(row.Especialidades) : row.Especialidades;
      if (Array.isArray(parsed)) list = parsed.filter((item): item is string => typeof item === "string");
    } catch {
      list = [];
    }
    for (const rawName of list) {
      const name = rawName.trim();
      if (!name) continue;
      await connection.execute("INSERT IGNORE INTO especialidad (Nombre, Activo) VALUES (?, 1)", [name]);
      const [specRows] = await connection.execute<mysql.RowDataPacket[]>(
        "SELECT Id FROM especialidad WHERE LOWER(Nombre) = LOWER(?) LIMIT 1",
        [name],
      );
      const specId = Number(specRows[0]?.Id);
      if (specId) {
        await connection.execute(
          "INSERT IGNORE INTO usuario_especialidad (UsuarioId, EspecialidadId) VALUES (?, ?)",
          [row.Id, specId],
        );
      }
    }
  }
}
