import bcrypt from "bcryptjs";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import { config } from "./config.js";
import { pool } from "./db.js";
import { getEntityDefinition, isEntityName, isPhysicalEntityName, type EntityName } from "./entities.js";
import { requireAuth, signSession, type AuthRequest } from "./auth.js";

const app = express();
type DbRow = RowDataPacket & Record<string, unknown>;
type SqlValue = string | number | boolean | Date | Buffer | Uint8Array | null;
const cookieOptions = {
  httpOnly: true,
  secure: config.cookieSecure,
  sameSite: "lax" as const,
  path: "/",
};

app.use(cors({
  origin(origin, callback) {
    if (!origin || config.frontendOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new Error("El origen no está autorizado por CORS."));
  },
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());

app.get("/api/health", asyncRoute(async (_request, response) => {
  await pool.query("SELECT 1");
  response.json({ status: "ok", database: "connected" });
}));

app.post("/api/auth/login", asyncRoute(async (request, response) => {
  const email = typeof request.body?.email === "string" ? request.body.email.trim().toLowerCase() : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  if (!email || !password) {
    response.status(400).json({ error: "Correo y contraseña son obligatorios." });
    return;
  }

  const [administrators] = await pool.execute<Array<DbRow & { Id: number }>>(
    `SELECT u.Id
       FROM usuario u
       JOIN usuario_rol ur ON ur.UsuarioId = u.Id
       JOIN rol r ON r.Id = ur.RolId
      WHERE LOWER(r.Nombre) = 'administrador'
      LIMIT 1`,
  );
  if (!administrators[0]) {
    response.status(503).json({
      error: "No existe la cuenta inicial del administrador. Configura ADMIN_EMAIL y ADMIN_PASSWORD en backend/.env y ejecuta npm run seed:admin.",
    });
    return;
  }

  const [rows] = await pool.execute<Array<DbRow & {
    Id: number;
    Email: string;
    Password: string;
    Activo: number;
  }>>(
    "SELECT Id, Email, Password, Activo FROM usuario WHERE LOWER(Email) = ? LIMIT 1",
    [email],
  );
  const account = rows[0];
  const isHash = Boolean(account?.Password.startsWith("$2"));
  const matches = account
    ? isHash ? await bcrypt.compare(password, account.Password) : account.Password === password
    : false;
  if (!matches || !account?.Activo) {
    await appendAccessLog(null, email, "Intento de inicio de sesión", "Fallido");
    response.status(401).json({ error: "Correo o contraseña incorrectos." });
    return;
  }

  if (!isHash) {
    await pool.execute("UPDATE usuario SET Password = ? WHERE Id = ?", [await bcrypt.hash(password, 12), account.Id]);
  }
  await pool.execute("UPDATE usuario SET UltimoAcceso = NOW() WHERE Id = ?", [account.Id]);
  await appendAccessLog(account.Id, email, "Inicio de sesión", "Exitoso");

  const session = await sessionForUser(String(account.Id));
  if (!session) {
    response.status(403).json({ error: "La cuenta no tiene un rol habilitado." });
    return;
  }

  response.cookie("eko_session", signSession({ id: String(account.Id), email: account.Email }), { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
  response.json({ user: session });
}));

app.post("/api/auth/logout", requireAuth, asyncRoute(async (_request, response) => {
  response.clearCookie("eko_session", cookieOptions);
  response.status(204).end();
}));

app.get("/api/auth/session", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const session = await sessionForUser(request.authUser!.id);
  if (!session) {
    response.clearCookie("eko_session", cookieOptions);
    response.status(401).json({ error: "La sesión ya no tiene acceso." });
    return;
  }
  response.json({ user: session });
}));

app.get("/api/me", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const account = await getSafeUser(request.authUser!.id);
  if (!account) {
    response.status(404).json({ error: "No se encontró el usuario." });
    return;
  }
  response.json(account);
}));

app.patch("/api/me", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const input = request.body ?? {};
  const allowed = ["primerNombre", "segundoNombre", "primerApellido", "segundoApellido", "telefono", "email", "password", "doc", "position", "specialties", "hiredAt", "notes"];
  const body = Object.fromEntries(Object.entries(input).filter(([field]) => allowed.includes(field)));
  if ("password" in body) {
    const currentPassword = typeof input.currentPassword === "string" ? input.currentPassword : "";
    const nextPassword = typeof body.password === "string" ? body.password : "";
    if (!currentPassword || nextPassword.length < 6) {
      response.status(400).json({ error: "La contraseña actual es obligatoria y la nueva debe tener al menos 6 caracteres." });
      return;
    }
    const [rows] = await pool.execute<Array<DbRow & { Password: string }>>(
      "SELECT Password FROM usuario WHERE Id = ?",
      [Number(request.authUser!.id)],
    );
    const existingPassword = rows[0]?.Password ?? "";
    const matches = existingPassword.startsWith("$2")
      ? await bcrypt.compare(currentPassword, existingPassword)
      : currentPassword === existingPassword;
    if (!matches) {
      response.status(401).json({ error: "La contraseña actual no es correcta." });
      return;
    }
  }
  if (typeof body.email === "string") {
    const email = body.email.trim().toLowerCase();
    const [rows] = await pool.execute<Array<DbRow & { Id: number }>>(
      "SELECT Id FROM usuario WHERE LOWER(Email) = ? AND Id <> ? LIMIT 1",
      [email, Number(request.authUser!.id)],
    );
    if (rows.length > 0) {
      response.status(409).json({ error: "Ese correo ya está asociado a otra cuenta." });
      return;
    }
    body.email = email;
  }
  const { columns, values } = await toDbFields("usuario", body);
  if (columns.length === 0) {
    response.status(400).json({ error: "No hay campos válidos para actualizar." });
    return;
  }
  await pool.execute(`UPDATE usuario SET ${columns.map(column => `\`${column}\` = ?`).join(", ")} WHERE Id = ?`, [...values, Number(request.authUser!.id)]);
  const updated = await getSafeUser(request.authUser!.id);
  if (updated && typeof updated.email === "string") {
    response.cookie("eko_session", signSession({ id: request.authUser!.id, email: updated.email }), { ...cookieOptions, maxAge: 8 * 60 * 60 * 1000 });
  }
  response.json(updated);
}));

app.get("/api/me/access-log", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const [rows] = await pool.execute<Array<DbRow & { HistorialAcceso: string | null }>>(
    "SELECT HistorialAcceso FROM usuario WHERE Id = ? LIMIT 1",
    [Number(request.authUser!.id)],
  );
  const logs = readJsonArray(rows[0]?.HistorialAcceso)
    .sort((left, right) => String(right.time ?? "").localeCompare(String(left.time ?? "")))
    .slice(0, 100);
  response.json(logs);
}));

app.get("/api/me/appointments", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const [rows] = await pool.execute<DbRow[]>(
    `SELECT cs.Id AS id, cs.CitaId AS citaId, cs.ServicioId AS servicioId,
            CONCAT('U-', LPAD(cs.EmpleadoId, 3, '0')) AS empleadoId,
            cs.InicioPlanificado AS inicioPlanificado, cs.FinPlanificado AS finPlanificado,
            cs.DuracionAplicada AS duracionAplicada, cs.PrecioAplicado AS precioAplicado,
            c.ClienteId AS clienteId, c.FechaCreacion AS fechaCreacion, c.FechaHoraInicio AS fechaHoraInicio,
            c.Estado AS estado, c.Observaciones AS observaciones,
            c.FechaHoraLlegada AS arrivalAt,
            c.EstadoPago AS paymentStatus, c.MontoPagado AS paidAmount,
            CONCAT_WS(' ', cl.PrimerNombre, cl.SegundoNombre, cl.PrimerApellido, cl.SegundoApellido) AS cliente,
            cl.Telefono AS telefono, s.Nombre AS servicio, s.Precio AS precio,
            s.DuracionEstimada AS duracion
       FROM cita_servicio cs
       JOIN cita c ON c.Id = cs.CitaId
       JOIN cliente cl ON cl.Id = c.ClienteId
       JOIN servicio s ON s.Id = cs.ServicioId
      WHERE cs.EmpleadoId = ?
      ORDER BY c.FechaHoraInicio`,
    [Number(request.authUser!.id)],
  );
  response.json(rows);
}));

app.get("/api/me/schedules", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const [rows] = await pool.execute<DbRow[]>("SELECT * FROM horario_empleado WHERE EmpleadoId = ? ORDER BY DiaSemana", [Number(request.authUser!.id)]);
  response.json(rows.map(row => toApiRow("horario_empleado", row)));
}));

app.get("/api/me/services", requireAuth, asyncRoute(async (request: AuthRequest, response) => {
  const userId = Number(request.authUser!.id);
  const [assignedRows] = await pool.execute<Array<DbRow & { EspecialidadId: number; Nombre: string }>>(
    `SELECT e.Id AS EspecialidadId, e.Nombre
       FROM usuario_especialidad ue
       JOIN especialidad e ON e.Id = ue.EspecialidadId
      WHERE ue.UsuarioId = ?`,
    [userId],
  );
  const specialtyIds = new Set(assignedRows.map(row => Number(row.EspecialidadId)));
  const specialtyNames = new Set(assignedRows.map(row => row.Nombre.toLocaleLowerCase("es")));

  if (specialtyIds.size === 0) {
    const account = await getSafeUser(request.authUser!.id);
    const legacy = Array.isArray(account?.specialties)
      ? account.specialties.filter((specialty): specialty is string => typeof specialty === "string")
      : [];
    for (const item of legacy) specialtyNames.add(item.toLocaleLowerCase("es"));
  }
  if (specialtyIds.size === 0 && specialtyNames.size === 0) {
    response.json([]);
    return;
  }

  const [rows] = await pool.query<Array<DbRow & {
    id: number;
    nombre: string;
    desc: string | null;
    duracionEstimada: number;
    precio: number;
    especialidadId: number | null;
    specialty: string | null;
    activo: number;
  }>>(
    `SELECT s.Id AS id, s.Nombre AS nombre, s.Descripcion AS \`desc\`,
            s.DuracionEstimada AS duracionEstimada, s.Precio AS precio,
            s.EspecialidadId AS especialidadId, e.Nombre AS specialty, s.Activo AS activo
       FROM servicio s
       LEFT JOIN especialidad e ON e.Id = s.EspecialidadId
      WHERE s.Activo = 1`,
  );
  response.json(rows
    .map(row => ({ ...row, activo: Boolean(row.activo) }))
    .filter(service => {
      const idMatch = typeof service.especialidadId === "number" && specialtyIds.has(service.especialidadId);
      const nameMatch = typeof service.specialty === "string" && specialtyNames.has(service.specialty.toLocaleLowerCase("es"));
      return idMatch || nameMatch;
    }));
}));

app.get("/api/dashboard", requireAuth, requireAdmin, asyncRoute(async (request, response) => {
  const period = request.query.period;
  const dateFilter = period === "Día"
    ? "DATE(c.FechaHoraInicio) = CURDATE()"
    : period === "Semana"
      ? "YEARWEEK(c.FechaHoraInicio, 1) = YEARWEEK(CURDATE(), 1)"
      : period === "Mes"
        ? "YEAR(c.FechaHoraInicio) = YEAR(CURDATE()) AND MONTH(c.FechaHoraInicio) = MONTH(CURDATE())"
        : "";
  if (!dateFilter) {
    response.status(400).json({ error: "El período debe ser Día, Semana o Mes." });
    return;
  }
  const [rows] = await pool.query<Array<DbRow & {
    citaId: number;
    clienteId: number;
    cliente: string;
    fechaHoraInicio: string;
    estado: string;
    estadoPago: string;
    montoPagado: number;
    servicio: string | null;
    precioAplicado: number | null;
    empleado: string | null;
  }>>(
    `SELECT c.Id AS citaId, c.ClienteId AS clienteId,
            CONCAT_WS(' ', cl.PrimerNombre, cl.SegundoNombre, cl.PrimerApellido, cl.SegundoApellido) AS cliente,
            c.FechaHoraInicio AS fechaHoraInicio, c.Estado AS estado,
            c.EstadoPago AS estadoPago, c.MontoPagado AS montoPagado,
            s.Nombre AS servicio, cs.PrecioAplicado AS precioAplicado,
            CONCAT_WS(' ', u.PrimerNombre, u.SegundoNombre, u.PrimerApellido, u.SegundoApellido) AS empleado
       FROM cita c
       JOIN cliente cl ON cl.Id = c.ClienteId
       LEFT JOIN cita_servicio cs ON cs.CitaId = c.Id
       LEFT JOIN servicio s ON s.Id = cs.ServicioId
       LEFT JOIN usuario u ON u.Id = cs.EmpleadoId
      WHERE ${dateFilter}
      ORDER BY c.FechaHoraInicio`,
  );
  const appointments = new Map<number, {
    client: string;
    services: string[];
    employees: Set<string>;
    dateTime: string;
    status: string;
    paymentStatus: string;
    paidAmount: number;
    serviceTotal: number;
    serviceRows: { name: string; employee: string; price: number }[];
  }>();
  for (const row of rows) {
    let appointment = appointments.get(row.citaId);
    if (!appointment) {
      appointment = {
        client: row.cliente,
        services: [],
        employees: new Set(),
        dateTime: row.fechaHoraInicio,
        status: row.estado,
        paymentStatus: row.estadoPago,
        paidAmount: Number(row.montoPagado ?? 0),
        serviceTotal: 0,
        serviceRows: [],
      };
      appointments.set(row.citaId, appointment);
    }
    if (row.servicio) {
      appointment.services.push(row.servicio);
      appointment.serviceTotal += Number(row.precioAplicado ?? 0);
      if (row.empleado) appointment.employees.add(row.empleado);
      appointment.serviceRows.push({
        name: row.servicio,
        employee: row.empleado ?? "Sin asignar",
        price: Number(row.precioAplicado ?? 0),
      });
    }
  }

  const employeeStats = new Map<string, { name: string; services: number; revenue: number }>();
  const serviceStats = new Map<string, { name: string; count: number; revenue: number }>();
  const dailyStats = new Map<string, number>();
  let revenue = 0;
  let serviceCount = 0;
  const appointmentRows = [...appointments.values()];
  for (const appointment of appointmentRows) {
    const dateTime = new Date(String(appointment.dateTime).replace(" ", "T"));
    const dayLabel = period === "Día"
      ? `${String(dateTime.getHours()).padStart(2, "0")}h`
      : period === "Semana"
        ? dateTime.toLocaleDateString("es-CO", { weekday: "short" })
        : `S${Math.ceil(dateTime.getDate() / 7)}`;
    dailyStats.set(dayLabel, (dailyStats.get(dayLabel) ?? 0) + 1);
    if (appointment.paymentStatus === "Anulada") continue;
    if (["Pagada", "Parcial"].includes(appointment.paymentStatus)) {
      revenue += appointment.paidAmount;
      const base = appointment.serviceTotal || 1;
      for (const service of appointment.serviceRows) {
        const serviceRevenue = appointment.paidAmount * service.price / base;
        const serviceStat = serviceStats.get(service.name) ?? { name: service.name, count: 0, revenue: 0 };
        serviceStat.count++;
        serviceStat.revenue += serviceRevenue;
        serviceStats.set(service.name, serviceStat);
        const employeeStat = employeeStats.get(service.employee) ?? { name: service.employee, services: 0, revenue: 0 };
        employeeStat.services++;
        employeeStat.revenue += serviceRevenue;
        employeeStats.set(service.employee, employeeStat);
      }
    }
    if (appointment.status === "Atendida") serviceCount += appointment.services.length;
  }

  response.json({
    revenue,
    appointments: appointments.size,
    clients: new Set([...appointments.values()].filter(item => item.status !== "Cancelada").map(item => item.client)).size,
    services: serviceCount,
    employees: [...employeeStats.values()].sort((a, b) => b.revenue - a.revenue),
    appointments_data: appointmentRows.slice(0, 5).map(appointment => ({
      client: appointment.client,
      service: appointment.services.join(", "),
      employee: [...appointment.employees].join(", "),
      time: appointment.dateTime,
      status: appointment.status,
    })),
    services_data: [...serviceStats.values()].sort((a, b) => b.count - a.count),
    daily: [...dailyStats].map(([label, value]) => ({ label, value })),
  });
}));

app.get("/api/registro_acceso", requireAuth, requireAdmin, asyncRoute(async (_request, response) => {
  const [rows] = await pool.query<Array<DbRow & { Id: number; Email: string; HistorialAcceso: string | null }>>(
    "SELECT Id, Email, HistorialAcceso FROM usuario WHERE HistorialAcceso IS NOT NULL",
  );
  const logs = rows.flatMap(row => readJsonArray(row.HistorialAcceso))
    .sort((left, right) => String(right.time ?? "").localeCompare(String(left.time ?? "")))
    .slice(0, 500);
  response.json(logs);
}));

app.get("/api/configuracion_sistema/:clave", requireAuth, requireAdmin, asyncRoute(async (request, response) => {
  const [rows] = await pool.execute<Array<DbRow & { Preferencias: string | null; PoliticasAcceso: string | null }>>(
    "SELECT Preferencias, PoliticasAcceso FROM usuario WHERE Id = ?",
    [await administratorId()],
  );
  const preferences = readJsonObject(rows[0]?.Preferencias);
  const key = request.params.clave;
  const value = key === "eko-access-policies" ? readJsonObject(rows[0]?.PoliticasAcceso) : preferences[key];
  response.json(value ?? null);
}));

app.put("/api/configuracion_sistema/:clave", requireAuth, requireAdmin, asyncRoute(async (request, response) => {
  const adminId = await administratorId();
  const [rows] = await pool.execute<Array<DbRow & { Preferencias: string | null }>>(
    "SELECT Preferencias FROM usuario WHERE Id = ?",
    [adminId],
  );
  const key = request.params.clave;
  if (key === "eko-access-policies") {
    await pool.execute("UPDATE usuario SET PoliticasAcceso = ? WHERE Id = ?", [JSON.stringify(request.body), adminId]);
  } else {
    const preferences = readJsonObject(rows[0]?.Preferencias);
    preferences[key] = request.body;
    await pool.execute("UPDATE usuario SET Preferencias = ? WHERE Id = ?", [JSON.stringify(preferences), adminId]);
  }
  response.status(204).end();
}));

app.post("/api/citas/booking", requireAuth, requireAdmin, asyncRoute(async (request, response) => {
  await saveBooking(request.body, response);
}));

app.put("/api/citas/booking/:id", requireAuth, requireAdmin, asyncRoute(async (request, response) => {
  await saveBooking(request.body, response, request.params.id);
}));

app.all("/api/:entity", requireAuth, asyncRoute(async (request: AuthRequest, response, next) => {
  const entityValue = request.params.entity;
  if (!isEntityName(entityValue) || !isPhysicalEntityName(entityValue)) {
    next();
    return;
  }
  const canRead = request.method === "GET" && await canReadEntity(request.authUser!.id, entityValue);
  if (!canRead && !(await isAdministrator(request.authUser!.id))) {
    response.status(403).json({ error: "Solo Administrador puede consultar o modificar este recurso." });
    return;
  }

  const definition = getEntityDefinition(entityValue)!;
  if (request.method === "GET") {
    const [rows] = await pool.query<DbRow[]>(`SELECT * FROM \`${definition.table}\``);
    response.json(rows.map(row => toApiRow(entityValue, row)));
    return;
  }
  if (request.method === "POST") {
    const { columns, values } = await toDbFields(entityValue, request.body);
    if (columns.length === 0) {
      response.status(400).json({ error: "El cuerpo no contiene campos reconocidos." });
      return;
    }
    if (String(request.method) === "PATCH" && entityValue === "cita" && Object.prototype.hasOwnProperty.call(request.body, "estado")) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [beforeRows] = await connection.execute<Array<DbRow & { ClienteId: number; Estado: string | null }>>(
          "SELECT ClienteId, Estado FROM cita WHERE Id = ? FOR UPDATE", [],
        );
        const before = beforeRows[0];
        if (!before) {
          await connection.rollback();
          response.status(404).json({ error: "No se encontró la cita." });
          return;
        }
        await connection.execute(
          `UPDATE cita SET ${columns.map(column => `\`${column}\` = ?`).join(", ")} WHERE Id = ?`,
          [...values, 0],
        );
        const wasAttended = String(before.Estado ?? "").trim().toLocaleLowerCase("es") === "atendida";
        const isAttended = String(request.body.estado).trim().toLocaleLowerCase("es") === "atendida";
        if (wasAttended !== isAttended) {
          try {
            const [visitRows] = await connection.execute<Array<DbRow & { Total: number }>>(
              "SELECT COUNT(*) AS Total FROM cita WHERE ClienteId = ? AND LOWER(TRIM(Estado)) = 'atendida'",
              [before.ClienteId],
            );
            await connection.execute("UPDATE cliente SET Visitas = ? WHERE Id = ?", [Number(visitRows[0]?.Total ?? 0), before.ClienteId]);
          } catch (counterError) {
            // The appointment state must still be saved if an older database is missing the optional Visitas column.
            console.error("No se pudo sincronizar el contador de visitas; la cita sí se guardará.", counterError);
          }
        }
        const [updatedRows] = await connection.execute<DbRow[]>(
          "SELECT * FROM cita WHERE Id = 0 LIMIT 1", [],
        );
        await connection.commit();
        response.json(toApiRow(entityValue, updatedRows[0]!));
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      return;
    }
    const [result] = await pool.execute(
      `INSERT INTO \`${definition.table}\` (${columns.map(column => `\`${column}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
      values,
    );
    if (definition.keys.length === 1) {
      const keyField = definition.keys[0]!;
      const key = request.body[keyField] ?? ("insertId" in result ? result.insertId : undefined);
      const dbKey = normalizeDbId(entityValue, keyField, key);
      const [created] = await pool.execute<DbRow[]>(
        `SELECT * FROM \`${definition.table}\` WHERE \`${definition.fields[keyField]}\` = ? LIMIT 1`,
        [dbKey],
      );
      response.status(201).json(toApiRow(entityValue, created[0]!));
      return;
    }
    response.status(201).json(request.body);
    return;
  }
  response.setHeader("Allow", "GET, POST");
  response.status(405).json({ error: "Método no permitido para este recurso." });
}));

app.all("/api/:entity/:key/:key2?", requireAuth, asyncRoute(async (request: AuthRequest, response, next) => {
  const entityValue = request.params.entity;
  if (!isEntityName(entityValue) || !isPhysicalEntityName(entityValue)) {
    next();
    return;
  }
  const canRead = request.method === "GET" && await canReadEntity(request.authUser!.id, entityValue);
  if (!canRead && !(await isAdministrator(request.authUser!.id))) {
    response.status(403).json({ error: "Solo Administrador puede modificar este recurso." });
    return;
  }

  const definition = getEntityDefinition(entityValue)!;
  const keyValues = [request.params.key, request.params.key2].filter((value): value is string => value !== undefined);
  if (keyValues.length !== definition.keys.length) {
    response.status(400).json({ error: "La clave del recurso está incompleta." });
    return;
  }
  const keyWhere = definition.keys.map(key => `\`${definition.fields[key]}\` = ?`).join(" AND ");
  const normalizedKeys = keyValues.map((value, index) => normalizeDbId(entityValue, definition.keys[index]!, value));

  if (request.method === "GET") {
    const [rows] = await pool.execute<DbRow[]>(
      `SELECT * FROM \`${definition.table}\` WHERE ${keyWhere} LIMIT 1`,
      normalizedKeys,
    );
    if (!rows[0]) {
      response.status(404).json({ error: "No se encontró el registro." });
      return;
    }
    response.json(toApiRow(entityValue, rows[0]));
    return;
  }
  if (request.method === "PUT" || request.method === "PATCH") {
    const { columns, values } = await toDbFields(entityValue, request.body, true);
    if (columns.length === 0) {
      response.status(400).json({ error: "El cuerpo no contiene campos reconocidos." });
      return;
    }
    if (entityValue === "usuario" && (request.body.activo === false || request.body.activo === 0)) {
      const [accountRows] = await pool.execute<Array<DbRow & { Activo: number; IsAdministrator: number }>>(
        `SELECT u.Activo,
                EXISTS (
                  SELECT 1 FROM usuario_rol ur
                  JOIN rol r ON r.Id = ur.RolId
                  WHERE ur.UsuarioId = u.Id AND LOWER(r.Nombre) = 'administrador'
                ) AS IsAdministrator
           FROM usuario u WHERE u.Id = ? LIMIT 1`,
        normalizedKeys,
      );
      const account = accountRows[0];
      if (account && Number(account.Activo) === 1 && Number(account.IsAdministrator) === 1) {
        const [otherAdministrators] = await pool.execute<Array<DbRow & { Total: number }>>(
          `SELECT COUNT(DISTINCT u.Id) AS Total
             FROM usuario u
             JOIN usuario_rol ur ON ur.UsuarioId = u.Id
             JOIN rol r ON r.Id = ur.RolId
            WHERE u.Activo = 1 AND r.Activo = 1
              AND LOWER(r.Nombre) = 'administrador' AND u.Id <> ?`,
          normalizedKeys,
        );
        if (Number(otherAdministrators[0]?.Total ?? 0) === 0) {
          response.status(409).json({ error: "No se puede inactivar al último Administrador activo. Activa o asigna otro Administrador primero." });
          return;
        }
      }
    }
    if (entityValue === "cita" && Object.prototype.hasOwnProperty.call(request.body, "estado")) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [beforeRows] = await connection.execute<Array<DbRow & { ClienteId: number; Estado: string | null }>>(
          "SELECT ClienteId, Estado FROM cita WHERE Id = ? FOR UPDATE", normalizedKeys,
        );
        const before = beforeRows[0];
        if (!before) {
          await connection.rollback();
          response.status(404).json({ error: "No se encontró la cita." });
          return;
        }
        await connection.execute(
          `UPDATE cita SET ${columns.map(column => `\`${column}\` = ?`).join(", ")} WHERE ${keyWhere}`,
          [...values, ...normalizedKeys],
        );
        const wasAttended = String(before.Estado ?? "").trim().toLocaleLowerCase("es") === "atendida";
        const isAttended = String(request.body.estado).trim().toLocaleLowerCase("es") === "atendida";
        if (wasAttended !== isAttended) {
          const [visitRows] = await connection.execute<Array<DbRow & { Total: number }>>(
            "SELECT COUNT(*) AS Total FROM cita WHERE ClienteId = ? AND LOWER(TRIM(Estado)) = 'atendida'",
            [before.ClienteId],
          );
          await connection.execute("UPDATE cliente SET Visitas = ? WHERE Id = ?", [Number(visitRows[0]?.Total ?? 0), before.ClienteId]);
        }
        const [updatedRows] = await connection.execute<DbRow[]>(
          `SELECT * FROM cita WHERE ${keyWhere} LIMIT 1`, normalizedKeys,
        );
        await connection.commit();
        response.json(toApiRow(entityValue, updatedRows[0]!));
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
      return;
    }
    const [result] = await pool.execute(
      `UPDATE \`${definition.table}\` SET ${columns.map(column => `\`${column}\` = ?`).join(", ")} WHERE ${keyWhere}`,
      [...values, ...normalizedKeys],
    );
    if ("affectedRows" in result && result.affectedRows === 0) {
      response.status(404).json({ error: "No se encontró el registro." });
      return;
    }
    const [updated] = await pool.execute<DbRow[]>(
      `SELECT * FROM \`${definition.table}\` WHERE ${keyWhere} LIMIT 1`,
      normalizedKeys,
    );
    response.json(toApiRow(entityValue, updated[0]!));
    return;
  }
  if (request.method === "DELETE") {
    const [result] = await pool.execute(
      `DELETE FROM \`${definition.table}\` WHERE ${keyWhere}`,
      normalizedKeys,
    );
    if ("affectedRows" in result && result.affectedRows === 0) {
      response.status(404).json({ error: "No se encontró el registro." });
      return;
    }
    response.status(204).end();
    return;
  }
  response.setHeader("Allow", "GET, PUT, PATCH, DELETE");
  response.status(405).json({ error: "Método no permitido para este recurso." });
}));

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  console.error("Error en la API.", error);
  const candidate = error as { code?: string; status?: number };
  if (candidate.status && candidate.status >= 400 && candidate.status < 500) {
    response.status(candidate.status).json({ error: error instanceof Error ? error.message : "Solicitud inválida." });
    return;
  }
  if (candidate.code === "ER_DUP_ENTRY") {
    response.status(409).json({ error: "Ya existe un registro con esos datos únicos." });
    return;
  }
  if (candidate.code === "ER_NO_REFERENCED_ROW_2" || candidate.code === "ER_ROW_IS_REFERENCED_2") {
    const detail = process.env.NODE_ENV !== "production" ? (error as { sqlMessage?: string }).sqlMessage : undefined;
    response.status(409).json({ error: `La operación contradice relaciones con otros registros.${detail ? ` (${detail})` : ""}` });
    return;
  }
  response.status(500).json({ error: "Ocurrió un error interno al procesar la solicitud." });
});

app.listen(config.port, () => {
  console.log(`EKO+ API disponible en http://localhost:${config.port}`);
});

function asyncRoute(handler: (request: Request, response: Response, next: NextFunction) => Promise<void>) {
  return (request: Request, response: Response, next: NextFunction) => {
    void handler(request, response, next).catch(next);
  };
}

async function saveBooking(input: unknown, response: Response, rawId?: string) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    response.status(400).json({ error: "El cuerpo debe ser un objeto JSON." });
    return;
  }
  const body = input as { appointment?: unknown; services?: unknown };
  if (!body.appointment || typeof body.appointment !== "object" || Array.isArray(body.appointment)
    || !Array.isArray(body.services) || body.services.length === 0) {
    response.status(400).json({ error: "La cita debe incluir sus datos y al menos un servicio asignado." });
    return;
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let appointmentId: number;
    let previousAppointment: { clientId: number; status: string } | null = null;
    if (rawId === undefined) {
      const { columns, values } = await toDbFields("cita", body.appointment);
      if (columns.length === 0) throw Object.assign(new TypeError("La cita no contiene campos reconocidos."), { status: 400 });
      const [result] = await connection.execute(
        `INSERT INTO \`cita\` (${columns.map(column => `\`${column}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        values,
      );
      appointmentId = Number((result as { insertId: number }).insertId);
    } else {
      appointmentId = Number(rawId);
      if (!Number.isInteger(appointmentId) || appointmentId <= 0) {
        throw Object.assign(new TypeError("El identificador de la cita no es válido."), { status: 400 });
      }
      const [existing] = await connection.execute<Array<DbRow & { ClienteId: number; Estado: string }>>(
        "SELECT Id, ClienteId, Estado FROM cita WHERE Id = ? FOR UPDATE", [appointmentId],
      );
      if (existing.length === 0) {
        await connection.rollback();
        response.status(404).json({ error: "No se encontró la cita." });
        return;
      }
      previousAppointment = { clientId: Number(existing[0]!.ClienteId), status: String(existing[0]!.Estado) };
      const { columns, values } = await toDbFields("cita", body.appointment, true);
      if (columns.length > 0) {
        await connection.execute(
          `UPDATE \`cita\` SET ${columns.map(column => `\`${column}\` = ?`).join(", ")} WHERE Id = ?`,
          [...values, appointmentId],
        );
      }
      await connection.execute("DELETE FROM cita_servicio WHERE CitaId = ?", [appointmentId]);
    }

    for (const service of body.services) {
      if (!service || typeof service !== "object" || Array.isArray(service)) {
        throw Object.assign(new TypeError("Cada asignación de servicio debe ser un objeto."), { status: 400 });
      }
      const assignment = service as Record<string, unknown>;
      await ensureEmployeeService(connection, parsePrefixedId("usuario", assignment.empleadoId), Number(assignment.servicioId));
      const { columns, values } = await toDbFields("cita_servicio", { ...(service as Record<string, unknown>), citaId: appointmentId });
      await connection.execute(
        `INSERT INTO \`cita_servicio\` (${columns.map(column => `\`${column}\``).join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        values,
      );
    }

    const appointment = body.appointment as Record<string, unknown>;
    const nextClientId = parsePrefixedId("cliente", appointment.clienteId);
    const nextIsAttended = String(appointment.estado ?? "").trim().toLocaleLowerCase("es") === "atendida";
    const wasAttended = previousAppointment?.status.trim().toLocaleLowerCase("es") === "atendida";
    const clientChanged = previousAppointment !== null && previousAppointment.clientId !== nextClientId;
    if (wasAttended && (!nextIsAttended || clientChanged)) {
      await connection.execute(
        "UPDATE cliente SET Visitas = GREATEST(Visitas - 1, 0) WHERE Id = ?",
        [previousAppointment!.clientId],
      );
    }
    if (nextIsAttended && (!wasAttended || clientChanged)) {
      await connection.execute("UPDATE cliente SET Visitas = Visitas + 1 WHERE Id = ?", [nextClientId]);
    }

    const [rows] = await connection.execute<DbRow[]>("SELECT * FROM cita WHERE Id = ?", [appointmentId]);
    await connection.commit();
    response.status(rawId === undefined ? 201 : 200).json(toApiRow("cita", rows[0]!));
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

/** La BD exige una fila en empleado_servicio por cada (empleado, servicio). La app asigna por especialidad,
 *  así que la creamos aquí si la especialidad del empleado coincide con la del servicio. */
async function ensureEmployeeService(connection: PoolConnection, employeeId: number, serviceId: number) {
  const [rows] = await connection.execute<DbRow[]>(
    `SELECT u.Especialidades AS especialidades, s.EspecialidadId AS especialidadId, e.Nombre AS especialidad, s.Nombre AS servicio,
            (SELECT COUNT(*) FROM empleado_servicio es WHERE es.EmpleadoId = u.Id AND es.ServicioId = s.Id) AS asignado
       FROM usuario u
       JOIN servicio s ON s.Id = ?
       LEFT JOIN especialidad e ON e.Id = s.EspecialidadId
      WHERE u.Id = ?`,
    [serviceId, employeeId],
  );
  const row = rows[0];
  if (!row) throw Object.assign(new Error("El empleado o el servicio no existe."), { status: 400 });
  if (Number(row.asignado) > 0) return;
  const [userSpecs] = await connection.execute<Array<DbRow & { EspecialidadId: number; Nombre: string }>>(
    `SELECT e.Id AS EspecialidadId, e.Nombre
       FROM usuario_especialidad ue
       JOIN especialidad e ON e.Id = ue.EspecialidadId
      WHERE ue.UsuarioId = ?`,
    [employeeId],
  );
  const serviceSpecialtyId = row.especialidadId ? Number(row.especialidadId) : null;
  const serviceSpecialty = String(row.especialidad ?? "").toLocaleLowerCase("es");
  const matchesRelation = serviceSpecialtyId !== null
    ? userSpecs.some(spec => Number(spec.EspecialidadId) === serviceSpecialtyId)
    : userSpecs.some(spec => spec.Nombre.toLocaleLowerCase("es") === serviceSpecialty);

  let specialties: string[] = [];
  try {
    const parsed: unknown = typeof row.especialidades === "string" ? JSON.parse(row.especialidades) : row.especialidades;
    if (Array.isArray(parsed)) specialties = parsed.filter((item): item is string => typeof item === "string");
  } catch {
    specialties = [];
  }
  if (!matchesRelation && !specialties.some(item => item.toLocaleLowerCase("es") === serviceSpecialty)) {
    throw Object.assign(new Error(`El empleado no realiza el servicio "${row.servicio}" (su especialidad no coincide).`), { status: 400 });
  }
  await connection.execute("INSERT IGNORE INTO empleado_servicio (EmpleadoId, ServicioId) VALUES (?, ?)", [employeeId, serviceId]);
}

async function isAdministrator(userId: string) {
  const [rows] = await pool.execute<Array<DbRow & { Nombre: string }>>(
    `SELECT r.Nombre
       FROM usuario_rol ur JOIN rol r ON r.Id = ur.RolId
      WHERE ur.UsuarioId = ?`,
    [Number(userId)],
  );
  return rows.some(row => row.Nombre.trim().toLocaleLowerCase("es") === "administrador");
}

const entityReadPermissions: Partial<Record<EntityName, string[]>> = {
  usuario: ["Ver usuarios", "Ver empleados", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  usuario_rol: ["Ver usuarios", "Ver roles", "Ver empleados", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  rol: ["Ver usuarios", "Ver roles", "Ver empleados", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  permiso: ["Ver roles"],
  rol_permiso: ["Ver roles"],
  especialidad: ["Ver servicios", "Ver empleados", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  usuario_especialidad: ["Ver servicios", "Ver empleados", "Ver usuarios", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  empleado_servicio: ["Ver servicios", "Ver empleados", "Ver citas", "Ver disponibilidad", "Ver ventas"],
  cliente: ["Ver clientes", "Ver citas", "Ver ventas"],
  servicio: ["Ver servicios", "Ver citas", "Ver ventas"],
  cita: ["Ver citas", "Ver ventas"],
  cita_servicio: ["Ver citas", "Ver ventas", "Ver disponibilidad"],
  horario_empleado: ["Ver disponibilidad", "Ver citas"],
  pago: ["Ver ventas"],
  detalle_pago: ["Ver ventas"],
  metodo_pago: ["Ver ventas"],
};

async function canReadEntity(userId: string, entity: EntityName) {
  const required = entityReadPermissions[entity] ?? [];
  if (required.length === 0) return false;
  const [rows] = await pool.execute<Array<DbRow & { Nombre: string }>>(
    `SELECT DISTINCT p.Nombre
       FROM usuario_rol ur
       JOIN rol r ON r.Id = ur.RolId AND r.Activo = 1
       JOIN rol_permiso rp ON rp.RolId = r.Id
       JOIN permiso p ON p.Id = rp.PermisoId
      WHERE ur.UsuarioId = ?`,
    [Number(userId)],
  );
  const granted = new Set(rows.map(row => row.Nombre));
  return required.some(permission => granted.has(permission));
}

function requireAdmin(request: AuthRequest, response: Response, next: NextFunction) {
  void isAdministrator(request.authUser!.id)
    .then(isAdmin => {
      if (!isAdmin) {
        response.status(403).json({ error: "Se requiere el rol Administrador." });
        return;
      }
      next();
    })
    .catch(next);
}

async function getSafeUser(userId: string) {
  const [rows] = await pool.execute<DbRow[]>("SELECT * FROM usuario WHERE Id = ? LIMIT 1", [Number(userId)]);
  return rows[0] ? toApiRow("usuario", rows[0]) : null;
}

async function sessionForUser(userId: string) {
  const account = await getSafeUser(userId);
  if (!account || !account.activo) return null;
  const [roleRows] = await pool.execute<Array<DbRow & { Nombre: string }>>(
    `SELECT r.Nombre
       FROM usuario_rol ur JOIN rol r ON r.Id = ur.RolId
      WHERE ur.UsuarioId = ? AND r.Activo = 1`,
    [Number(userId)],
  );
  const roles = roleRows.map(row => row.Nombre);
  if (roles.length === 0) return null;
  const [permissionRows] = await pool.execute<Array<DbRow & { Nombre: string }>>(
    `SELECT DISTINCT p.Nombre
       FROM usuario_rol ur
       JOIN rol_permiso rp ON rp.RolId = ur.RolId
       JOIN permiso p ON p.Id = rp.PermisoId
      WHERE ur.UsuarioId = ?`,
    [Number(userId)],
  );
  return {
    id: account.id,
    doc: account.doc,
    name: [account.primerNombre, account.segundoNombre, account.primerApellido, account.segundoApellido].filter(Boolean).join(" "),
    email: account.email,
    phone: account.telefono,
    role: roles.find(role => role.toLocaleLowerCase("es") === "administrador") ?? roles[0],
    roles,
    modules: account.modules,
    permissions: permissionRows.map(permission => permission.Nombre),
  };
}

async function toDbFields(entity: EntityName, value: unknown, ignoreKeys = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Object.assign(new TypeError("El cuerpo debe ser un objeto JSON."), { status: 400 });
  }
  const definition = getEntityDefinition(entity);
  if (!definition) throw Object.assign(new TypeError("La entidad requiere una operación especial."), { status: 400 });
  const record = value as Record<string, unknown>;
  const columns: string[] = [];
  const values: SqlValue[] = [];
  for (const [field, column] of Object.entries(definition.fields)) {
    if (!(field in record) || (ignoreKeys && definition.keys.includes(field))) continue;
    const item = record[field];
    if (field === definition.secretField) {
      if (typeof item !== "string") throw Object.assign(new TypeError("La contraseña debe ser texto."), { status: 400 });
      if (item.length > 0) {
        columns.push(column);
        values.push(await bcrypt.hash(item, 12));
      }
      continue;
    }
    if (definition.jsonFields?.includes(field)) {
      if (!Array.isArray(item)) throw Object.assign(new TypeError(`${field} debe ser una lista.`), { status: 400 });
      columns.push(column);
      values.push(JSON.stringify(item));
      continue;
    }
    columns.push(column);
    values.push(normalizeDbId(entity, field, item) as SqlValue);
  }
  return { columns, values };
}

function toApiRow(entity: EntityName, row: Record<string, unknown>) {
  const definition = getEntityDefinition(entity);
  if (!definition) return row;
  const result: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(definition.fields)) {
    if (field === definition.secretField) {
      result[field] = "";
      continue;
    }
    const value = row[column];
    let parsed = definition.jsonFields?.includes(field) && typeof value === "string"
      ? JSON.parse(value) as unknown
      : value;
    if (field === "id" && (entity === "usuario" || entity === "cliente")) parsed = formatPrefixedId(entity, Number(value));
    else if (["clienteId", "empleadoId", "usuarioId"].includes(field) && typeof value === "number") {
      parsed = formatPrefixedId(field === "clienteId" ? "cliente" : "usuario", value);
    }
    if (field === "activo" || field === "active") parsed = Boolean(parsed);
    result[field] = parsed;
  }
  return result;
}

function normalizeDbId(entity: EntityName, field: string, value: unknown) {
  if (value === null || typeof value === "boolean" || value instanceof Date || Buffer.isBuffer(value) || value instanceof Uint8Array) return value;
  if (entity === "usuario" && field === "id") return parsePrefixedId("usuario", value);
  if (entity === "cliente" && field === "id") return parsePrefixedId("cliente", value);
  if ((field === "clienteId") && typeof value === "string") return parsePrefixedId("cliente", value);
  if ((field === "empleadoId" || field === "usuarioId") && typeof value === "string") return parsePrefixedId("usuario", value);
  const definition = getEntityDefinition(entity);
  if (definition?.numericKeys?.includes(field)) {
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0) throw Object.assign(new TypeError(`${field} debe ser un identificador numérico válido.`), { status: 400 });
    return number;
  }
  if (typeof value !== "string" && typeof value !== "number") {
    throw Object.assign(new TypeError(`${field} contiene un tipo de dato no permitido.`), { status: 400 });
  }
  return value;
}

function parsePrefixedId(entity: "usuario" | "cliente", value: unknown) {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== "string") throw Object.assign(new TypeError("El identificador no es válido."), { status: 400 });
  const prefix = entity === "usuario" ? "U-" : "CL-";
  const raw = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw Object.assign(new TypeError("El identificador no es válido."), { status: 400 });
  return id;
}

function formatPrefixedId(entity: "usuario" | "cliente", value: number) {
  return `${entity === "usuario" ? "U-" : "CL-"}${String(value).padStart(3, "0")}`;
}

async function administratorId() {
  const [rows] = await pool.execute<Array<DbRow & { Id: number }>>(
    `SELECT u.Id
       FROM usuario u
       JOIN usuario_rol ur ON ur.UsuarioId = u.Id
       JOIN rol r ON r.Id = ur.RolId
      WHERE LOWER(r.Nombre) = 'administrador'
      ORDER BY u.Id
      LIMIT 1`,
  );
  if (!rows[0]) throw new Error("No existe una cuenta Administrador para almacenar la configuración.");
  return rows[0].Id;
}

async function appendAccessLog(userId: number | null, email: string, event: string, status: string) {
  const targetId = userId ?? await administratorId();
  const [rows] = await pool.execute<Array<DbRow & { HistorialAcceso: string | null; Email: string }>>(
    "SELECT HistorialAcceso, Email FROM usuario WHERE Id = ?",
    [targetId],
  );
  const previous = readJsonArray(rows[0]?.HistorialAcceso);
  const entry = {
    id: `L-${Date.now()}`,
    user: rows[0]?.Email === email ? email : "Intento de acceso",
    email,
    event,
    device: "",
    location: "",
    time: new Date().toISOString(),
    status,
  };
  await pool.execute("UPDATE usuario SET HistorialAcceso = ? WHERE Id = ?", [JSON.stringify([entry, ...previous].slice(0, 500)), targetId]);
}

function readJsonArray(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  if (typeof value !== "string" || !value) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new TypeError("El valor JSON guardado debe ser una lista.");
  return parsed as Array<Record<string, unknown>>;
}

function readJsonObject(value: unknown): Record<string, any> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== "string" || !value) return {};
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError("El valor JSON guardado debe ser un objeto.");
  return parsed as Record<string, any>;
}
