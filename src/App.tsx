import { useEffect, useState } from "react";
import LoginView from "./views/LoginView";
import { NotificationsPanel, ToastProvider, useToast, type Notif } from "./components/feedback";
import DashboardView from "./views/DashboardView";
import RolesView from "./views/RolesView";
import UsersView from "./views/UsersView";
import AccountAccessView from "./views/AccountAccessView";
import ServicesView from "./views/ServicesView";
import AgendaView from "./views/AgendaView";
import AppointmentsView from "./views/AppointmentsView";
import ClientsView from "./views/ClientsView";
import SalesView from "./views/SalesView";
import EmployeeHomeView from "./views/EmployeeHomeView";
import EmployeeAppointmentsView from "./views/EmployeeAppointmentsView";
import EmployeeProfileView from "./views/EmployeeProfileView";
import { authenticateUser, isAdminSession, isEmployeeSession, logoutUser, restoreActiveSession, type UserSession } from "./data/auth";

// ─── Nav Structure ───────────────────────────────────────────────────────────

type NavKey =
  | "dashboard"
  | "config-roles"
  | "users-gestion"
  | "users-acceso"
  | "services-catalogo"
  | "services-agenda"
  | "services-horarios"
  | "services-citas"
  | "ventas-clientes"
  | "ventas-ventas";
type AppPage = NavKey | "employee-home" | "employee-profile" | "employee-appointments";

const NAV = [
  {
    key: "dashboard", label: "Dashboard", icon: IcoBarChart, children: [],
  },
  {
    key: "config", label: "Configuración", icon: IcoSettings,
    children: [{ key: "config-roles", label: "Roles y Permisos", icon: IcoShield }],
  },
  {
    key: "users", label: "Usuarios", icon: IcoUsers,
    children: [
      { key: "users-gestion", label: "Gestión de Usuarios", icon: IcoUser },
      { key: "users-acceso", label: "Gestión de Acceso", icon: IcoLock },
    ],
  },
  {
    key: "services", label: "Servicios", icon: IcoScissors,
    children: [
      { key: "services-catalogo", label: "Catálogo de Servicios", icon: IcoLayers },
      { key: "services-agenda", label: "Agenda / Horarios", icon: IcoCalendar },
      { key: "services-citas", label: "Gestión de Citas", icon: IcoCalendar },
    ],
  },
  {
    key: "ventas", label: "Ventas", icon: IcoDollar,
    children: [
      { key: "ventas-clientes", label: "Clientes", icon: IcoUsers },
      { key: "ventas-ventas", label: "Registro de Ventas", icon: IcoDollar },
    ],
  },
];

function getNavigationForSession(session: UserSession) {
  if (isAdminSession(session)) return NAV;
  return NAV
    .map(item => ({ ...item, children: item.children.filter(child => hasModuleAccess(session, child.key as NavKey)) }))
    .filter(item => item.children.length > 0 || (item.children.length === 0 && hasModuleAccess(session, item.key as NavKey)));
}

const PAGE_PERMISSIONS: Record<NavKey, string> = {
  dashboard: "Ver dashboard",
  "config-roles": "Ver roles",
  "users-gestion": "Ver usuarios",
  "users-acceso": "Ver usuarios",
  "services-catalogo": "Ver servicios",
  "services-agenda": "Ver disponibilidad",
  "services-horarios": "Ver disponibilidad",
  "services-citas": "Ver citas",
  "ventas-clientes": "Ver clientes",
  "ventas-ventas": "Ver ventas",
};

function hasModuleAccess(session: UserSession, key: NavKey) {
  if (isAdminSession(session) || key === "users-acceso") return true;
  return session.permissions.includes(PAGE_PERMISSIONS[key]);
}

// ─── View Router ──────────────────────────────────────────────────────────────

function ViewRouter({ active, session, onSessionChange }: { active: NavKey; session: UserSession; onSessionChange: (session: UserSession) => void }) {
  switch (active) {
    case "dashboard": return <DashboardView />;
    case "config-roles": return <RolesView />;
    case "users-gestion": return <UsersView />;
    case "users-acceso": return <AccountAccessView session={session} onSessionChange={onSessionChange} />;
    case "services-catalogo": return <ServicesView />;
    case "services-agenda": return <AgendaView />;
    case "services-citas": return <AppointmentsView />;
    case "ventas-clientes": return <ClientsView />;
    case "ventas-ventas": return <SalesView />;
    default: return <DashboardView />;
  }
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

function Sidebar({ active, onNavigate, onHome, onProfile, onAppointments, collapsed, onLogout, session, navigation }: {
  active: AppPage;
  onNavigate: (k: NavKey) => void;
  onHome: () => void;
  onProfile: () => void;
  onAppointments: () => void;
  collapsed: boolean;
  onLogout: () => void;
  session: UserSession;
  navigation: ReturnType<typeof getNavigationForSession>;
}) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    config: false, users: false, services: true, ventas: false,
  });

  const toggle = (key: string) => setOpenGroups(p => ({ ...p, [key]: !p[key] }));
  const childActive = (g: (typeof NAV)[number]) => g.children.some(c => c.key === active);

  return (
    <aside style={{ width: collapsed ? "60px" : "236px", minHeight: "100vh", background: "#F9F9FB", borderRight: "1px solid #E4E4E7", display: "flex", flexDirection: "column", transition: "width 0.22s ease", flexShrink: 0, overflow: "hidden" }}>
      {/* Logo */}
      <div style={{ padding: collapsed ? "22px 0" : "22px 18px", display: "flex", alignItems: "center", gap: "10px", borderBottom: "1px solid #E4E4E7" }}>
        <img src="/eko-plus-logo.png" alt="EKO+" style={{ width: collapsed ? "40px" : "92px", height: collapsed ? "40px" : "90px", objectFit: "contain", background: "#FFFFFF", borderRadius: "8px", padding: "2px", flexShrink: 0, margin: collapsed ? "0 auto" : "0 auto" }} />
      </div>

      {/* Nav */}
      <nav style={{ flex: 1, padding: "10px 6px", overflowY: "auto" }}>
        {isEmployeeSession(session) && (
          <>
            {([
              { key: "employee-home", label: "Inicio", icon: <IcoBarChart />, action: onHome },
              { key: "employee-appointments", label: "Mis citas", icon: <IcoCalendar />, action: onAppointments },
              { key: "employee-profile", label: "Mi perfil", icon: <IcoUser />, action: onProfile },
            ] as const).filter(item => item.key !== "employee-appointments" || session.permissions.includes("Ver citas")).map(item => {
              const isOn = active === item.key;
              return (
                <button key={item.key} onClick={item.action} title={collapsed ? item.label : undefined}
                  style={{ width: "100%", display: "flex", alignItems: "center", gap: "9px", padding: collapsed ? "9px 0" : "9px 10px", borderRadius: "9px", border: "none", cursor: "pointer", background: isOn ? "#FCE8EE" : "transparent", color: isOn ? "#B8405E" : "#71717A", fontSize: "13px", fontWeight: isOn ? 600 : 400, justifyContent: collapsed ? "center" : "flex-start", marginBottom: "1px" }}>
                  <span style={{ flexShrink: 0 }}>{item.icon}</span>
                  {!collapsed && <span style={{ flex: 1, textAlign: "left" }}>{item.label}</span>}
                </button>
              );
            })}
          </>
        )}
        {navigation.map(item => {
          const isLeaf = item.children.length === 0;
          const isOpen = openGroups[item.key];
          const isChildOn = childActive(item);
          const isOn = active === item.key;
          const accentBg = (isOn || isChildOn) ? "#FCE8EE" : "transparent";
          const accentColor = (isOn || isChildOn) ? "#B8405E" : "#71717A";

          return (
            <div key={item.key}>
              <button
                onClick={() => isLeaf ? onNavigate(item.key as NavKey) : (!collapsed && toggle(item.key))}
                title={collapsed ? item.label : undefined}
                style={{ width: "100%", display: "flex", alignItems: "center", gap: "9px", padding: collapsed ? "9px 0" : "9px 10px", borderRadius: "9px", border: "none", cursor: "pointer", background: accentBg, color: accentColor, fontSize: "13px", fontWeight: (isOn || isChildOn) ? 600 : 400, transition: "all 0.14s", justifyContent: collapsed ? "center" : "flex-start", marginBottom: "1px" }}
                onMouseEnter={e => { if (!isOn && !isChildOn) e.currentTarget.style.background = "#F2F2F4"; }}
                onMouseLeave={e => { if (!isOn && !isChildOn) e.currentTarget.style.background = "transparent"; }}>
                <span style={{ flexShrink: 0 }}><item.icon /></span>
                {!collapsed && <span style={{ flex: 1, textAlign: "left" }}>{item.label}</span>}
                {!collapsed && !isLeaf && <ChevronDown open={isOpen} />}
              </button>

              {!collapsed && isOpen && item.children.length > 0 && (
                <div style={{ marginLeft: "10px", paddingLeft: "12px", borderLeft: "1.5px solid #E4E4E7", marginBottom: "3px" }}>
                  {item.children.map(child => {
                    const cOn = active === child.key;
                    return (
                      <button key={child.key} onClick={() => onNavigate(child.key as NavKey)}
                        style={{ width: "100%", display: "flex", alignItems: "center", gap: "7px", padding: "7px 10px", borderRadius: "8px", border: "none", cursor: "pointer", background: cOn ? "#FCE8EE" : "transparent", color: cOn ? "#B8405E" : "#71717A", fontSize: "12.5px", fontWeight: cOn ? 600 : 400, transition: "all 0.14s", marginBottom: "1px", textAlign: "left" }}
                        onMouseEnter={e => { if (!cOn) e.currentTarget.style.background = "#F2F2F4"; }}
                        onMouseLeave={e => { if (!cOn) e.currentTarget.style.background = "transparent"; }}>
                        <span style={{ flexShrink: 0, color: cOn ? "#B8405E" : "#71717A" }}><child.icon /></span>
                        {child.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* User footer */}
      <div style={{ padding: collapsed ? "14px 0" : "14px 10px", borderTop: "1px solid #E4E4E7", display: "flex", alignItems: "center", gap: "9px", justifyContent: collapsed ? "center" : "flex-start" }}>
        <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "linear-gradient(135deg, #E88099, #FCE8EE)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "11px", fontWeight: 700, color: "#B8405E", flexShrink: 0 }}>{session.name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase()}</div>
        {!collapsed && (
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "12px", fontWeight: 600, color: "#221F20", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{session.name}</div>
            <div style={{ fontSize: "10px", color: "#71717A" }}>{session.role}</div>
          </div>
        )}
        {!collapsed && <button onClick={onLogout} aria-label="Cerrar sesión" style={{ border: "1px solid #E4E4E7", background: "#FFFFFF", color: "#B8405E", borderRadius: "8px", padding: "6px 10px", fontSize: "12px", fontWeight: 600, cursor: "pointer", minHeight: "32px" }}>Salir</button>}
      </div>
    </aside>
  );
}

// ─── Top Bar ──────────────────────────────────────────────────────────────────

function TopBar({ active, onToggle, unread, onBell, panel, darkMode, onToggleTheme, session }: { active: AppPage; onToggle: () => void; unread: number; onBell: () => void; panel: React.ReactNode; darkMode: boolean; onToggleTheme: () => void; session: UserSession }) {
  const employeeLabels: Partial<Record<AppPage, string>> = {
    "employee-home": "Inicio",
    "employee-appointments": "Mis citas",
    "employee-profile": "Mi perfil",
  };
  const label = employeeLabels[active] ?? NAV.flatMap(n => [{ key: n.key, label: n.label }, ...n.children]).find(n => n.key === active)?.label ?? "Dashboard";
  return (
    <div className="bn-topbar" style={{ height: "58px", background: "#FFFFFF", borderBottom: "1px solid #E4E4E7", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 22px", flexShrink: 0, gap: "16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <button onClick={onToggle} aria-label="Abrir o cerrar menú" style={{ width: "32px", height: "32px", borderRadius: "8px", background: "transparent", border: "1px solid #E4E4E7", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#71717A" }}
          onMouseEnter={e => { e.currentTarget.style.background = "#FCE8EE"; e.currentTarget.style.color = "#B8405E"; }}
          onMouseLeave={e => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "#71717A"; }}>
          <IcoMenu />
        </button>
        <span style={{ fontSize: "14px", fontWeight: 500, color: "#71717A" }}>{label}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <button onClick={onToggleTheme} aria-label={darkMode ? "Cambiar a modo claro" : "Cambiar a modo oscuro"} title={darkMode ? "Modo claro" : "Modo oscuro"} style={{ width: "34px", height: "34px", borderRadius: "9px", background: "#F9F9FB", border: "1px solid #E4E4E7", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#71717A" }}>
          {darkMode ? <IcoSun /> : <IcoMoon />}
        </button>
        <div style={{ position: "relative" }}><button aria-label="Notificaciones" onClick={onBell} style={{ position: "relative", width: "34px", height: "34px", borderRadius: "9px", background: "#F9F9FB", border: "1px solid #E4E4E7", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#71717A" }}>
          <IcoBell />
          {unread > 0 && (<span style={{ position: "absolute", top: "8px", right: "8px", width: "6px", height: "6px", borderRadius: "50%", background: "#B8405E", border: "2px solid #FFFFFF" }} />)}
        </button>
        {panel}
        </div>
        <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "linear-gradient(135deg, #E88099, #FCE8EE)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "11px", fontWeight: 700, color: "#B8405E" }}>{session.name.split(" ").map(part => part[0]).join("").slice(0, 2).toUpperCase()}</div>
      </div>
    </div>
  );
}

// ─── App ─────────────────────────────────────────────────────────────────────

const NOTIFS: Notif[] = [];

function useIsMobile() {
  const q = "(max-width: 768px)";
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);
  return m;
}

function AppShell() {
  const toast = useToast();
  const mobile = useIsMobile();
  const [session, setSession] = useState<UserSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [active, setActive] = useState<AppPage>(() => session && isEmployeeSession(session) ? "employee-home" : "dashboard");
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [notifs, setNotifs] = useState<Notif[]>(NOTIFS);
  const [showNotifs, setShowNotifs] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const unread = notifs.filter(n => n.unread).length;

  useEffect(() => {
    let active = true;
    restoreActiveSession()
      .then(restored => {
        if (!active) return;
        setSession(restored);
        if (restored && isEmployeeSession(restored)) setActive("employee-home");
      })
      .catch(error => {
        console.error("No se pudo restaurar la sesión desde la API.", error);
        toast.show("error", "No se pudo verificar la sesión con el servidor");
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => { active = false; };
  }, [toast.show]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? "dark" : "light";
  }, [darkMode]);

  if (authLoading) {
    return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#71717A", fontSize: "14px" }}>Verificando sesión...</div>;
  }

  if (!session) {
    return (
      <LoginView onLogin={async (email, password) => {
        const signedIn = await authenticateUser(email, password);
        if (!signedIn) return false;
        setSession(signedIn);
        setActive(isEmployeeSession(signedIn) ? "employee-home" : "dashboard");
        toast.show("success", "Sesión iniciada");
        return true;
      }} />
    );
  }

  const navigation = getNavigationForSession(session);
  const logout = async () => {
    try {
      await logoutUser();
    } catch (error) {
      console.error("No se pudo cerrar la sesión en el servidor.", error);
      toast.show("error", "No se pudo cerrar la sesión con el servidor");
      return;
    }
    setSession(null);
    setDrawer(false);
    setShowNotifs(false);
    setActive("dashboard");
  };
  const go = (key: NavKey) => {
    if (!hasModuleAccess(session, key)) return;
    setActive(key);
    setDrawer(false);
  };
  const goHome = () => {
    if (!isEmployeeSession(session)) return;
    setActive("employee-home");
    setDrawer(false);
  };
  const goAppointments = () => {
    if (!isEmployeeSession(session) || !session.permissions.includes("Ver citas")) return;
    setActive("employee-appointments");
    setDrawer(false);
  };
  const goProfile = () => {
    if (!isEmployeeSession(session)) return;
    setActive("employee-profile");
    setDrawer(false);
  };

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#FFFFFF" }}>
      {mobile ? (
        drawer && (
          <>
            <div className="bn-drawer-overlay" onClick={() => setDrawer(false)} />
            <div className="bn-drawer"><Sidebar active={active} onNavigate={go} onHome={goHome} onProfile={goProfile} onAppointments={goAppointments} collapsed={false} onLogout={logout} session={session} navigation={navigation} /></div>
          </>
        )
      ) : (
        <Sidebar active={active} onNavigate={go} onHome={goHome} onProfile={goProfile} onAppointments={goAppointments} collapsed={collapsed} onLogout={logout} session={session} navigation={navigation} />
      )}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <TopBar
          active={active}
          onToggle={() => (mobile ? setDrawer(true) : setCollapsed(v => !v))}
          unread={unread}
          onBell={() => setShowNotifs(v => !v)}
          panel={showNotifs && <NotificationsPanel items={notifs} onReadAll={() => setNotifs(p => p.map(n => ({ ...n, unread: false })))} onClose={() => setShowNotifs(false)} />}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode(value => !value)}
          session={session}
        />
        <main className="bn-main" style={{ flex: 1, padding: "26px 28px", background: "#F9F9FB", overflowY: "auto" }}>
          {active === "employee-profile" ? (
            isEmployeeSession(session)
              ? <EmployeeProfileView session={session} onProfileChange={setSession} />
              : <ViewRouter active="dashboard" session={session} onSessionChange={setSession} />
          ) : active === "employee-appointments" ? (
            isEmployeeSession(session)
              ? <EmployeeAppointmentsView session={session} />
              : <ViewRouter active="dashboard" session={session} onSessionChange={setSession} />
          ) : active === "employee-home" ? (
            isEmployeeSession(session)
              ? <EmployeeHomeView session={session} onNavigate={go} onProfile={goProfile} onAppointments={goAppointments} />
              : <ViewRouter active="dashboard" session={session} onSessionChange={setSession} />
          ) : active === "services-citas" && isEmployeeSession(session) && hasModuleAccess(session, active) ? (
            <EmployeeAppointmentsView session={session} />
          ) : active === "services-agenda" && isEmployeeSession(session) && hasModuleAccess(session, active) ? (
            <EmployeeAppointmentsView session={session} title="Mi agenda" />
          ) : hasModuleAccess(session, active) ? (
            <ViewRouter active={active} session={session} onSessionChange={setSession} />
          ) : (
            <EmployeeHomeView session={session} onNavigate={go} onProfile={goProfile} onAppointments={goAppointments} />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

// ─── Inline icons ─────────────────────────────────────────────────────────────

function ChevronDown({ open }: { open: boolean }) {
  return <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" style={{ transform: open ? "rotate(180deg)" : "rotate(0)", transition: "transform 0.2s" }}><polyline points="6 9 12 15 18 9"/></svg>;
}
function IcoBarChart() { return <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/><line x1="2" y1="20" x2="22" y2="20"/></svg>; }
function IcoSettings() { return <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>; }
function IcoUsers() { return <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>; }
function IcoScissors() { return <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>; }
function IcoDollar() { return <svg width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>; }
function IcoShield() { return <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function IcoUser() { return <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>; }
function IcoLock() { return <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>; }
function IcoLayers() { return <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>; }
function IcoCalendar() { return <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>; }
function IcoMenu() { return <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>; }
function IcoBell() { return <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>; }
function IcoMoon() { return <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5 8.5 8.5 0 1 0 20.5 15.5z"/></svg>; }
function IcoSun() { return <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>; }
