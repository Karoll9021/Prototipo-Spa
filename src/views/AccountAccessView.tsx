import { useEffect, useState } from "react";
import { Banner, useToast } from "../components/feedback";
import { Avatar, Badge, Card, FormRow, Input, PageHeader, PrimaryBtn, Td, Th } from "../components/ui";
import { apiMe, apiMeAccessLog, apiUpdateMe } from "../data/apiClient";
import type { UserSession } from "../data/auth";
import { joinFullName } from "../data/prototypeDatabase";

type OwnAccount = {
  id: string;
  primerNombre: string;
  segundoNombre: string;
  primerApellido: string;
  segundoApellido: string;
  telefono: string;
  email: string;
  activo: boolean;
  fechaRegistro: string;
  lastLogin: string | null;
};

type AccessLog = {
  id: string;
  user: string;
  email: string;
  event: string;
  device: string;
  location: string;
  time: string;
  status: string;
};

function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  if (Number.isNaN(Date.parse(value))) return value;
  return new Date(value).toLocaleString("es-CO");
}

export default function AccountAccessView({
  session,
  onSessionChange,
}: {
  session: UserSession;
  onSessionChange: (session: UserSession) => void;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<"account" | "history">("account");
  const [account, setAccount] = useState<OwnAccount | null>(null);
  const [logs, setLogs] = useState<AccessLog[]>([]);
  const [form, setForm] = useState({
    primerNombre: "",
    segundoNombre: "",
    primerApellido: "",
    segundoApellido: "",
    email: session.email,
    phone: session.phone,
  });
  const [passwords, setPasswords] = useState({ current: "", next: "", confirm: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      apiMe<OwnAccount>(),
      apiMeAccessLog<AccessLog>(),
    ]).then(([loadedAccount, accessLogs]) => {
      if (!active) return;
      setAccount(loadedAccount);
      setLogs(accessLogs);
      setForm({
        primerNombre: loadedAccount.primerNombre ?? "",
        segundoNombre: loadedAccount.segundoNombre ?? "",
        primerApellido: loadedAccount.primerApellido ?? "",
        segundoApellido: loadedAccount.segundoApellido ?? "",
        email: loadedAccount.email,
        phone: loadedAccount.telefono ?? "",
      });
    }).catch(loadError => {
      console.error("No se pudo cargar la gestión de acceso de la cuenta.", loadError);
      if (active) setError(loadError instanceof Error ? loadError.message : "No se pudo cargar la información de tu cuenta.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [session.id]);

  const updateForm = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }));
  const updatePasswords = (key: keyof typeof passwords) => (value: string) => setPasswords(current => ({ ...current, [key]: value }));

  const save = async () => {
    if (loading || saving) return;
    const primerNombre = form.primerNombre.trim();
    const primerApellido = form.primerApellido.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();

    if (!primerNombre || !primerApellido || !/\S+@\S+\.\S+/.test(email)) {
      toast.show("error", "Ingresa primer nombre, primer apellido y un correo electrónico válido");
      return;
    }

    const wantsPasswordChange = Boolean(passwords.current || passwords.next || passwords.confirm);
    if (wantsPasswordChange) {
      if (!passwords.current) {
        toast.show("error", "Ingresa tu contraseña actual para cambiarla");
        return;
      }
      if (passwords.next.length < 6) {
        toast.show("error", "La nueva contraseña debe tener al menos 6 caracteres");
        return;
      }
      if (passwords.next !== passwords.confirm) {
        toast.show("error", "La confirmación de la nueva contraseña no coincide");
        return;
      }
    }

    setSaving(true);
    try {
      const updated = await apiUpdateMe<OwnAccount>({
        primerNombre,
        segundoNombre: form.segundoNombre.trim(),
        primerApellido,
        segundoApellido: form.segundoApellido.trim(),
        email,
        telefono: phone,
        ...(wantsPasswordChange ? { currentPassword: passwords.current, password: passwords.next } : {}),
      });
      setAccount(updated);
      onSessionChange({
        ...session,
        name: joinFullName(updated) || session.name,
        email: updated.email,
        phone: updated.telefono ?? phone,
      });
      setPasswords({ current: "", next: "", confirm: "" });
      toast.show("success", wantsPasswordChange ? "Credenciales y acceso actualizados" : "Datos de acceso actualizados");
    } catch (saveError) {
      console.error("No se pudieron actualizar los datos de acceso.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudieron guardar los cambios");
    } finally {
      setSaving(false);
    }
  };

  const tabButton = (key: typeof tab, label: string) => (
    <button
      key={key}
      type="button"
      onClick={() => setTab(key)}
      style={{
        border: "none",
        borderBottom: tab === key ? "2px solid #B8405E" : "2px solid transparent",
        background: "transparent",
        color: tab === key ? "#B8405E" : "#71717A",
        padding: "12px 4px",
        fontSize: "13px",
        fontWeight: tab === key ? 600 : 500,
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  const displayName = joinFullName(form) || session.name;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Gestión de Acceso" desc="Administra los datos de ingreso, contraseña e historial de acceso de tu cuenta." />
      {error && <Banner kind="error">{error}</Banner>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "14px" }}>
        {[
          { label: "Rol asignado", value: (session.roles?.length ? session.roles.join(", ") : session.role) },
          { label: "Fecha de registro", value: formatDateTime(account?.fechaRegistro) },
          { label: "Último acceso", value: formatDateTime(account?.lastLogin) },
          { label: "Estado de cuenta", value: account ? (account.activo ? "Activo" : "Inactivo") : "Activo" },
        ].map(metric => (
          <Card key={metric.label} style={{ padding: "16px 18px" }}>
            <div style={{ fontSize: "11px", color: "#71717A" }}>{metric.label}</div>
            <div style={{ fontSize: "15px", fontWeight: 700, color: "#221F20", marginTop: "6px" }}>{metric.value}</div>
          </Card>
        ))}
      </div>

      <Card>
        <div style={{ display: "flex", alignItems: "center", gap: "22px", borderBottom: "1px solid #E4E4E7", padding: "0 20px", overflowX: "auto" }}>
          {tabButton("account", "Mi cuenta y contraseña")}
          {tabButton("history", "Historial de acceso")}
        </div>

        {tab === "account" && (
          <div style={{ padding: "24px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "14px", paddingBottom: "20px", borderBottom: "1px solid #E4E4E7", marginBottom: "20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <Avatar name={displayName} size={52} />
                <div>
                  <div style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "16px", fontWeight: 700, color: "#221F20" }}>{displayName}</div>
                  <div style={{ fontSize: "12px", color: "#71717A", marginTop: "3px" }}>{form.email || session.email}</div>
                </div>
              </div>
              <Badge label={account ? (account.activo ? "Activo" : "Inactivo") : "Activo"} />
            </div>

            {loading ? (
              <p style={{ fontSize: "13px", color: "#71717A" }}>Cargando información de tu cuenta...</p>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
                  <FormRow label="Primer nombre" required>
                    <Input value={form.primerNombre} onChange={updateForm("primerNombre")} placeholder="Primer nombre" />
                  </FormRow>
                  <FormRow label="Segundo nombre">
                    <Input value={form.segundoNombre} onChange={updateForm("segundoNombre")} placeholder="Segundo nombre" />
                  </FormRow>
                  <FormRow label="Primer apellido" required>
                    <Input value={form.primerApellido} onChange={updateForm("primerApellido")} placeholder="Primer apellido" />
                  </FormRow>
                  <FormRow label="Segundo apellido">
                    <Input value={form.segundoApellido} onChange={updateForm("segundoApellido")} placeholder="Segundo apellido" />
                  </FormRow>
                  <FormRow label="Teléfono">
                    <Input type="tel" value={form.phone} onChange={updateForm("phone")} placeholder="3000000000" />
                  </FormRow>
                  <FormRow label="Correo electrónico de acceso" required>
                    <Input type="email" value={form.email} onChange={updateForm("email")} placeholder="correo@ekoplus.co" />
                  </FormRow>
                </div>

                <div style={{ marginTop: "22px", paddingTop: "18px", borderTop: "1px solid #E4E4E7" }}>
                  <h2 style={{ fontSize: "13px", fontWeight: 700, color: "#221F20", marginBottom: "4px" }}>Cambiar contraseña (opcional)</h2>
                  <p style={{ fontSize: "12px", color: "#71717A", marginBottom: "14px" }}>Para actualizar tu contraseña debes confirmar tu contraseña actual.</p>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px" }}>
                    <FormRow label="Contraseña actual">
                      <Input type="password" value={passwords.current} onChange={updatePasswords("current")} placeholder="••••••••" />
                    </FormRow>
                    <FormRow label="Nueva contraseña">
                      <Input type="password" value={passwords.next} onChange={updatePasswords("next")} placeholder="Mínimo 6 caracteres" />
                    </FormRow>
                    <FormRow label="Confirmar contraseña">
                      <Input type="password" value={passwords.confirm} onChange={updatePasswords("confirm")} placeholder="••••••••" />
                    </FormRow>
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "22px" }}>
                  <PrimaryBtn onClick={save}>{saving ? "Guardando..." : "Guardar cambios"}</PrimaryBtn>
                </div>
              </>
            )}
          </div>
        )}

        {tab === "history" && (
          <div style={{ padding: "20px" }}>
            <div style={{ marginBottom: "16px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 600, color: "#221F20" }}>Actividad reciente de mi cuenta</h2>
              <p style={{ fontSize: "12px", color: "#71717A", marginTop: "4px" }}>Registro de inicios e intentos de acceso asociados únicamente a tu usuario.</p>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <Th>Evento</Th>
                    <Th>Correo</Th>
                    <Th>Fecha</Th>
                    <Th>Resultado</Th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map(log => (
                    <tr key={log.id}>
                      <Td style={{ color: "#221F20", fontWeight: 500 }}>{log.event}</Td>
                      <Td>{log.email}</Td>
                      <Td>{formatDateTime(log.time)}</Td>
                      <Td>
                        <span style={{ display: "inline-flex", padding: "3px 9px", borderRadius: "999px", background: log.status === "Exitoso" ? "#DCFCE7" : "#FEE2E2", color: log.status === "Exitoso" ? "#15803D" : "#B91C1C", fontSize: "11px", fontWeight: 600 }}>
                          {log.status}
                        </span>
                      </Td>
                    </tr>
                  ))}
                  {loading && (
                    <tr><td colSpan={4} style={{ padding: "28px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>Cargando historial...</td></tr>
                  )}
                  {!loading && logs.length === 0 && (
                    <tr><td colSpan={4} style={{ padding: "28px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>No hay registros de acceso para tu cuenta.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
