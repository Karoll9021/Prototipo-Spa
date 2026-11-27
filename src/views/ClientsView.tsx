import { useEffect, useState } from "react";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, FilterPill, Modal, FormRow, Input, Select, ModalActions, DetailRow, Avatar, Th, Td, IcoPlus, IcoEdit, IcoEye, IcoTrash } from "../components/ui";
import { Banner, useToast } from "../components/feedback";
import { ApiError, apiCreate, apiDelete, apiList, apiUpdate } from "../data/apiClient";
import { nextPrefixedId, joinFullName, toDatabaseDateTime, type CitaRow, type ClienteRow } from "../data/prototypeDatabase";

type Client = {
  id: string;
  name: string;
  primerNombre: string;
  segundoNombre: string;
  primerApellido: string;
  segundoApellido: string;
  phone: string;
  email: string;
  visits: number;
  active: boolean;
  createdAt: string;
  doc: string;
  notes: string;
};
type ClientApiRow = ClienteRow & { doc: string; notes: string; visits: number };

const EMPTY = {
  primerNombre: "",
  segundoNombre: "",
  primerApellido: "",
  segundoApellido: "",
  phone: "",
  doc: "",
  email: "",
  notes: "",
  active: true,
};
type ModalMode = "create" | "edit" | "detail" | "delete" | null;

export default function ClientsView() {
  const [clients, setClients] = useState<Client[]>([]);
  const [appointments, setAppointments] = useState<CitaRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<Client | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const toast = useToast();

  useEffect(() => {
    let active = true;
    Promise.all([apiList<ClientApiRow>("cliente"), apiList<CitaRow>("cita")])
      .then(([rows, appointmentRows]) => {
        if (!active) return;
        setClients(rows.map(row => ({
          id: row.id,
          name: joinFullName(row),
          primerNombre: row.primerNombre ?? "",
          segundoNombre: row.segundoNombre ?? "",
          primerApellido: row.primerApellido ?? "",
          segundoApellido: row.segundoApellido ?? "",
          phone: row.telefono,
          doc: row.doc ?? "",
          email: row.email ?? "",
          notes: row.notes ?? "",
          visits: Number(row.visits ?? 0),
          active: row.activo,
          createdAt: row.fechaRegistro,
        })));
        setAppointments(appointmentRows);
      })
      .catch(error => {
        if (active) setLoadError(error instanceof ApiError ? error.message : "No se pudieron cargar los clientes.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const filtered = clients.filter(c => {
    const q = search.toLowerCase();
    const matchSearch = c.name.toLowerCase().includes(q) || c.phone.includes(search) || c.email.toLowerCase().includes(q) || c.doc.includes(search);
    const matchStatus = filterStatus === "Todos" || (filterStatus === "Activo" ? c.active : !c.active);
    return matchSearch && matchStatus;
  });

  const open = (mode: ModalMode, cl?: Client) => {
    setSelected(cl ?? null);
    if (mode === "create") setForm({ ...EMPTY });
    if (mode === "edit" && cl) setForm({
      primerNombre: cl.primerNombre,
      segundoNombre: cl.segundoNombre,
      primerApellido: cl.primerApellido,
      segundoApellido: cl.segundoApellido,
      phone: cl.phone,
      doc: cl.doc,
      email: cl.email,
      notes: cl.notes,
      active: cl.active,
    });
    setModal(mode);
  };

  const save = async () => {
    const primerNombre = form.primerNombre.trim();
    const primerApellido = form.primerApellido.trim();
    const phone = form.phone.trim();
    const email = form.email.trim();
    if (!primerNombre || !primerApellido || !phone || (email && !/\S+@\S+\.\S+/.test(email))) {
      toast.show("error", "Ingresa primer nombre, primer apellido, teléfono y un correo válido");
      return;
    }
    const now = toDatabaseDateTime();
    const nameParts = {
      primerNombre,
      segundoNombre: form.segundoNombre.trim(),
      primerApellido,
      segundoApellido: form.segundoApellido.trim(),
    };
    const fullName = joinFullName(nameParts);
    const row = {
      ...nameParts,
      telefono: phone,
      email,
      activo: form.active,
      fechaRegistro: modal === "edit" ? toDatabaseDateTime(selected?.createdAt) : now,
      doc: form.doc.trim(),
      notes: form.notes.trim(),
      visits: modal === "edit" ? selected?.visits ?? 0 : 0,
    };
    setSaving(true);
    try {
      if (modal === "create") {
        const id = nextPrefixedId("CL-", clients.map(client => client.id));
        const newRow: ClientApiRow = { id, ...row };
        await apiCreate<ClientApiRow>("cliente", newRow);
        setClients(current => [...current, {
          id,
          name: fullName,
          ...nameParts,
          phone,
          doc: form.doc.trim(),
          email,
          notes: form.notes.trim(),
          visits: 0,
          active: form.active,
          createdAt: now,
        }]);
      } else if (modal === "edit" && selected) {
        await apiUpdate("cliente", selected.id, row);
        setClients(current => current.map(client => client.id === selected.id ? {
          ...client,
          name: fullName,
          ...nameParts,
          phone,
          doc: form.doc.trim(),
          email,
          notes: form.notes.trim(),
          active: form.active,
        } : client));
      }
      setModal(null);
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo guardar el cliente.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (client: Client) => {
    setSaving(true);
    try {
      await apiUpdate("cliente", client.id, { activo: !client.active });
      setClients(current => current.map(item => item.id === client.id ? { ...item, active: !item.active } : item));
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo cambiar el estado.");
    } finally {
      setSaving(false);
    }
  };
  const deleteClient = async () => {
    if (!selected) return;
    const hasAppointments = appointments.some(appointment => appointment.clienteId === selected.id);
    setSaving(true);
    try {
      if (hasAppointments) {
        await apiUpdate("cliente", selected.id, { activo: false });
        setClients(current => current.map(client => client.id === selected.id ? { ...client, active: false } : client));
        toast.show("warning", "El cliente tiene citas asociadas; se inactivó para conservar el historial");
      } else {
        await apiDelete("cliente", selected.id);
        setClients(current => current.filter(client => client.id !== selected.id));
        toast.show("success", "Cliente eliminado");
      }
      setModal(null);
    } catch (error) {
      toast.show("error", error instanceof ApiError ? error.message : "No se pudo eliminar el cliente.");
    } finally {
      setSaving(false);
    }
  };
  const f = (k: "primerNombre" | "segundoNombre" | "primerApellido" | "segundoApellido" | "phone" | "doc" | "email" | "notes") => (v: string) => setForm(p => ({ ...p, [k]: v }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Clientes" desc="Directorio de clientes y su historial en el spa">
        <PrimaryBtn onClick={loading || saving ? undefined : () => open("create")}><IcoPlus /> Nuevo Cliente</PrimaryBtn>
      </PageHeader>
      {loadError && <Banner kind="error">{loadError}</Banner>}
      {loading && <Card style={{ padding: "20px", color: "#71717A", fontSize: "13px" }}>Cargando clientes...</Card>}

      {/* Summary cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "12px" }}>
        {[
          { label: "Total Clientes", val: clients.length, color: "#FCE8EE" },
          { label: "Clientes Activos", val: clients.filter(c => c.active).length, color: "#DCFCE7" },
          { label: "Visitas Totales", val: clients.reduce((a, c) => a + c.visits, 0), color: "#E0F2FE" },
          { label: "Clientes VIP (10+)", val: clients.filter(c => c.visits >= 10).length, color: "#FEF3C7" },
        ].map(s => (
          <div key={s.label} style={{ background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: "12px", padding: "16px 18px", boxShadow: "0px 4px 12px rgba(0,0,0,0.05)" }}>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: s.color, marginBottom: "10px" }} />
            <div style={{ fontSize: "22px", fontWeight: 700, color: "#221F20", fontFamily: "'Montserrat', sans-serif", lineHeight: 1 }}>{s.val}</div>
            <div style={{ fontSize: "11px", color: "#71717A", marginTop: "4px" }}>{s.label}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por nombre, documento, teléfono o email..." />
        <div style={{ display: "flex", gap: "6px" }}>
          {["Todos", "Activo", "Inactivo"].map(s => <FilterPill key={s} label={s} active={filterStatus === s} onClick={() => setFilterStatus(s)} />)}
        </div>
      </div>

      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Cliente</Th><Th>Documento</Th><Th>Teléfono</Th><Th>Visitas</Th><Th>Estado</Th><Th>Acciones</Th></tr></thead>
            <tbody>
              {filtered.map(c => (
                <tr key={c.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", c)} title="Ver detalle" />
                      <Avatar name={c.name} size={34} />
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{c.name}</div>
                        <div style={{ fontSize: "11px", color: "#71717A" }}>{c.email}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>{c.doc || "—"}</Td>
                  <Td>{c.phone}</Td>
                  <Td>
                    <span style={{ fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{c.visits}</span>
                    {c.visits >= 10 && <span style={{ marginLeft: "6px", fontSize: "10px", background: "#FEF3C7", color: "#B45309", padding: "2px 6px", borderRadius: "999px", fontWeight: 600 }}>VIP</span>}
                  </Td>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <button type="button" role="switch" aria-checked={c.active} aria-label="Cambiar estado" title="Cambiar estado" onClick={() => toggleStatus(c)} disabled={saving}
                        style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: c.active ? "#16A765" : "#D4D4D8", padding: "3px", cursor: "pointer", flexShrink: 0 }}>
                        <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: c.active ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                      </button>
                      <Badge label={c.active ? "Activo" : "Inactivo"} />
                    </div>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                      <IconBtn icon={<IcoEdit />} onClick={() => open("edit", c)} variant="primary" title="Editar" />
                      <IconBtn icon={<IcoTrash />} onClick={() => open("delete", c)} variant="danger" title="Eliminar" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create / Edit */}
      {(modal === "create" || modal === "edit") && (
        <Modal title={modal === "create" ? "Nuevo Cliente" : "Editar Cliente"} onClose={() => setModal(null)} wide>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
            <FormRow label="Primer nombre" required><Input value={form.primerNombre} onChange={f("primerNombre")} placeholder="Ej. María" /></FormRow>
            <FormRow label="Segundo nombre"><Input value={form.segundoNombre} onChange={f("segundoNombre")} placeholder="Ej. Alejandra" /></FormRow>
            <FormRow label="Primer apellido" required><Input value={form.primerApellido} onChange={f("primerApellido")} placeholder="Ej. López" /></FormRow>
            <FormRow label="Segundo apellido"><Input value={form.segundoApellido} onChange={f("segundoApellido")} placeholder="Ej. Castro" /></FormRow>
            <FormRow label="Teléfono" required><Input value={form.phone} onChange={f("phone")} placeholder="3000000000" /></FormRow>
            <FormRow label="Correo electrónico"><Input value={form.email} onChange={f("email")} placeholder="correo@gmail.com" type="email" /></FormRow>
            <FormRow label="Documento"><Input value={form.doc} onChange={f("doc")} placeholder="Número de documento" /></FormRow>
            <FormRow label="Observaciones"><Input value={form.notes} onChange={f("notes")} placeholder="Notas del cliente" /></FormRow>
            <FormRow label="Estado" required>
              <Select value={form.active ? "Activo" : "Inactivo"} onChange={status => setForm(current => ({ ...current, active: status === "Activo" }))} options={[
                { label: "Activo", value: "Activo" },
                { label: "Inactivo", value: "Inactivo" },
              ]} />
            </FormRow>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Registrar Cliente" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle de Cliente" onClose={() => setModal(null)}>
          <div style={{ display: "flex", alignItems: "center", gap: "14px", padding: "0 0 20px", borderBottom: "1px solid #E4E4E7", marginBottom: "12px" }}>
            <Avatar name={selected.name} size={52} />
            <div>
              <p style={{ fontSize: "16px", fontWeight: 700, color: "#221F20", fontFamily: "'Montserrat', sans-serif" }}>{selected.name}</p>
              <p style={{ fontSize: "12px", color: "#71717A" }}>Registrado el {selected.createdAt}</p>
            </div>
          </div>
          <DetailRow label="Primer nombre" value={selected.primerNombre || "—"} />
          <DetailRow label="Segundo nombre" value={selected.segundoNombre || "—"} />
          <DetailRow label="Primer apellido" value={selected.primerApellido || "—"} />
          <DetailRow label="Segundo apellido" value={selected.segundoApellido || "—"} />
          <DetailRow label="Teléfono" value={selected.phone || "—"} />
          <DetailRow label="Email" value={selected.email || "—"} />
          <DetailRow label="Documento" value={selected.doc || "—"} />
          <DetailRow label="Observaciones" value={selected.notes || "—"} />
          <DetailRow label="Estado" value={<Badge label={selected.active ? "Activo" : "Inactivo"} />} />
          <div style={{ padding: "12px 0", borderTop: "1px solid #E4E4E7" }}>
            <p style={{ fontSize: "13px", fontWeight: 700, marginBottom: "8px" }}>Historial de citas y servicios</p>
            {appointments.filter(appointment => appointment.clienteId === selected.id).length
              ? appointments.filter(appointment => appointment.clienteId === selected.id).map(appointment => <DetailRow key={appointment.id} label={new Date(appointment.fechaHoraInicio).toLocaleString("es-CO")} value={`${appointment.estado}${appointment.observaciones ? ` · ${appointment.observaciones}` : ""}`} />)
              : <p style={{ fontSize: "12px", color: "#71717A" }}>No hay atenciones registradas.</p>}
          </div>
          <DetailRow label="Fecha de registro" value={selected.createdAt} />
          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

      {/* Delete */}
      {modal === "delete" && selected && (
        <Modal title="Eliminar Cliente" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#B91C1C" }}><IcoTrash /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Eliminar a "{selected.name}"?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>Solo se podrá eliminar si no tiene citas, pagos o servicios asociados.</p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={deleteClient} confirmLabel="Sí, eliminar" danger />
        </Modal>
      )}
    </div>
  );
}
