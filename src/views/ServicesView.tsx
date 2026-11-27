import { useEffect, useState } from "react";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, FilterPill, Modal, FormRow, Input, Select, ModalActions, DetailRow, Th, Td, IcoPlus, IcoEdit, IcoEye, IcoTrash } from "../components/ui";
import { Banner, useToast } from "../components/feedback";
import { ApiError, apiCreate, apiDelete, apiList, apiUpdate } from "../data/apiClient";
import { toDatabaseDateTime, type CitaServicioRow, type EspecialidadRow, type ServicioRow, type UsuarioEspecialidadRow } from "../data/prototypeDatabase";
import { type Service, type ServiceSpecialty } from "../data/services";
import { readUserDirectory } from "../data/userDirectory";

const EMPTY = { name: "", desc: "", duration: "", price: "", specialty: "", active: true };
type ModalMode = "create" | "edit" | "detail" | "delete" | null;
type ServiceApiRow = ServicioRow & { desc: string };
type ServiceWithSpecialtyId = Service & { especialidadId?: number | null };

const fmt = (price: string) => `$${parseInt(price).toLocaleString("es-CO")}`;
const serviceInitials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toLocaleUpperCase("es");

export default function ServicesView() {
  const [services, setServices] = useState<ServiceWithSpecialtyId[]>([]);
  const [specialties, setSpecialties] = useState<ServiceSpecialty[]>([]);
  const [userSpecialties, setUserSpecialties] = useState<UsuarioEspecialidadRow[]>([]);
  const [appointmentServices, setAppointmentServices] = useState<CitaServicioRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [filterSpecialty, setFilterSpecialty] = useState("Todos");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<ServiceWithSpecialtyId | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [viewMode, setViewMode] = useState<"grid" | "table">("table");
  const [showSpecialties, setShowSpecialties] = useState(false);
  const [newSpecialty, setNewSpecialty] = useState("");
  const toast = useToast();

  useEffect(() => {
    let active = true;
    Promise.all([
      apiList<ServiceApiRow>("servicio"),
      apiList<EspecialidadRow>("especialidad"),
      apiList<CitaServicioRow>("cita_servicio"),
      apiList<UsuarioEspecialidadRow>("usuario_especialidad"),
    ]).then(([serviceRows, specialtyRows, appointmentRows, loadedUserSpecialties]) => {
      if (!active) return;
      const loadedSpecialties = specialtyRows.map(row => ({
        id: row.id,
        name: row.nombre,
        active: row.activo,
      }));
      const specialtyNameById = new Map(loadedSpecialties.map(row => [row.id, row.name]));
      setServices(serviceRows.map(service => ({
        id: `S-${String(service.id).padStart(3, "0")}`,
        name: service.nombre,
        desc: service.desc,
        duration: String(service.duracionEstimada),
        price: String(service.precio),
        specialty: (service.especialidadId ? specialtyNameById.get(service.especialidadId) : undefined) ?? "Sin especialidad",
        especialidadId: service.especialidadId ?? null,
        active: service.activo,
      })));
      setSpecialties(loadedSpecialties);
      setAppointmentServices(appointmentRows);
      setUserSpecialties(loadedUserSpecialties);
    }).catch(error => {
      if (active) setLoadError(error instanceof ApiError ? error.message : "No se pudo cargar el catálogo.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = services.filter(s => {
    const q = search.toLowerCase();
    const matchSearch = s.name.toLowerCase().includes(q) || s.specialty.toLowerCase().includes(q);
    const matchSpec = filterSpecialty === "Todos" || s.specialty === filterSpecialty;
    const matchStatus = filterStatus === "Todos" || (filterStatus === "Activo" ? s.active : !s.active);
    return matchSearch && matchSpec && matchStatus;
  });

  const open = (mode: ModalMode, svc?: ServiceWithSpecialtyId) => {
    setSelected(svc ?? null);
    if (mode === "create") {
      const firstActive = specialties.find(specialty => specialty.active)?.name ?? specialties[0]?.name ?? "";
      setForm({ ...EMPTY, specialty: firstActive });
    }
    if (mode === "edit" && svc) setForm({ name: svc.name, desc: svc.desc ?? "", duration: svc.duration, price: svc.price, specialty: svc.specialty, active: svc.active });
    setModal(mode);
  };

  const save = async () => {
    const price = Number(form.price);
    const duration = Number(form.duration);
    const matchedSpecialty = specialties.find(specialty => specialty.name === form.specialty);
    if (!form.name.trim() || !Number.isFinite(price) || price <= 0 || !Number.isInteger(duration) || duration <= 0 || !matchedSpecialty) {
      toast.show("error", "Ingresa nombre, precio mayor a cero, duración en minutos y especialidad");
      return;
    }
    const now = toDatabaseDateTime();
    const row = {
      nombre: form.name,
      precio: price,
      duracionEstimada: duration,
      activo: form.active,
      fechaActualizacion: now,
      desc: form.desc.trim(),
      especialidadId: matchedSpecialty.id,
    };
    setSaving(true);
    try {
      if (modal === "create") {
        const id = Math.max(0, ...services.map(service => Number(service.id.replace(/\D/g, "")))) + 1;
        await apiCreate("servicio", { ...row, id, fechaCreacion: now });
        setServices(current => [...current, {
          id: `S-${String(id).padStart(3, "0")}`,
          name: form.name,
          desc: form.desc.trim(),
          duration: form.duration,
          price: form.price,
          specialty: matchedSpecialty.name,
          especialidadId: matchedSpecialty.id,
          active: form.active,
        }]);
      } else if (modal === "edit" && selected) {
        const id = Number(selected.id.replace(/\D/g, ""));
        await apiUpdate("servicio", id, row);
        setServices(current => current.map(service => service.id === selected.id ? {
          ...service,
          name: form.name,
          desc: form.desc.trim(),
          duration: form.duration,
          price: form.price,
          specialty: matchedSpecialty.name,
          especialidadId: matchedSpecialty.id,
          active: form.active,
        } : service));
      }
      setModal(null);
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo guardar el servicio.");
    } finally {
      setSaving(false);
    }
  };

  const deleteService = async () => {
    if (!selected) return;
    const serviceId = Number(selected.id.replace(/\D/g, ""));
    if (appointmentServices.some(row => row.servicioId === serviceId)) {
      toast.show("error", "El servicio tiene citas asociadas; inactívalo para conservar el historial");
      setModal(null);
      return;
    }
    try {
      await apiDelete("servicio", serviceId);
      setServices(current => current.filter(service => service.id !== selected.id));
      setModal(null);
      toast.show("success", "Servicio eliminado del catálogo");
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo eliminar el servicio.");
    }
  };

  const addSpecialty = async () => {
    const name = newSpecialty.trim();
    if (!name) {
      toast.show("error", "Ingresa el nombre de la especialidad");
      return;
    }
    if (specialties.some(specialty => specialty.name.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) {
      toast.show("error", "Esa especialidad ya existe");
      return;
    }
    setSaving(true);
    try {
      const created = await apiCreate<Omit<EspecialidadRow, "id">, EspecialidadRow>("especialidad", { nombre: name, activo: true });
      setSpecialties(current => [...current, { id: created.id, name: created.nombre, active: created.activo }]);
      setNewSpecialty("");
      toast.show("success", "Especialidad agregada");
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo crear la especialidad.");
    } finally {
      setSaving(false);
    }
  };

  const toggleSpecialtyStatus = async (id: number) => {
    const target = specialties.find(specialty => specialty.id === id);
    if (!target) return;
    setSaving(true);
    try {
      const updated = await apiUpdate<EspecialidadRow, EspecialidadRow>("especialidad", id, { activo: !target.active });
      setSpecialties(current => current.map(specialty => specialty.id === id ? { ...specialty, active: updated.activo } : specialty));
      toast.show("success", "Estado de especialidad actualizado");
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo actualizar la especialidad.");
    } finally {
      setSaving(false);
    }
  };

  const deleteSpecialty = async (specialty: ServiceSpecialty) => {
    const usedByService = services.some(service => service.especialidadId === specialty.id || service.specialty === specialty.name);
    const usedByUserLink = userSpecialties.some(link => link.especialidadId === specialty.id);
    const usedByEmployee = readUserDirectory().some(employee => employee.specialties?.includes(specialty.name));
    if (usedByService || usedByUserLink || usedByEmployee) {
      toast.show("error", "La especialidad está asignada a servicios o empleados; inactívala en vez de eliminarla");
      return;
    }
    setSaving(true);
    try {
      await apiDelete("especialidad", specialty.id);
      setSpecialties(current => current.filter(item => item.id !== specialty.id));
      toast.show("success", "Especialidad eliminada");
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo eliminar la especialidad.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (service: Service) => {
    const id = Number(service.id.replace(/\D/g, ""));
    try {
      await apiUpdate("servicio", id, { activo: !service.active });
      setServices(current => current.map(item => item.id === service.id ? { ...item, active: !item.active } : item));
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo cambiar el estado del servicio.");
    }
  };
  const f = (k: "name" | "desc" | "duration" | "price" | "specialty") => (v: string) => setForm(p => ({ ...p, [k]: v }));

  const IcoGrid = () => <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>;
  const IcoList = () => <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Catálogo de Servicios" desc="Gestiona los servicios disponibles en el establecimiento">
        <div style={{ display: "flex", gap: "8px" }}>
          <GhostBtn onClick={() => setShowSpecialties(true)}>Gestionar especialidades</GhostBtn>
          <button onClick={() => setViewMode("grid")} style={{ width: "34px", height: "34px", borderRadius: "8px", border: viewMode === "grid" ? "1.5px solid #E88099" : "1px solid #E4E4E7", background: viewMode === "grid" ? "#FCE8EE" : "#FFFFFF", color: viewMode === "grid" ? "#B8405E" : "#71717A", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><IcoGrid /></button>
          <button onClick={() => setViewMode("table")} style={{ width: "34px", height: "34px", borderRadius: "8px", border: viewMode === "table" ? "1.5px solid #E88099" : "1px solid #E4E4E7", background: viewMode === "table" ? "#FCE8EE" : "#FFFFFF", color: viewMode === "table" ? "#B8405E" : "#71717A", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}><IcoList /></button>
          <PrimaryBtn onClick={loading || saving ? undefined : () => open("create")}><IcoPlus /> Nuevo Servicio</PrimaryBtn>
        </div>
      </PageHeader>
      {loadError && <Banner kind="error">{loadError}</Banner>}
      {loading && <Card style={{ padding: "20px", color: "#71717A", fontSize: "13px" }}>Cargando catálogo...</Card>}

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "flex-end" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar servicio o especialidad..." />
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "flex-end" }}>
          {["Todos", "Activo", "Inactivo"].map(s => <FilterPill key={s} label={s} active={filterStatus === s} onClick={() => setFilterStatus(s)} size="regular" />)}
          <div style={{ width: "1px", background: "#E4E4E7", margin: "0 4px" }} />
          <div style={{ minWidth: "200px" }}>
            <FormRow label="Especialidad">
              <Select value={filterSpecialty} onChange={setFilterSpecialty} options={[
                { label: "Todas las especialidades", value: "Todos" },
                ...specialties.map(specialty => ({ label: specialty.name, value: specialty.name })),
              ]} />
            </FormRow>
          </div>
        </div>
      </div>

      {viewMode === "grid" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))", gap: "16px" }}>
          {filtered.map(s => (
            <div key={s.id} style={{ background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: "12px", padding: "20px", boxShadow: "0px 4px 12px rgba(0,0,0,0.05)", transition: "box-shadow 0.2s" }}
              onMouseEnter={e => (e.currentTarget.style.boxShadow = "0px 8px 24px rgba(0,0,0,0.08)")}
              onMouseLeave={e => (e.currentTarget.style.boxShadow = "0px 4px 12px rgba(0,0,0,0.05)")}>
              <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px" }}>
                <div aria-hidden="true" style={{ width: "44px", height: "44px", borderRadius: "10px", background: "#FCE8EE", color: "#B8405E", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: "13px", fontWeight: 700 }}>{serviceInitials(s.name)}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "14px", fontWeight: 600, color: "#221F20", marginBottom: "5px" }}>{s.name}</h3>
                </div>
                <Badge label={s.active ? "Activo" : "Inactivo"} />
              </div>
              {s.desc && <p style={{ fontSize: "12px", lineHeight: 1.5, color: "#71717A", marginBottom: "12px" }}>{s.desc}</p>}
              <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #E4E4E7", paddingTop: "12px", marginBottom: "14px" }}>
                <div><span style={{ fontSize: "10px", color: "#71717A", textTransform: "uppercase", letterSpacing: "0.05em" }}>Duración</span><div style={{ fontSize: "13px", fontWeight: 600, color: "#221F20" }}>{s.duration} min</div></div>
                <div style={{ textAlign: "right" }}><span style={{ fontSize: "10px", color: "#71717A", textTransform: "uppercase", letterSpacing: "0.05em" }}>Precio</span><div style={{ fontSize: "15px", fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{fmt(s.price)}</div></div>
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                <IconBtn icon={<IcoEye />} onClick={() => open("detail", s)} title="Ver detalle" />
                <IconBtn icon={<IcoEdit />} onClick={() => open("edit", s)} variant="primary" title="Editar" />
                <IconBtn icon={<IcoTrash />} onClick={() => open("delete", s)} variant="danger" title="Eliminar del catálogo" />
                <div style={{ display: "flex", alignItems: "center", gap: "8px", marginLeft: "auto" }}>
                  <button type="button" role="switch" aria-checked={s.active} aria-label={s.active ? "Inactivar servicio" : "Activar servicio"} onClick={() => void toggleStatus(s)} style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: s.active ? "#16A765" : "#D4D4D8", padding: "3px", cursor: "pointer", flexShrink: 0 }}>
                    <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: s.active ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                  </button>
                  <Badge label={s.active ? "Activo" : "Inactivo"} />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Card>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><Th>Servicio</Th><Th>Descripción</Th><Th>Duración</Th><Th>Precio</Th><Th>Estado</Th><Th>Acciones</Th></tr></thead>
              <tbody>
                {filtered.map(s => (
                  <tr key={s.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                      <Td style={{ color: "#221F20", fontWeight: 500 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <IconBtn icon={<IcoEye />} onClick={() => open("detail", s)} title="Ver detalle" />
                        <div aria-hidden="true" style={{ width: "34px", height: "34px", borderRadius: "8px", background: "#FCE8EE", color: "#B8405E", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, fontSize: "11px", fontWeight: 700 }}>{serviceInitials(s.name)}</div>
                        <div><div style={{ fontWeight: 500, color: "#221F20" }}>{s.name}</div></div>
                      </div>
                    </Td>
                    <Td>{s.desc || "—"}</Td>
                    <Td>{s.duration} min</Td>
                    <Td style={{ fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{fmt(s.price)}</Td>
                    <Td>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <button type="button" role="switch" aria-checked={s.active} aria-label={s.active ? "Inactivar servicio" : "Activar servicio"} onClick={() => void toggleStatus(s)} style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: s.active ? "#16A765" : "#D4D4D8", padding: "3px", cursor: "pointer", flexShrink: 0 }}>
                          <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: s.active ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                        </button>
                        <Badge label={s.active ? "Activo" : "Inactivo"} />
                      </div>
                    </Td>
                    <Td>
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                        <IconBtn icon={<IcoEdit />} onClick={() => open("edit", s)} variant="primary" title="Editar" />
                        <IconBtn icon={<IcoTrash />} onClick={() => open("delete", s)} variant="danger" title="Eliminar del catálogo" />
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {showSpecialties && (
        <Modal title="Gestionar especialidades" onClose={() => setShowSpecialties(false)} wide>
          <p style={{ fontSize: "12px", color: "#71717A", marginBottom: "16px" }}>Las especialidades son categorías reutilizables para servicios y empleados. Inactiva las que ya no uses; no se eliminarán si tienen registros asociados.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "10px", alignItems: "end", marginBottom: "16px" }}>
            <FormRow label="Nueva especialidad">
              <Input value={newSpecialty} onChange={setNewSpecialty} placeholder="Ej. Diseño de cejas" />
            </FormRow>
            <PrimaryBtn onClick={addSpecialty}><IcoPlus /> Agregar</PrimaryBtn>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {specialties.map(specialty => (
              <div key={specialty.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "10px 12px" }}>
                <div>
                  <strong style={{ fontSize: "13px", color: "#221F20" }}>{specialty.name}</strong>
                  <span style={{ marginLeft: "8px" }}><Badge label={specialty.active ? "Activo" : "Inactivo"} /></span>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <GhostBtn onClick={() => toggleSpecialtyStatus(specialty.id)}>{specialty.active ? "Inactivar" : "Activar"}</GhostBtn>
                  <IconBtn icon={<IcoTrash />} onClick={() => deleteSpecialty(specialty)} variant="danger" title="Eliminar especialidad" />
                </div>
              </div>
            ))}
          </div>
          <ModalActions onClose={() => setShowSpecialties(false)} onConfirm={() => setShowSpecialties(false)} confirmLabel="Cerrar" />
        </Modal>
      )}

      {/* Create / Edit */}
      {(modal === "create" || modal === "edit") && (
        <Modal title={modal === "create" ? "Nuevo Servicio" : "Editar Servicio"} onClose={() => setModal(null)}>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <FormRow label="Nombre del servicio" required><Input value={form.name} onChange={f("name")} placeholder="Ej. Manicure Express" /></FormRow>
            <FormRow label="Descripción"><Input value={form.desc} onChange={f("desc")} placeholder="Describe brevemente el servicio" /></FormRow>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Duración estimada (min)" required><Input value={form.duration} onChange={f("duration")} placeholder="60" type="number" /></FormRow>
              <FormRow label="Precio (COP)" required><Input value={form.price} onChange={f("price")} placeholder="35000" type="number" /></FormRow>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Especialidad" required>
                <Select value={form.specialty} onChange={f("specialty")} options={[
                  ...specialties.filter(specialty => specialty.active || specialty.name === form.specialty).map(specialty => ({ label: specialty.name, value: specialty.name })),
                ]} />
              </FormRow>
              <FormRow label="Estado" required>
                <Select value={form.active ? "Activo" : "Inactivo"} onChange={status => setForm(current => ({ ...current, active: status === "Activo" }))} options={[
                  { label: "Activo", value: "Activo" },
                  { label: "Inactivo", value: "Inactivo" },
                ]} />
              </FormRow>
            </div>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Crear Servicio" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle del Servicio" onClose={() => setModal(null)}>
          <DetailRow label="Nombre" value={selected.name} />
          <DetailRow label="Descripción" value={selected.desc || "Sin descripción"} />
          <DetailRow label="Especialidad" value={selected.specialty} />
          <DetailRow label="Duración" value={`${selected.duration} minutos`} />
          <DetailRow label="Precio" value={<span style={{ fontWeight: 700, color: "#B8405E" }}>{fmt(selected.price)}</span>} />
          <DetailRow label="Estado" value={<Badge label={selected.active ? "Activo" : "Inactivo"} />} />
          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

      {modal === "delete" && selected && (
        <Modal title="Eliminar Servicio" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#B91C1C" }}><IcoTrash /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Eliminar "{selected.name}" del catálogo?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>No estará disponible para nuevas citas. Las citas ya registradas conservarán el nombre del servicio.</p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={deleteService} confirmLabel="Sí, eliminar" danger />
        </Modal>
      )}
    </div>
  );
}
