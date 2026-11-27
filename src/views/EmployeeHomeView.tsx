import { Card, GhostBtn, PageHeader, PrimaryBtn } from "../components/ui";
import { EMPLOYEE_MODULES, hasEmployeeModulePermission, type EmployeeModuleKey, type UserSession } from "../data/auth";

export default function EmployeeHomeView({
  session,
  onNavigate,
  onProfile,
  onAppointments,
}: {
  session: UserSession;
  onNavigate: (module: EmployeeModuleKey) => void;
  onProfile: () => void;
  onAppointments: () => void;
}) {
  const modules = EMPLOYEE_MODULES.filter(module => hasEmployeeModulePermission(session, module.key));
  const canViewAppointments = session.permissions.includes("Ver citas");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title={`Hola, ${session.name}`} desc="Estos son los módulos disponibles para tu cuenta." />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
        {canViewAppointments && <Card style={{ padding: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "13px", fontWeight: 700, color: "#221F20" }}>Mi actividad</h2>
            <p style={{ fontSize: "11px", color: "#71717A", marginTop: "4px" }}>Citas, historial, especialidades y ventas propias.</p>
          </div>
          <GhostBtn onClick={onAppointments}>Ver actividad</GhostBtn>
        </Card>}
        <Card style={{ padding: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
          <div>
            <h2 style={{ fontSize: "13px", fontWeight: 700, color: "#221F20" }}>Mi perfil</h2>
            <p style={{ fontSize: "11px", color: "#71717A", marginTop: "4px" }}>Actualiza tus datos y contraseña.</p>
          </div>
          <GhostBtn onClick={onProfile}>Ver perfil</GhostBtn>
        </Card>
      </div>
      {modules.length > 0 ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "16px" }}>
          {modules.map(module => (
            <Card key={module.key} style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "12px" }}>
              <div>
                <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "16px", fontWeight: 700, color: "#221F20", marginBottom: "6px" }}>{module.label}</h2>
                <p style={{ fontSize: "12px", lineHeight: 1.5, color: "#71717A" }}>{module.description}</p>
              </div>
              <div style={{ marginTop: "auto" }}>
                <PrimaryBtn onClick={() => onNavigate(module.key)}>Abrir módulo</PrimaryBtn>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card style={{ padding: "24px" }}>
          <p style={{ fontSize: "13px", color: "#71717A" }}>Aún no tienes módulos asignados a tu rol. Solicita al administrador que configure los permisos correspondientes.</p>
        </Card>
      )}
    </div>
  );
}
