import type { PrototypeTables } from "./prototypeDatabase";
import type { UserSession } from "./auth";

type EntityName = keyof PrototypeTables;

const API_URL = import.meta.env.VITE_API_URL?.replace(/\/+$/, "") || "http://localhost:3001/api";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    let message = `La API respondió con error (${response.status}).`;
    try {
      const payload = await response.json() as { error?: unknown };
      if (typeof payload.error === "string") message = payload.error;
    } catch {
      // The response may be empty or non-JSON.
    }
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function apiList<T>(entity: EntityName) {
  return request<T[]>(`/${entity}`);
}

export function apiGet<T>(entity: EntityName, key: string | number, secondaryKey?: string | number) {
  const suffix = secondaryKey === undefined
    ? `/${encodeURIComponent(String(key))}`
    : `/${encodeURIComponent(String(key))}/${encodeURIComponent(String(secondaryKey))}`;
  return request<T>(`/${entity}${suffix}`);
}

export function apiCreate<T, R = T>(entity: EntityName, row: T) {
  return request<R>(`/${entity}`, { method: "POST", body: JSON.stringify(row) });
}

export function apiUpdate<T, R = T>(entity: EntityName, key: string | number, row: Partial<T>, secondaryKey?: string | number) {
  const suffix = secondaryKey === undefined
    ? `/${encodeURIComponent(String(key))}`
    : `/${encodeURIComponent(String(key))}/${encodeURIComponent(String(secondaryKey))}`;
  return request<R>(`/${entity}${suffix}`, { method: "PATCH", body: JSON.stringify(row) });
}

export function apiDelete(entity: EntityName, key: string | number, secondaryKey?: string | number) {
  const suffix = secondaryKey === undefined
    ? `/${encodeURIComponent(String(key))}`
    : `/${encodeURIComponent(String(key))}/${encodeURIComponent(String(secondaryKey))}`;
  return request<void>(`/${entity}${suffix}`, { method: "DELETE" });
}

export function apiLogin(email: string, password: string) {
  return request<{ user: UserSession }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function apiSession() {
  return request<{ user: UserSession }>("/auth/session");
}

export function apiLogout() {
  return request<void>("/auth/logout", { method: "POST" });
}

export function apiMe<T>() {
  return request<T>("/me");
}

export function apiUpdateMe<T>(changes: Partial<T>) {
  return request<T>("/me", { method: "PATCH", body: JSON.stringify(changes) });
}

export function apiMeAppointments<T>() {
  return request<T[]>("/me/appointments");
}

export function apiMeSchedules<T>() {
  return request<T[]>("/me/schedules");
}

export function apiMeServices<T>() {
  return request<T[]>("/me/services");
}

export function apiSaveBooking(
  appointment: Partial<PrototypeTables["cita"][number]>,
  services: Omit<PrototypeTables["cita_servicio"][number], "id" | "citaId">[],
  id?: number,
) {
  const path = id === undefined ? "/citas/booking" : `/citas/booking/${id}`;
  return request<PrototypeTables["cita"][number]>(path, {
    method: id === undefined ? "POST" : "PUT",
    body: JSON.stringify({ appointment, services }),
  });
}

export function apiDashboard<T>(period: "Día" | "Semana" | "Mes") {
  return request<T>(`/dashboard?period=${encodeURIComponent(period)}`);
}

export function apiAccessConfig<T>(key: string) {
  return request<T | null>(`/configuracion_sistema/${encodeURIComponent(key)}`);
}

export function apiSaveAccessConfig(key: string, value: unknown) {
  return request<void>(`/configuracion_sistema/${encodeURIComponent(key)}`, {
    method: "PUT",
    body: JSON.stringify(value),
  });
}

export function apiMeAccessLog<T>() {
  return request<T[]>("/me/access-log");
}
