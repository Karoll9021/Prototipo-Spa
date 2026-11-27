import { useEffect, useState } from "react";
import { Banner, useToast } from "../components/feedback";
import { Avatar, Card, DetailRow, FormRow, Input, PageHeader, PrimaryBtn } from "../components/ui";
import { EMPLOYEE_MODULES, hasEmployeeModulePermission, type UserSession } from "../data/auth";
import { apiMe, apiUpdateMe } from "../data/apiClient";
import { joinFullName } from "../data/prototypeDatabase";

type EmployeeProfile = {
  primerNombre: string;
  segundoNombre: string;
  primerApellido: string;
  segundoApellido: string;
  email: string;
  telefono: string;
  specialties: string[];
};

export default function EmployeeProfileView({
  session,
  onProfileChange,
}: {
  session: UserSession;
  onProfileChange: (session: UserSession) => void;
}) {
  const toast = useToast();
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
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
  const assignedModules = EMPLOYEE_MODULES
    .filter(module => hasEmployeeModulePermission(session, module.key))
    .map(module => module.label);

  useEffect(() => {
    let active = true;
    apiMe<EmployeeProfile>()
      .then(account => {
        if (!active) return;
        setProfile(account);
        setForm({
          primerNombre: account.primerNombre ?? "",
          segundoNombre: account.segundoNombre ?? "",
          primerApellido: account.primerApellido ?? "",
          segundoApellido: account.segundoApellido ?? "",
          email: account.email,
          phone: account.telefono ?? "",
        });
      })
      .catch(loadError => {
        if (!active) return;
        console.error("No se pudo cargar el perfil del empleado.", loadError);
        setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el perfil.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [session.id]);

  const save = async () => {
    if (loading || saving) return;
    const primerNombre = form.primerNombre.trim();
    const primerApellido = form.primerApellido.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    if (!primerNombre || !primerApellido || !/\S+@\S+\.\S+/.test(email)) {
      toast.show("error", "Ingresa primer nombre, primer apellido y un correo válido");
      return;
    }

    if (!profile) {
      toast.show("error", "No se pudo cargar la información del perfil");
      return;
    }

    const wantsPasswordChange = Boolean(passwords.current || passwords.next || passwords.confirm);
    if (wantsPasswordChange) {
      if (passwords.next.length < 6) {
        toast.show("error", "La nueva contraseña debe tener al menos 6 caracteres");
        return;
      }
      if (passwords.next !== passwords.confirm) {
        toast.show("error", "La confirmación de contraseña no coincide");
        return;
      }
    }

    setSaving(true);
    try {
      const updatedProfile = await apiUpdateMe<EmployeeProfile>({
        primerNombre,
        segundoNombre: form.segundoNombre.trim(),
        primerApellido,
        segundoApellido: form.segundoApellido.trim(),
        email,
        telefono: phone,
        ...(wantsPasswordChange ? { currentPassword: passwords.current, password: passwords.next } : {}),
      });
      setProfile(updatedProfile);
      onProfileChange({ ...session, name: joinFullName(updatedProfile), email, phone });
      setPasswords({ current: "", next: "", confirm: "" });
      toast.show("success", "Tu perfil se actualizó correctamente");
    } catch (saveError) {
      console.error("No se pudo guardar el perfil del empleado.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudieron guardar los cambios");
    } finally {
      setSaving(false);
    }
  };

  const updateForm = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }));
  const updatePasswords = (key: keyof typeof passwords) => (value: string) => setPasswords(current => ({ ...current, [key]: value }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Mi perfil" desc="Consulta y actualiza tu información personal." />
      {loading && <Banner kind="info">Cargando tu perfil...</Banner>}
      {error && <Banner kind="error">{error}</Banner>}

      <Card style={{ padding: "24px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "14px", paddingBottom: "20px", borderBottom: "1px solid #E4E4E7", marginBottom: "20px" }}>
          <Avatar name={session.name} size={56} />
          <div>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "17px", fontWeight: 700, color: "#221F20" }}>{session.name}</h2>
            <p style={{ fontSize: "12px", color: "#71717A", marginTop: "3px" }}>{session.role}</p>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
          <FormRow label="Primer nombre" required><Input value={form.primerNombre} onChange={updateForm("primerNombre")} /></FormRow>
          <FormRow label="Segundo nombre"><Input value={form.segundoNombre} onChange={updateForm("segundoNombre")} /></FormRow>
          <FormRow label="Primer apellido" required><Input value={form.primerApellido} onChange={updateForm("primerApellido")} /></FormRow>
          <FormRow label="Segundo apellido"><Input value={form.segundoApellido} onChange={updateForm("segundoApellido")} /></FormRow>
          <FormRow label="Teléfono"><Input type="tel" value={form.phone} onChange={updateForm("phone")} /></FormRow>
          <FormRow label="Correo electrónico" required><Input type="email" value={form.email} onChange={updateForm("email")} /></FormRow>
        </div>

        <div style={{ marginTop: "22px", paddingTop: "18px", borderTop: "1px solid #E4E4E7" }}>
          <h3 style={{ fontSize: "13px", fontWeight: 700, color: "#221F20", marginBottom: "10px" }}>Información de cuenta</h3>
          <DetailRow label="Especialidades" value={profile?.specialties.join(", ") || "No registradas"} />
          <DetailRow label="Módulos habilitados" value={assignedModules.join(", ") || "Sin módulos adicionales"} />
        </div>

        <div style={{ marginTop: "22px", paddingTop: "18px", borderTop: "1px solid #E4E4E7" }}>
          <h3 style={{ fontSize: "13px", fontWeight: 700, color: "#221F20", marginBottom: "12px" }}>Cambiar contraseña (opcional)</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
            <FormRow label="Contraseña actual"><Input type="password" value={passwords.current} onChange={updatePasswords("current")} /></FormRow>
            <FormRow label="Nueva contraseña"><Input type="password" value={passwords.next} onChange={updatePasswords("next")} /></FormRow>
            <FormRow label="Confirmar contraseña"><Input type="password" value={passwords.confirm} onChange={updatePasswords("confirm")} /></FormRow>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "22px" }}>
          <PrimaryBtn onClick={save}>{saving ? "Guardando..." : "Guardar cambios"}</PrimaryBtn>
        </div>
      </Card>
    </div>
  );
}
