import { useEffect, useState } from "react";
import { Banner, useToast } from "../components/feedback";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, Modal, FormRow, Input, Select, ModalActions, DetailRow, Avatar, Th, Td, IcoPlus, IcoEdit, IcoEye, IcoTrash } from "../components/ui";
import { loadUserDirectory, saveUserDirectory, type UserAccount } from "../data/userDirectory";
import { apiList, ApiError } from "../data/apiClient";
import { joinFullName, nextPrefixedId, type CitaServicioRow, type EmpleadoServicioRow, type EspecialidadRow, type HorarioEmpleadoRow, type RolRow } from "../data/prototypeDatabase";

type User = UserAccount;

const EMPTY = {
  primerNombre: "",
  segundoNombre: "",
  primerApellido: "",
  segundoApellido: "",
  email: "",
  phone: "",
  doc: "",
  position: "",
  roles: [] as string[],
  password: "",
  active: true,
  specialties: [] as string[],
};
type ModalMode = "create" | "edit" | "detail" | "delete" | null;

function hasEmployeeRole(roles: string[]) {
  return roles.some(role => ["empleado", "empleada"].includes(role.trim().toLocaleLowerCase("es")));
}

export default function UsersView() {
  const [users, setUsers] = useState<User[]>([]);
  const [roleOptions, setRoleOptions] = useState<Array<{ label: string; value: string }>>([]);
  const [schedules, setSchedules] = useState<HorarioEmpleadoRow[]>([]);
  const [serviceAppointments, setServiceAppointments] = useState<CitaServicioRow[]>([]);
  const [employeeServices, setEmployeeServices] = useState<EmpleadoServicioRow[]>([]);
  const [specialtiesCatalog, setSpecialtiesCatalog] = useState<EspecialidadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("Todos");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<User | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const toast = useToast();
  const [errs, setErrs] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    Promise.all([
      loadUserDirectory(),
      apiList<RolRow & { active?: boolean }>("rol"),
      apiList<HorarioEmpleadoRow>("horario_empleado"),
      apiList<CitaServicioRow>("cita_servicio"),
      apiList<EmpleadoServicioRow>("empleado_servicio"),
      apiList<EspecialidadRow>("especialidad"),
    ]).then(([loadedUsers, roles, loadedSchedules, loadedServiceAppointments, loadedEmployeeServices, loadedSpecialties]) => {
      if (!active) return;
      setUsers(loadedUsers);
      setSchedules(loadedSchedules);
      setServiceAppointments(loadedServiceAppointments);
      setEmployeeServices(loadedEmployeeServices);
      setSpecialtiesCatalog(loadedSpecialties);
      const source = roles.filter(role => role.active !== false).map(role => role.nombre);
      const names = new Map<string, string>();
      for (const roleName of source) {
        const name = roleName.trim();
        const key = name.toLocaleLowerCase("es");
        if (name) names.set(key, names.get(key) ?? name);
      }
      setRoleOptions([...names.values()].map(name => ({ label: name, value: name })));
    }).catch(error => {
      if (!active) return;
      setLoadError(error instanceof ApiError ? error.message : "No se pudieron cargar los usuarios desde la API.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const persistUsers = async (nextUsers: User[], successMessage: string) => {
    setSaving(true);
    setLoadError("");
    try {
      const saved = await saveUserDirectory(nextUsers);
      setUsers(saved);
      toast.show("success", successMessage);
      return true;
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudieron guardar los cambios.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const specialtyOptions = [...new Set([
    ...specialtiesCatalog.filter(specialty => specialty.activo).map(specialty => specialty.nombre),
    ...users.flatMap(user => user.specialties ?? []),
    ...form.specialties,
  ])].map(name => ({ label: name, value: name }));

  const filtered = users.filter(u => {
    const q = search.toLowerCase();
    const matchSearch = u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.phone.includes(search) || u.doc.includes(search);
    const matchRole = filterRole === "Todos" || u.roles.includes(filterRole);
    const matchStatus = filterStatus === "Todos" || (filterStatus === "Activo" ? u.active : !u.active);
    return matchSearch && matchRole && matchStatus;
  });

  const open = (mode: ModalMode, u?: User) => {
    setSelected(u ?? null);
    setErrs({});
    if (mode === "create") {
      const defaultRole = roleOptions.find(option => option.value.toLocaleLowerCase("es") !== "administrador")?.value ?? roleOptions[0]?.value;
      setForm({ ...EMPTY, roles: defaultRole ? [defaultRole] : [] });
    }
    if (mode === "edit" && u) setForm({
      primerNombre: u.primerNombre,
      segundoNombre: u.segundoNombre,
      primerApellido: u.primerApellido,
      segundoApellido: u.segundoApellido,
      email: u.email,
      phone: u.phone,
      doc: u.doc ?? "",
      position: u.position ?? "",
      roles: [...u.roles],
      password: "",
      active: u.active,
      specialties: [...(u.specialties ?? [])],
    });
    setModal(mode);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.primerNombre.trim()) e.primerNombre = "Ingresa el primer nombre";
    if (!form.primerApellido.trim()) e.primerApellido = "Ingresa el primer apellido";
    if (!form.phone.trim()) e.phone = "Ingresa el teléfono";
    if (!/\S+@\S+\.\S+/.test(form.email)) e.email = "Ingresa un correo válido";
    if (form.roles.length !== 1) e.roles = "Selecciona un rol";
    if (hasEmployeeRole(form.roles) && form.specialties.length === 0) e.specialties = "Selecciona al menos una especialidad";
    if (modal === "create" && form.password.length < 6) e.password = "Usa al menos 6 caracteres";
    setErrs(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    if (!validate()) { toast.show("error", "Revisa los campos marcados"); return; }
    const fullName = joinFullName({
      primerNombre: form.primerNombre.trim(),
      segundoNombre: form.segundoNombre.trim(),
      primerApellido: form.primerApellido.trim(),
      segundoApellido: form.segundoApellido.trim(),
    });
    let nextUsers: User[];
    if (modal === "create") {
      const nu: User = {
        id: nextPrefixedId("U-", users.map(user => user.id)),
        name: fullName,
        primerNombre: form.primerNombre.trim(),
        segundoNombre: form.segundoNombre.trim(),
        primerApellido: form.primerApellido.trim(),
        segundoApellido: form.segundoApellido.trim(),
        doc: form.doc.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        roles: [form.roles[0]],
        modules: [],
        specialties: hasEmployeeRole(form.roles) ? [...form.specialties] : [],
        position: hasEmployeeRole(form.roles) ? form.position.trim() : undefined,
        active: form.active,
        lastLogin: "—",
        createdAt: new Date().toLocaleDateString("es-CO"),
      };
      nextUsers = [...users, nu];
    } else if (modal === "edit" && selected) {
      nextUsers = users.map(u => u.id === selected.id ? {
        ...u,
        name: fullName,
        primerNombre: form.primerNombre.trim(),
        segundoNombre: form.segundoNombre.trim(),
        primerApellido: form.primerApellido.trim(),
        segundoApellido: form.segundoApellido.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        doc: form.doc.trim(),
        roles: [form.roles[0]],
        active: form.active,
        specialties: hasEmployeeRole(form.roles) ? [...form.specialties] : [],
        position: hasEmployeeRole(form.roles) ? form.position.trim() : undefined,
      } : u);
    } else {
      return;
    }
    if (await persistUsers(nextUsers, modal === "create" ? "Usuario creado" : "Cambios guardados")) setModal(null);
  };

  const toggleStatus = async (u: User) => {
    await persistUsers(users.map(x => x.id === u.id ? { ...x, active: !u.active } : x), u.active ? "Usuario inactivado" : "Usuario activado");
  };
  const deleteUser = async () => {
    if (!selected) return;
    const hasSchedule = schedules.some(schedule => schedule.empleadoId === selected.id);
    const hasAppointments = serviceAppointments.some(service => service.empleadoId === selected.id);
    const hasServices = employeeServices.some(service => service.empleadoId === selected.id);
    if (hasSchedule || hasAppointments || hasServices) {
      if (await persistUsers(users.map(user => user.id === selected.id ? { ...user, active: false } : user), "La cuenta se inactivó para conservar el historial")) {
        toast.show("warning", "La cuenta tiene horarios, servicios o citas asociados; se inactivó para conservar las relaciones");
      }
    } else {
      if (await persistUsers(users.filter(user => user.id !== selected.id), "Usuario eliminado")) setModal(null);
    }
    if (hasSchedule || hasAppointments || hasServices) setModal(null);
  };

  const f = (k: "primerNombre" | "segundoNombre" | "primerApellido" | "segundoApellido" | "email" | "phone" | "doc" | "position" | "password") => (v: string) => setForm(p => ({ ...p, [k]: v }));
  const toggleSpecialty = (specialty: string) => setForm(current => ({
    ...current,
    specialties: current.specialties.includes(specialty)
      ? current.specialties.filter(item => item !== specialty)
      : [...current.specialties, specialty],
  }));
  const editingEmployee = hasEmployeeRole(form.roles);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Gestión de Usuarios" desc="Administra los usuarios y roles del sistema">
        <PrimaryBtn onClick={loading || saving ? undefined : () => open("create")}><IcoPlus /> Nuevo Usuario</PrimaryBtn>
      </PageHeader>

      {loadError && <Banner kind="error">{loadError}</Banner>}
      {loading && <Card style={{ padding: "20px", color: "#71717A", fontSize: "13px" }}>Cargando usuarios...</Card>}
      <div style={{ display: "flex", alignItems: "flex-end", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre, documento, correo o teléfono..." />
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(150px, 1fr))", gap: "10px", flex: "1 1 320px", maxWidth: "440px" }}>
          <FormRow label="Estado">
            <Select value={filterStatus} onChange={setFilterStatus} options={[
              { label: "Todos los estados", value: "Todos" },
              { label: "Activo", value: "Activo" },
              { label: "Inactivo", value: "Inactivo" },
            ]} />
          </FormRow>
          <FormRow label="Rol">
            <Select value={filterRole} onChange={setFilterRole} options={[
              { label: "Todos los roles", value: "Todos" },
              ...roleOptions,
            ]} />
          </FormRow>
        </div>
      </div>

      <div className="bn-desktop-only"><Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Usuario</Th><Th>Documento</Th><Th>Teléfono</Th><Th>Rol</Th><Th>Estado</Th><Th>Acciones</Th></tr></thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td style={{ color: "#221F20" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", u)} title="Ver detalle" />
                      <Avatar name={u.name} />
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{u.name}</div>
                        <div style={{ fontSize: "11px", color: "#71717A" }}>{u.email}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>{hasEmployeeRole(u.roles) ? (u.doc || "—") : "—"}</Td>
                  <Td>{u.phone}</Td>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      {u.roles.map(role => <span key={role} style={{ fontSize: "11px", fontWeight: 600, padding: "3px 10px", borderRadius: "999px", background: role === "Administrador" ? "#FCE8EE" : "#F4F4F5", color: role === "Administrador" ? "#B8405E" : "#52525B" }}>{role}</span>)}
                    </div>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <button type="button" role="switch" aria-checked={u.active} aria-label={u.active ? "Inactivar usuario" : "Activar usuario"} onClick={() => toggleStatus(u)} style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: u.active ? "#16A765" : "#D4D4D8", padding: "3px", cursor: "pointer", flexShrink: 0 }}>
                        <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: u.active ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                      </button>
                      <Badge label={u.active ? "Activo" : "Inactivo"} />
                    </div>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                      <IconBtn icon={<IcoEdit />} onClick={() => open("edit", u)} variant="primary" title="Editar" />
                      <IconBtn icon={<IcoTrash />} onClick={() => open("delete", u)} variant="danger" title="Eliminar" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card></div>

      <div className="bn-mobile-only" style={{ flexDirection: "column", gap: "12px" }}>
        {filtered.map(u => (
          <Card key={u.id} style={{ padding: "14px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", justifyContent: "space-between" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                <Avatar name={u.name} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "14px", fontWeight: 600, color: "#221F20" }}>{u.name}</div>
                  <div style={{ fontSize: "12px", color: "#52525B", overflow: "hidden", textOverflow: "ellipsis" }}>{u.email}</div>
                </div>
              </div>
              <Badge label={u.active ? "Activo" : "Inactivo"} />
            </div>
            <div style={{ fontSize: "12px", color: "#52525B", margin: "10px 0" }}>{u.roles.join(", ")} · {u.phone}</div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <GhostBtn onClick={() => open("edit", u)}>Editar</GhostBtn>
              <GhostBtn onClick={() => toggleStatus(u)}>{u.active ? "Inactivar" : "Activar"}</GhostBtn>
            </div>
          </Card>
        ))}
      </div>

      {/* Create / Edit */}
      {(modal === "create" || modal === "edit") && (
        <Modal title={modal === "create" ? "Nuevo Usuario" : "Editar Usuario"} onClose={() => setModal(null)} wide>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
            <FormRow label="Primer nombre" required error={errs.primerNombre}><Input invalid={!!errs.primerNombre} value={form.primerNombre} onChange={f("primerNombre")} placeholder="Ej. María" /></FormRow>
            <FormRow label="Segundo nombre"><Input value={form.segundoNombre} onChange={f("segundoNombre")} placeholder="Ej. Fernanda" /></FormRow>
            <FormRow label="Primer apellido" required error={errs.primerApellido}><Input invalid={!!errs.primerApellido} value={form.primerApellido} onChange={f("primerApellido")} placeholder="Ej. Ruiz" /></FormRow>
            <FormRow label="Segundo apellido"><Input value={form.segundoApellido} onChange={f("segundoApellido")} placeholder="Ej. Gómez" /></FormRow>
            <FormRow label="Teléfono" required error={errs.phone}><Input invalid={!!errs.phone} value={form.phone} onChange={f("phone")} placeholder="3000000000" /></FormRow>
            <FormRow label="Correo electrónico" required error={errs.email}><Input invalid={!!errs.email} value={form.email} onChange={f("email")} placeholder="correo@ekoplus.co" type="email" /></FormRow>
            <FormRow label="Rol" required error={errs.roles}>
              <Select value={form.roles[0] ?? ""} onChange={role => setForm(current => ({ ...current, roles: role ? [role] : [] }))} options={roleOptions.length ? roleOptions : [{ label: "No hay roles activos", value: "" }]} />
            </FormRow>
            <FormRow label="Estado" required>
              <Select value={form.active ? "Activo" : "Inactivo"} onChange={status => setForm(current => ({ ...current, active: status === "Activo" }))} options={[
                { label: "Activo", value: "Activo" },
                { label: "Inactivo", value: "Inactivo" },
              ]} />
            </FormRow>
            {modal === "create" && (
              <FormRow label="Contraseña" required error={errs.password}>
                <Input invalid={!!errs.password} value={form.password} onChange={f("password")} placeholder="••••••••" type="password" />
              </FormRow>
            )}
            {editingEmployee && <FormRow label="Documento"><Input value={form.doc} onChange={f("doc")} placeholder="Número de documento" /></FormRow>}
            {editingEmployee && <FormRow label="Cargo"><Input value={form.position} onChange={f("position")} placeholder="Cargo del empleado" /></FormRow>}
            {editingEmployee && (
              <FormRow label="Especialidad" required error={errs.specialties}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
                  {specialtyOptions.map(specialty => (
                    <label key={specialty.value} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "9px 10px", border: "1px solid #E4E4E7", borderRadius: "8px", fontSize: "12px", color: "#221F20", cursor: "pointer" }}>
                      <input type="checkbox" checked={form.specialties.includes(specialty.value)} onChange={() => toggleSpecialty(specialty.value)} />
                      {specialty.label}
                    </label>
                  ))}
                </div>
              </FormRow>
            )}
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Crear Usuario" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle del Usuario" onClose={() => setModal(null)}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px", padding: "12px 0 20px", borderBottom: "1px solid #E4E4E7", marginBottom: "12px" }}>
            <Avatar name={selected.name} size={48} />
            <div>
              <p style={{ fontSize: "16px", fontWeight: 700, color: "#221F20", fontFamily: "'Montserrat', sans-serif" }}>{selected.name}</p>
              <p style={{ fontSize: "12px", color: "#71717A" }}>{selected.email}</p>
            </div>
          </div>
          <DetailRow label="Primer nombre" value={selected.primerNombre || "—"} />
          <DetailRow label="Segundo nombre" value={selected.segundoNombre || "—"} />
          <DetailRow label="Primer apellido" value={selected.primerApellido || "—"} />
          <DetailRow label="Segundo apellido" value={selected.segundoApellido || "—"} />
          <DetailRow label="Teléfono" value={selected.phone || "—"} />
          {hasEmployeeRole(selected.roles) && <DetailRow label="Documento" value={selected.doc || "—"} />}
          {hasEmployeeRole(selected.roles) && <DetailRow label="Cargo" value={selected.position || "—"} />}
          <DetailRow label="Email" value={selected.email} />
          <DetailRow label="Rol" value={<div style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: "6px" }}>{selected.roles.map(role => <span key={role} style={{ fontSize: "11px", fontWeight: 600, padding: "3px 10px", borderRadius: "999px", background: "#FCE8EE", color: "#B8405E" }}>{role}</span>)}</div>} />
          {hasEmployeeRole(selected.roles) && (
            <DetailRow label="Especialidad" value={selected.specialties?.join(", ") || "No registrada"} />
          )}
          <DetailRow label="Estado" value={<Badge label={selected.active ? "Activo" : "Inactivo"} />} />
          <DetailRow label="Fecha de registro" value={selected.createdAt} />
          <div style={{ marginTop: "24px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

      {/* Delete */}
      {modal === "delete" && selected && (
        <Modal title="Eliminar Usuario" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#B91C1C" }}><IcoTrash /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Eliminar a "{selected.name}"?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>Esta acción no se puede deshacer y se perderá el acceso del usuario al sistema.</p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={deleteUser} confirmLabel="Sí, eliminar" danger />
        </Modal>
      )}
    </div>
  );
}
