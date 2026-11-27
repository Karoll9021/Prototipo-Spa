import { useEffect, useState } from "react";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, FilterPill, Modal, FormRow, Input, ModalActions, DetailRow, Th, Td, IcoPlus, IcoEdit, IcoEye, IcoTrash, IcoShield } from "../components/ui";
import { Banner, useToast } from "../components/feedback";
import { ApiError, apiCreate, apiDelete, apiList, apiUpdate } from "../data/apiClient";
import type { PermisoRow, RolPermisoRow, RolRow, UsuarioRolRow } from "../data/prototypeDatabase";
import { readUserDirectory } from "../data/userDirectory";
import { ALL_PERMS } from "../data/permissions";

type Role = { id: string; name: string; desc: string; users: number; active: boolean; perms: string[] };

type RoleApiRow = RolRow & { desc: string; active: boolean };

type ModalMode = "create" | "edit" | "detail" | "delete" | null;

export default function RolesView() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [roleRows, setRoleRows] = useState<RoleApiRow[]>([]);
  const [permissionRows, setPermissionRows] = useState<PermisoRow[]>([]);
  const [rolePermissionRows, setRolePermissionRows] = useState<RolPermisoRow[]>([]);
  const [userRoleRows, setUserRoleRows] = useState<UsuarioRolRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<Role | null>(null);
  const [form, setForm] = useState({ name: "", desc: "" });
  const [selectedPerms, setSelectedPerms] = useState<string[]>([]);
  const toast = useToast();
  const isEditingAdministrator = modal === "edit" && selected?.name.trim().toLocaleLowerCase("es") === "administrador";

  useEffect(() => {
    let active = true;
    Promise.all([
      apiList<RoleApiRow>("rol"),
      apiList<PermisoRow>("permiso"),
      apiList<RolPermisoRow>("rol_permiso"),
      apiList<UsuarioRolRow>("usuario_rol"),
    ]).then(async ([loadedRoles, loadedPermissions, loadedRolePermissions, loadedUserRoles]) => {
      if (!active) return;
      const administrator = loadedRoles.find(role => role.nombre.trim().toLocaleLowerCase("es") === "administrador");
      const nextPermissions = [...loadedPermissions];
      const nextRolePermissions = [...loadedRolePermissions];
      if (administrator) {
        const permissionByName = new Map(nextPermissions.map(permission => [permission.nombre.toLocaleLowerCase("es"), permission]));
        for (const group of ALL_PERMS) {
          for (const name of group.items) {
            let permission = permissionByName.get(name.toLocaleLowerCase("es"));
            if (!permission) {
              permission = await apiCreate<Omit<PermisoRow, "id">, PermisoRow>("permiso", {
                modulo: group.group,
                accion: name.split(" ")[0] ?? "",
                nombre: name,
              });
              nextPermissions.push(permission);
              permissionByName.set(name.toLocaleLowerCase("es"), permission);
            }
            if (!nextRolePermissions.some(link => link.rolId === administrator.id && link.permisoId === permission.id)) {
              await apiCreate("rol_permiso", { rolId: administrator.id, permisoId: permission.id });
              nextRolePermissions.push({ rolId: administrator.id, permisoId: permission.id });
            }
          }
        }
      }
      if (!active) return;
      setRoleRows(loadedRoles);
      setPermissionRows(nextPermissions);
      setRolePermissionRows(nextRolePermissions);
      setUserRoleRows(loadedUserRoles);
      const permissionsById = new Map(nextPermissions.map(permission => [permission.id, permission.nombre]));
      const activeUsers = readUserDirectory().filter(user => user.active);
      setRoles(loadedRoles.map(role => ({
        id: `R-${String(role.id).padStart(3, "0")}`,
        name: role.nombre,
        desc: role.desc,
        active: role.active,
        users: activeUsers.filter(user => user.roles.some(name => name.toLocaleLowerCase("es") === role.nombre.toLocaleLowerCase("es"))).length,
        perms: nextRolePermissions.filter(link => link.rolId === role.id)
            .map(link => permissionsById.get(link.permisoId))
            .filter((name): name is string => Boolean(name)),
      })));
    }).catch(error => {
      if (active) setLoadError(error instanceof ApiError ? error.message : "No se pudieron cargar roles y permisos.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = roles.filter(r => {
    const matchSearch = r.name.toLowerCase().includes(search.toLowerCase());
    const matchStatus = filterStatus === "Todos" || (filterStatus === "Activo" ? r.active : !r.active);
    return matchSearch && matchStatus;
  });
  const userCounts = readUserDirectory().filter(user => user.active).reduce((counts, user) => {
    user.roles.forEach(roleName => counts.set(roleName, (counts.get(roleName) ?? 0) + 1));
    return counts;
  }, new Map<string, number>());

  const open = (mode: ModalMode, role?: Role) => {
    setSelected(role ?? null);
    if (mode === "create") {
      setForm({ name: "", desc: "" });
      setSelectedPerms([]);
    }
    if (mode === "edit" && role) {
      setForm({ name: role.name, desc: role.desc });
      setSelectedPerms(role.name.trim().toLocaleLowerCase("es") === "administrador"
        ? ALL_PERMS.flatMap(group => [...group.items])
        : [...role.perms]);
    }
    if (mode === "detail" && role) setSelectedPerms([...role.perms]);
    setModal(mode);
  };

  const persistRole = async (role: Role) => {
    setSaving(true);
    setLoadError("");
    try {
      const numericId = Number(role.id.replace(/\D/g, ""));
      const existing = roleRows.find(row => row.id === numericId);
      const rolePayload = { nombre: role.name, desc: role.desc, active: role.active };
      const savedRole = existing
        ? await apiUpdate<RoleApiRow, RoleApiRow>("rol", numericId, rolePayload)
        : await apiCreate<typeof rolePayload, RoleApiRow>("rol", rolePayload);
      const groupFor = (name: string) => ALL_PERMS.find(group => group.items.includes(name))?.group ?? "General";
      const currentPermissions = [...permissionRows];
      const permissionIdByName = new Map(currentPermissions.map(permission => [permission.nombre, permission.id]));
      for (const permissionName of role.perms) {
        if (permissionIdByName.has(permissionName)) continue;
        const modulo = groupFor(permissionName);
        const created = await apiCreate<Omit<PermisoRow, "id">, PermisoRow>("permiso", {
          modulo,
          accion: permissionName.split(" ")[0] ?? "",
          nombre: permissionName,
        });
        currentPermissions.push(created);
        permissionIdByName.set(permissionName, created.id);
      }
      const desiredPermissionIds = new Set(role.perms.map(name => permissionIdByName.get(name)).filter((id): id is number => id !== undefined));
      const existingLinks = rolePermissionRows.filter(link => link.rolId === savedRole.id);
      for (const link of existingLinks) {
        if (!desiredPermissionIds.has(link.permisoId)) await apiDelete("rol_permiso", link.rolId, link.permisoId);
      }
      const oldPermissionIds = new Set(existingLinks.map(link => link.permisoId));
      for (const permisoId of desiredPermissionIds) {
        if (!oldPermissionIds.has(permisoId)) await apiCreate("rol_permiso", { rolId: savedRole.id, permisoId });
      }
      const nextRole: Role = { ...role, id: `R-${String(savedRole.id).padStart(3, "0")}` };
      setRoleRows(current => [...current.filter(row => row.id !== savedRole.id), savedRole]);
      setPermissionRows(currentPermissions);
      setRoles(current => {
        const found = current.some(item => item.id === role.id);
        return found
          ? current.map(item => item.id === role.id ? nextRole : item)
          : [...current, nextRole];
      });
      setRolePermissionRows(current => [
        ...current.filter(link => link.rolId !== savedRole.id),
        ...[...desiredPermissionIds].map(permisoId => ({ rolId: savedRole.id, permisoId })),
      ]);
      toast.show("success", nextRole.active ? "Rol activado" : "Rol inactivado");
      return true;
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo guardar el rol.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    const name = form.name.trim();
    if (!name) {
      toast.show("error", "Ingresa el nombre del rol");
      return;
    }
    const duplicate = roles.some(role =>
      role.id !== selected?.id && role.name.trim().toLocaleLowerCase("es") === name.toLocaleLowerCase("es")
    );
    if (duplicate) {
      toast.show("error", "Ya existe un rol con ese nombre");
      return;
    }
    let nextRole: Role;
    if (modal === "create") {
      nextRole = { id: `R-${Date.now()}`, name, desc: "", users: 0, active: true, perms: selectedPerms };
    } else if (modal === "edit" && selected) {
      if (userCounts.get(selected.name)) {
        toast.show("error", "No se puede modificar un rol asignado a usuarios activos");
        return;
      }
      const permissions = selected.name.trim().toLocaleLowerCase("es") === "administrador"
        ? ALL_PERMS.flatMap(group => [...group.items])
        : selectedPerms;
      nextRole = { ...selected, name, desc: selected.desc ?? "", perms: permissions };
    } else {
      return;
    }
    if (await persistRole(nextRole)) setModal(null);
  };

  const toggleStatus = async (role: Role) => {
    if (role.active && (userCounts.get(role.name) ?? 0) > 0) {
      toast.show("error", "No se puede inactivar un rol asignado a usuarios activos");
      return;
    }
    await persistRole({ ...role, active: !role.active });
  };

  const deleteRole = async () => {
    if (!selected) return;
    const roleRow = roleRows.find(role => role.nombre === selected.name);
    if (userCounts.get(selected.name) || userRoleRows.some(link => link.rolId === roleRow?.id)) {
      toast.show("error", "No se puede eliminar un rol asignado a usuarios");
      setModal(null);
      return;
    }
    if (roleRow) {
      setSaving(true);
      try {
        await apiDelete("rol", roleRow.id);
        setRoleRows(current => current.filter(role => role.id !== roleRow.id));
        setRolePermissionRows(current => current.filter(link => link.rolId !== roleRow.id));
        setUserRoleRows(current => current.filter(link => link.rolId !== roleRow.id));
      } catch (error) {
        toast.show("error", error instanceof ApiError ? error.message : "No se pudo eliminar el rol.");
        return;
      } finally {
        setSaving(false);
      }
    }
    setRoles(prev => prev.filter(r => r.id !== selected.id));
    setModal(null);
    toast.show("success", "Rol eliminado");
  };

  const togglePerm = (p: string) => setSelectedPerms(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p]);
  const toggleGroup = (items: string[]) => {
    const allOn = items.every(p => selectedPerms.includes(p));
    setSelectedPerms(prev => allOn ? prev.filter(p => !items.includes(p)) : [...new Set([...prev, ...items])]);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Roles y Permisos" desc="Administra los roles del sistema y sus permisos de acceso">
        <PrimaryBtn onClick={loading || saving ? undefined : () => open("create")}><IcoPlus /> Nuevo Rol</PrimaryBtn>
      </PageHeader>
      {loadError && <Banner kind="error">{loadError}</Banner>}
      {loading && <Card style={{ padding: "20px", color: "#71717A", fontSize: "13px" }}>Cargando roles y permisos...</Card>}

      {/* Filters */}
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre..." />
        <div style={{ display: "flex", gap: "6px" }}>
          {["Todos", "Activo", "Inactivo"].map(s => <FilterPill key={s} label={s} active={filterStatus === s} onClick={() => setFilterStatus(s)} />)}
        </div>
      </div>

      {/* Table */}
      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr><Th>Rol</Th><Th>Usuarios</Th><Th>Permisos</Th><Th>Estado</Th><Th>Acciones</Th></tr>
            </thead>
            <tbody>
              {filtered.map(r => (
                <tr key={r.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td style={{ color: "#221F20", fontWeight: 500 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", r)} title="Ver detalle" />
                      <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: "#FCE8EE", display: "flex", alignItems: "center", justifyContent: "center", color: "#B8405E" }}><IcoShield /></div>
                      {r.name}
                    </div>
                  </Td>
                  <Td><span style={{ fontWeight: 600, color: "#B8405E" }}>{userCounts.get(r.name) ?? 0}</span> usuarios</Td>
                  <Td>
                    <span><span style={{ fontWeight: 600, color: "#221F20" }}>{r.perms.length}</span> permisos</span>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <button type="button" role="switch" aria-checked={r.active} aria-label={r.active ? "Inactivar rol" : "Activar rol"} onClick={() => toggleStatus(r)} style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: r.active ? "#16A765" : "#D4D4D8", padding: "3px", cursor: "pointer", flexShrink: 0 }}>
                        <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: r.active ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                      </button>
                      <Badge label={r.active ? "Activo" : "Inactivo"} />
                    </div>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                      <IconBtn icon={<IcoEdit />} onClick={() => open("edit", r)} variant="primary" title="Editar" />
                      <IconBtn icon={<IcoTrash />} onClick={() => open("delete", r)} variant="danger" title="Eliminar" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create / Edit Modal */}
      {(modal === "create" || modal === "edit") && (
        <Modal title={modal === "create" ? "Nuevo Rol" : "Editar Rol"} onClose={() => setModal(null)} wide>
          <div style={{ marginBottom: "20px" }}>
            <FormRow label="Nombre del rol" required>
              <Input value={form.name} onChange={v => setForm(f => ({ ...f, name: v }))} placeholder="Ej. Recepcionista" />
            </FormRow>
          </div>
          <p style={{ fontSize: "13px", fontWeight: 700, color: "#221F20", marginBottom: "14px" }}>Permisos y privilegios</p>
          {isEditingAdministrator ? (
            <div style={{ padding: "14px", border: "1px solid #E4E4E7", borderRadius: "9px", background: "#F9F9FB" }}>
              <p style={{ fontSize: "12px", color: "#52525B", marginBottom: "10px" }}>El Administrador tiene todos los permisos y privilegios. Esta asignación no se puede modificar.</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {ALL_PERMS.flatMap(group => group.items).map(permission => (
                  <span key={permission} style={{ fontSize: "11px", background: "#FCE8EE", color: "#B8405E", padding: "4px 9px", borderRadius: "999px" }}>{permission}</span>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              {ALL_PERMS.map(group => {
                const allOn = group.items.every(permission => selectedPerms.includes(permission));
                return (
                  <section key={group.group}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <span style={{ fontSize: "11px", fontWeight: 700, color: "#52525B", textTransform: "uppercase" }}>{group.group}</span>
                      <button type="button" onClick={() => toggleGroup(group.items)} style={{ border: 0, background: "none", color: "#B8405E", cursor: "pointer", fontSize: "11px", fontWeight: 600 }}>
                        {allOn ? "Quitar todos" : "Seleccionar todos"}
                      </button>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "7px" }}>
                      {group.items.map(permission => (
                        <label key={permission} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 10px", border: "1px solid #E4E4E7", borderRadius: "8px", fontSize: "12px", cursor: "pointer" }}>
                          <input type="checkbox" checked={selectedPerms.includes(permission)} onChange={() => togglePerm(permission)} />
                          {permission}
                        </label>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Crear Rol" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail Modal */}
      {modal === "detail" && selected && (
        <Modal title="Detalle del Rol" onClose={() => setModal(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginBottom: "16px" }}>
            <DetailRow label="Nombre" value={selected.name} />
            <DetailRow label="Usuarios asignados" value={`${userCounts.get(selected.name) ?? 0} usuarios`} />
            <DetailRow label="Estado" value={<Badge label={selected.active ? "Activo" : "Inactivo"} />} />
          </div>
          <p style={{ fontSize: "12px", fontWeight: 600, color: "#221F20", marginBottom: "10px" }}>Permisos asignados ({selected.perms.length})</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {selected.perms.map(p => (
              <span key={p} style={{ fontSize: "11px", background: "#FCE8EE", color: "#B8405E", padding: "3px 10px", borderRadius: "999px", fontWeight: 500 }}>{p}</span>
            ))}
          </div>
          <div style={{ marginTop: "24px", paddingTop: "20px", borderTop: "1px solid #E4E4E7", display: "flex", justifyContent: "flex-end" }}>
            <GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn>
          </div>
        </Modal>
      )}

      {/* Delete Modal */}
      {modal === "delete" && selected && (
        <Modal title="Eliminar Rol" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#B91C1C" }}><IcoTrash /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Eliminar el rol "{selected.name}"?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>Esta acción no se puede deshacer. Asegúrate de que no haya usuarios activos con este rol.</p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={deleteRole} confirmLabel="Sí, eliminar" danger />
        </Modal>
      )}
    </div>
  );
}
