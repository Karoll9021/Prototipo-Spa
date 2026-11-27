import bcrypt from "bcryptjs";
import { pool } from "./db.js";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;

if (!email || !password || password === "change-this-before-use") {
  throw new Error("Configura ADMIN_EMAIL y una ADMIN_PASSWORD segura en backend/.env antes de crear el administrador.");
}

const connection = await pool.getConnection();
try {
  await connection.beginTransaction();
  await connection.execute(
    "INSERT INTO rol (Nombre, Descripcion, Activo) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE Nombre = VALUES(Nombre)",
    ["Administrador", "Acceso total al sistema"],
  );
  const [roleRows] = await connection.execute<import("mysql2").RowDataPacket[]>(
    "SELECT Id FROM rol WHERE Nombre = ? LIMIT 1",
    ["Administrador"],
  );
  const roleId = Number(roleRows[0]?.Id);
  if (!roleId) throw new Error("No se pudo crear el rol Administrador.");

  const [userRows] = await connection.execute<import("mysql2").RowDataPacket[]>(
    "SELECT Id FROM usuario WHERE LOWER(Email) = ? LIMIT 1 FOR UPDATE",
    [email],
  );
  let userId: number;
  if (userRows[0]) {
    userId = Number(userRows[0].Id);
  } else {
    const [result] = await connection.execute<import("mysql2").ResultSetHeader>(
      `INSERT INTO usuario
        (PrimerNombre, SegundoNombre, PrimerApellido, SegundoApellido, Telefono, Email, Password, Activo,
         FechaRegistro, Documento, Modules, Cargo, Especialidades)
       VALUES (?, '', ?, '', '', ?, ?, 1, NOW(), ?, JSON_ARRAY(), NULL, JSON_ARRAY())`,
      ["Administración", "EKO+", email, await bcrypt.hash(password, 12), "ADMIN-001"],
    );
    userId = result.insertId;
  }

  await connection.execute(
    "INSERT IGNORE INTO usuario_rol (UsuarioId, RolId) VALUES (?, ?)",
    [userId, roleId],
  );
  await connection.commit();
  console.log(`Administrador disponible: ${email}`);
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  connection.release();
  await pool.end();
}
