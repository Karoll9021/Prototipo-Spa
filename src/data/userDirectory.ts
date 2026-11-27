import { apiCreate, apiDelete, apiList, apiUpdate } from "./apiClient";
import {
  joinFullName,
  splitFullName,
  toDatabaseDateTime,
  type EspecialidadRow,
  type RolRow,
  type UsuarioEspecialidadRow,
  type UsuarioRolRow,
  type UsuarioRow,
} from "./prototypeDatabase";

export type UserAccount = {
  id: string;
  name: string;
  primerNombre: string;
  segundoNombre: string;
  primerApellido: string;
  segundoApellido: string;
  doc: string;
  email: string;
  phone: string;
  password: string;
  roles: string[];
  modules: string[];
  position?: string;
  specialties?: string[];
  hiredAt?: string;
  notes?: string;
  active: boolean;
  lastLogin: string;
  createdAt: string;
};

type UserApiRow = UsuarioRow & {
  doc: string;
  modules: string[];
  position: string | null;
  specialties: string[];
  hiredAt: string | null;
  notes: string | null;
  lastLogin: string | null;
};

let cachedDirectory: UserAccount[] = [];

function normalizeKey(value: string) {
  return value.trim().toLocaleLowerCase("es");
}

function uniqueNames(values: string[]) {
  const unique = new Map<string, string>();
  for (const value of values) {
    const name = value.trim();
    const key = normalizeKey(name);
    if (name) unique.set(key, unique.get(key) ?? name);
  }
  return [...unique.values()];
}

export function readUserDirectory(): UserAccount[] {
  return cachedDirectory;
}

export async function initializeUserDirectory() {
  return loadUserDirectory();
}

export async function loadUserDirectory(): Promise<UserAccount[]> {
  const [users, roles, userRoles, specialties, userSpecialties] = await Promise.all([
    apiList<UserApiRow>("usuario"),
    apiList<RolRow>("rol"),
    apiList<UsuarioRolRow>("usuario_rol"),
    apiList<EspecialidadRow>("especialidad"),
    apiList<UsuarioEspecialidadRow>("usuario_especialidad"),
  ]);
  const roleNames = new Map(roles.map(role => [role.id, role.nombre]));
  const specialtyNames = new Map(specialties.map(specialty => [specialty.id, specialty.nombre]));
  cachedDirectory = users.map(user => {
    const linkedSpecialties = uniqueNames(userSpecialties
      .filter(link => link.usuarioId === user.id)
      .map(link => specialtyNames.get(link.especialidadId))
      .filter((name): name is string => Boolean(name)));
    const fallbackSpecialties = Array.isArray(user.specialties) ? uniqueNames(user.specialties) : [];
    return {
      id: user.id,
      name: joinFullName(user),
      primerNombre: user.primerNombre ?? "",
      segundoNombre: user.segundoNombre ?? "",
      primerApellido: user.primerApellido ?? "",
      segundoApellido: user.segundoApellido ?? "",
      doc: user.doc,
      email: user.email,
      phone: user.telefono,
      password: "",
      modules: Array.isArray(user.modules) ? user.modules : [],
      position: user.position ?? undefined,
      specialties: linkedSpecialties.length > 0 ? linkedSpecialties : fallbackSpecialties,
      hiredAt: user.hiredAt ?? undefined,
      notes: user.notes ?? undefined,
      roles: uniqueNames(userRoles
        .filter(link => link.usuarioId === user.id)
        .map(link => roleNames.get(link.rolId))
        .filter((name): name is string => Boolean(name))),
      active: user.activo,
      lastLogin: user.lastLogin ?? "—",
      createdAt: user.fechaRegistro,
    };
  });
  return cachedDirectory;
}

export async function saveUserDirectory(users: UserAccount[]) {
  const [existingUsers, existingRoles, existingLinks, existingSpecialties, existingSpecialtyLinks] = await Promise.all([
    apiList<UserApiRow>("usuario"),
    apiList<RolRow>("rol"),
    apiList<UsuarioRolRow>("usuario_rol"),
    apiList<EspecialidadRow>("especialidad"),
    apiList<UsuarioEspecialidadRow>("usuario_especialidad"),
  ]);
  const usersById = new Map(existingUsers.map(user => [user.id, user]));
  const rolesByKey = new Map(existingRoles.map(role => [normalizeKey(role.nombre), role]));
  const specialtiesByKey = new Map(existingSpecialties.map(specialty => [normalizeKey(specialty.nombre), specialty]));

  for (const roleName of uniqueNames(users.flatMap(user => user.roles))) {
    const key = normalizeKey(roleName);
    if (!rolesByKey.has(key)) {
      const created = await apiCreate<Omit<RolRow, "id">, RolRow>("rol", { nombre: roleName });
      rolesByKey.set(key, created);
    }
  }

  for (const specialtyName of uniqueNames(users.flatMap(user => user.specialties ?? []))) {
    const key = normalizeKey(specialtyName);
    if (!specialtiesByKey.has(key)) {
      const created = await apiCreate<Omit<EspecialidadRow, "id">, EspecialidadRow>("especialidad", { nombre: specialtyName, activo: true });
      specialtiesByKey.set(key, created);
    }
  }

  const savedIds = new Set(users.map(user => user.id));
  for (const user of users) {
    const existing = usersById.get(user.id);
    const fallback = splitFullName(user.name);
    const nameParts = {
      primerNombre: user.primerNombre ?? fallback.primerNombre,
      segundoNombre: user.segundoNombre ?? fallback.segundoNombre,
      primerApellido: user.primerApellido ?? fallback.primerApellido,
      segundoApellido: user.segundoApellido ?? fallback.segundoApellido,
    };
    const row = {
      id: user.id,
      ...nameParts,
      telefono: user.phone,
      email: user.email,
      ...(user.password ? { password: user.password } : {}),
      activo: user.active,
      fechaRegistro: existing?.fechaRegistro ?? toDatabaseDateTime(user.createdAt),
      doc: user.doc,
      modules: user.modules,
      position: user.position ?? null,
      specialties: user.specialties ?? [],
      hiredAt: user.hiredAt || null,
      notes: user.notes ?? null,
      lastLogin: existing?.lastLogin ?? null,
    };

    if (existing) {
      await apiUpdate("usuario", user.id, row);
    } else {
      await apiCreate("usuario", row);
    }

    const desiredRoleIds = new Set(uniqueNames(user.roles)
      .map(roleName => rolesByKey.get(normalizeKey(roleName))?.id)
      .filter((id): id is number => id !== undefined));
    for (const link of existingLinks.filter(item => item.usuarioId === user.id)) {
      if (!desiredRoleIds.has(link.rolId)) await apiDelete("usuario_rol", user.id, link.rolId);
    }
    const existingRoleIds = new Set(existingLinks.filter(item => item.usuarioId === user.id).map(item => item.rolId));
    for (const roleId of desiredRoleIds) {
      if (!existingRoleIds.has(roleId)) await apiCreate("usuario_rol", { usuarioId: user.id, rolId: roleId });
    }

    const desiredSpecialtyIds = new Set(uniqueNames(user.specialties ?? [])
      .map(specialtyName => specialtiesByKey.get(normalizeKey(specialtyName))?.id)
      .filter((id): id is number => id !== undefined));
    for (const link of existingSpecialtyLinks.filter(item => item.usuarioId === user.id)) {
      if (!desiredSpecialtyIds.has(link.especialidadId)) await apiDelete("usuario_especialidad", user.id, link.especialidadId);
    }
    const existingSpecialtyIds = new Set(existingSpecialtyLinks.filter(item => item.usuarioId === user.id).map(item => item.especialidadId));
    for (const especialidadId of desiredSpecialtyIds) {
      if (!existingSpecialtyIds.has(especialidadId)) await apiCreate("usuario_especialidad", { usuarioId: user.id, especialidadId });
    }
  }

  for (const existing of existingUsers) {
    if (!savedIds.has(existing.id)) {
      for (const link of existingLinks.filter(item => item.usuarioId === existing.id)) {
        await apiDelete("usuario_rol", link.usuarioId, link.rolId);
      }
      for (const link of existingSpecialtyLinks.filter(item => item.usuarioId === existing.id)) {
        await apiDelete("usuario_especialidad", link.usuarioId, link.especialidadId);
      }
      await apiDelete("usuario", existing.id);
    }
  }
  cachedDirectory = users;
  return cachedDirectory;
}
