export type EntityName =
  | "usuario"
  | "cliente"
  | "servicio"
  | "cita"
  | "cita_servicio"
  | "horario_empleado"
  | "pago"
  | "detalle_pago"
  | "metodo_pago"
  | "rol"
  | "permiso"
  | "rol_permiso"
  | "usuario_rol"
  | "empleado_servicio"
  | "especialidad"
  | "usuario_especialidad";

type EntityDefinition = {
  table: string;
  fields: Record<string, string>;
  keys: string[];
  numericKeys?: string[];
  jsonFields?: string[];
  secretField?: string;
};

export const entities: Partial<Record<EntityName, EntityDefinition>> = {
  usuario: {
    table: "usuario",
    fields: {
      id: "Id",
      primerNombre: "PrimerNombre",
      segundoNombre: "SegundoNombre",
      primerApellido: "PrimerApellido",
      segundoApellido: "SegundoApellido",
      telefono: "Telefono",
      email: "Email",
      password: "Password",
      activo: "Activo",
      fechaRegistro: "FechaRegistro",
      doc: "Documento",
      modules: "Modules",
      position: "Cargo",
      specialties: "Especialidades",
      hiredAt: "FechaIngreso",
      notes: "Notas",
      lastLogin: "UltimoAcceso",
    },
    keys: ["id"],
    numericKeys: ["id"],
    jsonFields: ["modules", "specialties"],
    secretField: "password",
  },
  cliente: {
    table: "cliente",
    fields: {
      id: "Id",
      primerNombre: "PrimerNombre",
      segundoNombre: "SegundoNombre",
      primerApellido: "PrimerApellido",
      segundoApellido: "SegundoApellido",
      telefono: "Telefono",
      email: "Email",
      activo: "Activo",
      fechaRegistro: "FechaRegistro",
      doc: "Documento",
      notes: "Notas",
      visits: "Visitas",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  servicio: {
    table: "servicio",
    fields: {
      id: "Id",
      nombre: "Nombre",
      precio: "Precio",
      duracionEstimada: "DuracionEstimada",
      activo: "Activo",
      fechaCreacion: "FechaCreacion",
      fechaActualizacion: "FechaActualizacion",
      desc: "Descripcion",
      especialidadId: "EspecialidadId",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  cita: {
    table: "cita",
    fields: {
      id: "Id",
      clienteId: "ClienteId",
      fechaCreacion: "FechaCreacion",
      fechaHoraInicio: "FechaHoraInicio",
      estado: "Estado",
      observaciones: "Observaciones",
      paymentStatus: "EstadoPago",
      paidAmount: "MontoPagado",
      arrivalAt: "FechaHoraLlegada",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  cita_servicio: {
    table: "cita_servicio",
    fields: {
      id: "Id",
      citaId: "CitaId",
      servicioId: "ServicioId",
      empleadoId: "EmpleadoId",
      inicioPlanificado: "InicioPlanificado",
      finPlanificado: "FinPlanificado",
      duracionAplicada: "DuracionAplicada",
      precioAplicado: "PrecioAplicado",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  horario_empleado: {
    table: "horario_empleado",
    fields: {
      id: "Id",
      empleadoId: "EmpleadoId",
      diaSemana: "DiaSemana",
      horarioInicio: "HoraInicio",
      horarioFin: "HoraFin",
      activo: "Activo",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  pago: {
    table: "pago",
    fields: {
      id: "Id",
      citaId: "CitaId",
      fecha: "Fecha",
      montoTotal: "MontoTotal",
      discount: "Descuento",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  detalle_pago: {
    table: "detalle_pago",
    fields: {
      id: "Id",
      pagoId: "PagoId",
      metodoPagoId: "MetodoPagoId",
      monto: "Monto",
      abono: "Abono",
      saldoDeber: "SaldoDeber",
    },
    keys: ["id"],
    numericKeys: ["id"],
  },
  metodo_pago: {
    table: "metodo_pago",
    fields: { id: "Id", nombre: "Nombre" },
    keys: ["id"],
    numericKeys: ["id"],
  },
  rol: {
    table: "rol",
    fields: { id: "Id", nombre: "Nombre", desc: "Descripcion", active: "Activo" },
    keys: ["id"],
    numericKeys: ["id"],
  },
  permiso: {
    table: "permiso",
    fields: { id: "Id", modulo: "Modulo", accion: "Accion", nombre: "Nombre" },
    keys: ["id"],
    numericKeys: ["id"],
  },
  rol_permiso: {
    table: "rol_permiso",
    fields: { rolId: "RolId", permisoId: "PermisoId" },
    keys: ["rolId", "permisoId"],
    numericKeys: ["rolId", "permisoId"],
  },
  usuario_rol: {
    table: "usuario_rol",
    fields: { usuarioId: "UsuarioId", rolId: "RolId" },
    keys: ["usuarioId", "rolId"],
    numericKeys: ["rolId"],
  },
  empleado_servicio: {
    table: "empleado_servicio",
    fields: { empleadoId: "EmpleadoId", servicioId: "ServicioId" },
    keys: ["empleadoId", "servicioId"],
    numericKeys: ["empleadoId", "servicioId"],
  },
  especialidad: {
    table: "especialidad",
    fields: { id: "Id", nombre: "Nombre", activo: "Activo" },
    keys: ["id"],
    numericKeys: ["id"],
  },
  usuario_especialidad: {
    table: "usuario_especialidad",
    fields: { usuarioId: "UsuarioId", especialidadId: "EspecialidadId" },
    keys: ["usuarioId", "especialidadId"],
    numericKeys: ["especialidadId"],
  },
};

export function isEntityName(value: string): value is EntityName {
  return Object.prototype.hasOwnProperty.call(entities, value);
}

export function isPhysicalEntityName(value: EntityName) {
  return entities[value] !== undefined;
}

export function getEntityDefinition(value: EntityName) {
  return entities[value];
}
