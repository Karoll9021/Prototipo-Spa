import { ApiError, apiLogin, apiLogout, apiSession } from "./apiClient";
import { initializeUserDirectory, type UserAccount } from "./userDirectory";

export const EMPLOYEE_MODULES = [
  { key: "services-catalogo", label: "Catálogo de Servicios", description: "Consulta los servicios disponibles." },
  { key: "services-agenda", label: "Agenda / Horarios", description: "Consulta la agenda y disponibilidad." },
  { key: "services-citas", label: "Gestión de Citas", description: "Consulta y gestiona las citas asignadas." },
  { key: "ventas-clientes", label: "Clientes", description: "Consulta la información de clientes." },
  { key: "ventas-ventas", label: "Registro de Ventas", description: "Consulta y registra atenciones." },
] as const;

export type EmployeeModuleKey = typeof EMPLOYEE_MODULES[number]["key"];

export const EMPLOYEE_MODULE_PERMISSIONS: Record<EmployeeModuleKey, string> = {
  "services-catalogo": "Ver servicios",
  "services-agenda": "Ver disponibilidad",
  "services-citas": "Ver citas",
  "ventas-clientes": "Ver clientes",
  "ventas-ventas": "Ver ventas",
};

export function hasEmployeeModulePermission(session: UserSession, key: EmployeeModuleKey) {
  return session.permissions.includes(EMPLOYEE_MODULE_PERMISSIONS[key]);
}
export type UserSession = {
  id: string;
  doc: string;
  name: string;
  email: string;
  phone: string;
  role: string;
  roles?: string[];
  modules: string[];
  permissions: string[];
};

export async function restoreActiveSession(): Promise<UserSession | null> {
  try {
    const response = await apiSession();
    if (isAdminSession(response.user)) await initializeUserDirectory();
    return response.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function authenticateUser(email: string, password: string): Promise<UserSession | null> {
  try {
    const response = await apiLogin(email, password);
    if (isAdminSession(response.user)) await initializeUserDirectory();
    return response.user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function logoutUser() {
  return apiLogout();
}

export function isAdminSession(session: UserSession) {
  return session.role.toLocaleLowerCase("es") === "administrador";
}

export function isEmployeeSession(session: UserSession) {
  const normalized = session.role.trim().toLocaleLowerCase("es");
  return normalized === "empleado" || normalized === "empleada";
}

export function isEmployeeAccount(user: Pick<UserAccount, "roles">) {
  return user.roles.some(role => ["empleado", "empleada"].includes(role.trim().toLocaleLowerCase("es")));
}
