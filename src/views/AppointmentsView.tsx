import { useCallback, useEffect, useState } from "react";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, FilterPill, Modal, FormRow, Input, Select, Textarea, ModalActions, DetailRow, Avatar, Th, Td, IcoPlus, IcoEdit, IcoEye, IcoDownload } from "../components/ui";
import { Banner, useToast } from "../components/feedback";
import { apiAccessConfig, apiList, apiSaveBooking, apiUpdate } from "../data/apiClient";
import { downloadCsv, type CitaRow, type CitaServicioRow, type ClienteRow, type HorarioEmpleadoRow, type ServicioRow } from "../data/prototypeDatabase";
import { DEFAULT_BUSINESS_HOURS, WEEKDAYS } from "../data/scheduling";
import { loadUserDirectory, type UserAccount } from "../data/userDirectory";
import { isEmployeeAccount } from "../data/auth";

type AppStatus = "Programada" | "Confirmada" | "Atendida" | "Cancelada" | "No asistió";

type Appointment = {
  id: string; client: string; phone: string; service: string[]; employee: string;
  date: string; time: string; status: AppStatus; obs: string;
  arrivalAt?: string | null;
  paymentStatus?: "Sin pago" | "Parcial" | "Pagada" | "Anulada";
  paidAmount?: number;
};

const STATUSES: AppStatus[] = ["Programada", "Confirmada", "Atendida", "Cancelada", "No asistió"];
const STATUS_COLORS: Record<AppStatus, { background: string; border: string; text: string; dot: string }> = {
  Programada: { background: "#E0F2FE", border: "#BAE6FD", text: "#0369A1", dot: "#0284C7" },
  Confirmada: { background: "#FEF3C7", border: "#FDE68A", text: "#B45309", dot: "#D97706" },
  Atendida: { background: "#DCFCE7", border: "#BBF7D0", text: "#15803D", dot: "#16A34A" },
  Cancelada: { background: "#FEE2E2", border: "#FECACA", text: "#B91C1C", dot: "#DC2626" },
  "No asistió": { background: "#FEE2E2", border: "#FECACA", text: "#B91C1C", dot: "#DC2626" },
};
type ClientOption = { id: string; name: string; phone: string };
const DAYS = WEEKDAYS;

function minutesOfDay(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function durationOf(services: string[], catalog: ServicioRow[]) {
  return services.reduce((total, name) => {
    const catalogDuration = Number(catalog.find(service => service.nombre === name)?.duracionEstimada);
    return total + Math.max(0, catalogDuration);
  }, 0);
}

const EMPTY = { client: "", service: [] as string[], employee: "", date: "", time: "", status: "Programada" as AppStatus, obs: "" };
type ModalMode = "create" | "edit" | "detail" | "status" | null;

export default function AppointmentsView() {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [serviceOptions, setServiceOptions] = useState<string[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<string[]>([]);
  const [clientOptions, setClientOptions] = useState<ClientOption[]>([]);
  const [serviceRows, setServiceRows] = useState<ServicioRow[]>([]);
  const [employeeRows, setEmployeeRows] = useState<UserAccount[]>([]);
  const [scheduleRows, setScheduleRows] = useState<HorarioEmpleadoRow[]>([]);
  const [businessHours, setBusinessHours] = useState(DEFAULT_BUSINESS_HOURS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [filterEmployee, setFilterEmployee] = useState("Todos");
  const [filterService, setFilterService] = useState("Todos");
  const [filterDate, setFilterDate] = useState("");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<Appointment | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [newStatus, setNewStatus] = useState<AppStatus>("Programada");
  const [newObs, setNewObs] = useState("");
  const [newArrivalAt, setNewArrivalAt] = useState("");
  const toast = useToast();

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [citaRows, relations, clients, services, users, schedules, hours] = await Promise.all([
        apiList<CitaRow>("cita"),
        apiList<CitaServicioRow>("cita_servicio"),
        apiList<ClienteRow>("cliente"),
        apiList<ServicioRow>("servicio"),
        loadUserDirectory(),
        apiList<HorarioEmpleadoRow>("horario_empleado"),
        apiAccessConfig<typeof DEFAULT_BUSINESS_HOURS>("eko-business-hours"),
      ]);
      const activeClients = clients.filter(client => client.activo).map(client => ({
        id: client.id,
        name: [client.primerNombre, client.segundoNombre, client.primerApellido, client.segundoApellido].filter(Boolean).join(" "),
        phone: client.telefono,
      }));
      const activeEmployees = users.filter(user => user.active && isEmployeeAccount(user));
      const clientById = new Map(activeClients.map(client => [client.id, client]));
      const employeeById = new Map(activeEmployees.map(user => [user.id, user]));
      const serviceById = new Map(services.map(service => [service.id, service]));
      const relationsByAppointment = new Map<number, CitaServicioRow[]>();
      relations.forEach(relation => relationsByAppointment.set(relation.citaId, [...(relationsByAppointment.get(relation.citaId) ?? []), relation]));
      setAppointments(citaRows.map(cita => {
        const assigned = relationsByAppointment.get(cita.id) ?? [];
        const client = clientById.get(cita.clienteId);
        const employee = assigned[0] ? employeeById.get(assigned[0].empleadoId) : undefined;
        const dateTime = String(cita.fechaHoraInicio).replace("T", " ");
        return {
          id: `C-${String(cita.id).padStart(3, "0")}`,
          client: client?.name ?? "",
          phone: client?.phone ?? "",
          service: assigned.map(relation => serviceById.get(relation.servicioId)?.nombre).filter((name): name is string => Boolean(name)),
          employee: employee?.name ?? "",
          date: dateTime.slice(0, 10),
          time: dateTime.slice(11, 16),
          status: cita.estado as AppStatus,
          obs: cita.observaciones ?? "",
          arrivalAt: cita.arrivalAt ?? null,
          paymentStatus: cita.paymentStatus as Appointment["paymentStatus"],
          paidAmount: Number(cita.paidAmount ?? 0),
        };
      }));
      setClientOptions(activeClients);
      setEmployeeOptions(activeEmployees.map(user => user.name));
      setServiceRows(services.filter(service => service.activo));
      setServiceOptions(services.filter(service => service.activo).map(service => service.nombre));
      setEmployeeRows(activeEmployees);
      setScheduleRows(schedules);
      setBusinessHours(hours ?? DEFAULT_BUSINESS_HOURS);
    } catch (loadError) {
      console.error("No se pudieron cargar las citas y sus dependencias.", loadError);
      setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar las citas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = appointments.filter(a => {
    const q = search.toLowerCase();
    const matchSearch = a.client.toLowerCase().includes(q) || a.service.join(", ").toLowerCase().includes(q) || a.employee.toLowerCase().includes(q);
    const matchStatus = filterStatus === "Todos" || a.status === filterStatus;
    const matchEmp = filterEmployee === "Todos" || a.employee === filterEmployee;
    const matchService = filterService === "Todos" || a.service.includes(filterService);
    const matchDate = !filterDate || a.date === filterDate;
    return matchSearch && matchStatus && matchEmp && matchService && matchDate;
  });

  const open = (mode: ModalMode, ap?: Appointment) => {
    setSelected(ap ?? null);
    if (mode === "create") setForm({ ...EMPTY, client: clientOptions[0]?.name ?? "", service: [serviceOptions[0] ?? ""], employee: employeeOptions[0] ?? "", status: "Programada", obs: "" });
    if (mode === "edit" && ap) setForm({ client: ap.client, service: [...ap.service], employee: ap.employee, date: ap.date, time: ap.time, status: ap.status, obs: ap.obs });
    if (mode === "status" && ap) {
      setNewStatus(ap.status);
      setNewObs(ap.obs);
      setNewArrivalAt(toDateTimeLocalInput(ap.arrivalAt));
    }
    setModal(mode);
  };

  const save = async () => {
    if (saving || loading) return;
    if (!form.client || !form.service.some(Boolean) || !form.employee || !form.date || !form.time) {
      toast.show("error", "Completa cliente, servicio, empleado, fecha y hora");
      return;
    }
    const bookingChanged = modal === "create" || !selected
      || selected.employee !== form.employee
      || selected.date !== form.date
      || selected.time !== form.time
      || selected.service.length !== form.service.length
      || selected.service.some((service, index) => service !== form.service[index]);

    if (bookingChanged) {
      const date = new Date(`${form.date}T12:00:00`);
      if (Number.isNaN(date.getTime()) || !/^\d{2}:\d{2}$/.test(form.time)) {
        toast.show("error", "Ingresa una fecha y hora válidas");
        return;
      }

      const day = DAYS[(date.getDay() + 6) % 7];
      if (!businessHours.days.includes(day)) {
        toast.show("error", `El establecimiento no atiende los ${day.toLowerCase()}`);
        return;
      }

      const selectedEmployee = employeeRows.find(employee => employee.name === form.employee);
      const schedule = selectedEmployee && scheduleRows.find(row =>
        row.empleadoId === selectedEmployee.id && row.diaSemana === DAYS.indexOf(day) + 1 && row.activo
      );
      if (!schedule) {
        toast.show("error", `${form.employee} no tiene un horario activo asignado para el ${day.toLowerCase()}`);
        return;
      }

      const duration = durationOf(form.service, serviceRows);
      if (duration <= 0) {
        toast.show("error", "No se pudo determinar la duración de los servicios seleccionados");
        return;
      }
      const start = minutesOfDay(form.time);
      const end = start + duration;
      if (start < minutesOfDay(businessHours.open) || end > minutesOfDay(businessHours.close)) {
        toast.show("error", "La cita debe estar dentro del horario de atención del establecimiento");
        return;
      }
      if (start < minutesOfDay(schedule.horarioInicio) || end > minutesOfDay(schedule.horarioFin)) {
        toast.show("error", `La cita debe estar dentro del turno de ${form.employee}`);
        return;
      }

      const overlaps = appointments.some(appointment => {
        if (appointment.id === selected?.id
          || appointment.employee !== form.employee
          || appointment.date !== form.date
          || appointment.status === "Cancelada"
          || appointment.status === "No asistió") return false;
        const otherStart = minutesOfDay(appointment.time);
        const otherEnd = otherStart + durationOf(appointment.service, serviceRows);
        return start < otherEnd && otherStart < end;
      });
      if (overlaps) {
      toast.show("error", "El empleado ya tiene una cita que se cruza con ese horario");
        return;
      }
    }

    const client = clientOptions.find(option => option.name === form.client);
    const employee = employeeRows.find(option => option.name === form.employee);
    if (!client || !employee) {
      toast.show("error", "Selecciona un cliente y un empleado que existan en el sistema");
      return;
    }

    let offsetMinutes = 0;
    const assignedServices = form.service.flatMap(name => {
      const service = serviceRows.find(item => item.nombre === name);
      if (!service) return [];
      const duration = Number(service.duracionEstimada);
      const assignment = {
        servicioId: service.id,
        empleadoId: employee.id,
        inicioPlanificado: localDateTime(form.date, form.time, offsetMinutes),
        finPlanificado: localDateTime(form.date, form.time, offsetMinutes + duration),
        duracionAplicada: duration,
        precioAplicado: Number(service.precio),
      };
      offsetMinutes += duration;
      return [assignment];
    });
    if (assignedServices.length !== form.service.length) {
      toast.show("error", "Uno de los servicios seleccionados ya no está disponible");
      return;
    }

    setSaving(true);
    try {
      const appointmentData: Partial<CitaRow> = {
        clienteId: client.id,
        ...(modal === "create" ? { fechaCreacion: localDateTime(new Date().toISOString().slice(0, 10), "00:00", 0) } : {}),
        fechaHoraInicio: localDateTime(form.date, form.time, 0),
        estado: form.status,
        observaciones: form.obs,
        paymentStatus: selected?.paymentStatus ?? "Sin pago",
        paidAmount: selected?.paidAmount ?? 0,
      };
      const id = modal === "edit" && selected ? Number(selected.id.replace(/\D/g, "")) : undefined;
      await apiSaveBooking(appointmentData, assignedServices, id);
      await refresh();
      toast.show("success", modal === "create" ? "Cita registrada correctamente" : "Cita actualizada correctamente");
    } catch (saveError) {
      console.error("No se pudo guardar la cita.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo guardar la cita");
    } finally {
      setSaving(false);
    }
    setModal(null);
  };

  const saveStatus = async () => {
    if (!selected || saving) return;
    if (newStatus === "Atendida" && !newArrivalAt) {
      toast.show("error", "Registra la fecha y hora de llegada del cliente");
      return;
    }
    setSaving(true);
    try {
      await apiUpdate("cita", Number(selected.id.replace(/\D/g, "")), {
        estado: newStatus,
        observaciones: newObs,
        ...(newStatus === "Atendida" ? { arrivalAt: toDatabaseDateTimeInput(newArrivalAt) } : {}),
      });
      await refresh();
      toast.show("success", "Estado de la cita actualizado");
    } catch (saveError) {
      console.error("No se pudo cambiar el estado de la cita.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo cambiar el estado");
    } finally {
      setSaving(false);
    }
    setModal(null);
  };

  const f = (k: "client" | "employee" | "date" | "time" | "obs") => (v: string) => setForm(p => ({ ...p, [k]: v }));
  const toggleService = (service: string) => setForm(current => ({
    ...current,
    service: current.service.includes(service)
      ? current.service.length > 1 ? current.service.filter(item => item !== service) : current.service
      : [...current.service, service],
  }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Gestión de Citas" desc="Registra, consulta y gestiona todas las citas del establecimiento">
        <GhostBtn onClick={() => downloadCsv("eko-citas", filtered.map(appointment => ({
          Cliente: appointment.client, Telefono: appointment.phone,
          Servicios: appointment.service.join(" / "), Empleado: appointment.employee,
          Fecha: appointment.date, Hora: appointment.time, Estado: appointment.status,
          Observaciones: appointment.obs,
        })))}><IcoDownload /> Exportar CSV</GhostBtn>
        <PrimaryBtn onClick={() => open("create")}><IcoPlus /> Nueva Cita</PrimaryBtn>
      </PageHeader>
      {loading && <Banner kind="info">Cargando citas y disponibilidad...</Banner>}
      {error && <Banner kind="error">{error}</Banner>}

      {/* Status summary pills */}
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        {([["Todas", appointments.length], ["Programada", appointments.filter(a => a.status === "Programada").length], ["Confirmada", appointments.filter(a => a.status === "Confirmada").length], ["Atendida", appointments.filter(a => a.status === "Atendida").length], ["Cancelada", appointments.filter(a => a.status === "Cancelada").length]] as [string, number][]).map(([s, count]) => (
          <button key={s} onClick={() => setFilterStatus(s === "Todas" ? "Todos" : s)}
            style={{ padding: "6px 10px", borderRadius: "8px", fontSize: "11px", lineHeight: 1.2, fontWeight: 500, border: (filterStatus === "Todos" && s === "Todas") || filterStatus === s ? "1.5px solid #E88099" : "1px solid #E4E4E7", background: (filterStatus === "Todos" && s === "Todas") || filterStatus === s ? "#FCE8EE" : "#FFFFFF", color: (filterStatus === "Todos" && s === "Todas") || filterStatus === s ? "#B8405E" : "#71717A", cursor: "pointer", display: "flex", gap: "6px", alignItems: "center" }}>
            {s} <span style={{ fontSize: "11px", fontWeight: 700 }}>{count}</span>
          </button>
        ))}
      </div>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por cliente, servicio o empleado..." />
        <input aria-label="Filtrar citas por fecha" type="date" value={filterDate} onChange={event => setFilterDate(event.target.value)} style={{ minHeight: "38px", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "0 10px", color: "#52525B", font: "inherit" }} />
        <Select value={filterService} onChange={setFilterService} options={[{ label: "Todos los servicios", value: "Todos" }, ...[...new Set(appointments.flatMap(appointment => appointment.service))].map(service => ({ label: service, value: service }))]} />
        <div style={{ display: "flex", gap: "6px" }}>
          {["Todos", ...employeeOptions].map(e => <FilterPill key={e} label={e === "Todos" ? "Todas" : e.split(" ")[0]} active={filterEmployee === e} onClick={() => setFilterEmployee(e)} />)}
        </div>
      </div>

      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Cliente</Th><Th>Servicio</Th><Th>Empleado</Th><Th>Fecha</Th><Th>Hora</Th><Th>Estado de cita</Th><Th>Pago de la cita</Th><Th>Acciones</Th></tr></thead>
            <tbody>
              {!loading && filtered.map(a => (
                <tr key={a.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", a)} title="Ver detalle" />
                      <Avatar name={a.client} size={32} />
                      <div>
                        <div style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{a.client}</div>
                        <div style={{ fontSize: "11px", color: "#71717A" }}>{a.phone}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>{a.service.join(", ")}</Td>
                  <Td>{a.employee}</Td>
                  <Td>{a.date}</Td>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>{a.time}</Td>
                  <Td>
                    <button type="button" aria-label={`Cambiar estado de la cita de ${a.client}`} onClick={() => open("status", a)}
                      style={{ display: "inline-flex", alignItems: "center", gap: "7px", padding: "5px 10px", border: `1px solid ${STATUS_COLORS[a.status].border}`, borderRadius: "999px", background: STATUS_COLORS[a.status].background, boxShadow: "0 1px 2px rgba(0,0,0,0.04)", cursor: "pointer" }}>
                      <span aria-hidden="true" style={{ width: "7px", height: "7px", borderRadius: "50%", background: STATUS_COLORS[a.status].dot, boxShadow: `0 0 0 3px ${STATUS_COLORS[a.status].border}`, flexShrink: 0 }} />
                      <span style={{ color: STATUS_COLORS[a.status].text, fontSize: "11px", fontWeight: 700 }}>{a.status}</span>
                      <span aria-hidden="true" style={{ color: STATUS_COLORS[a.status].text, fontSize: "10px", marginLeft: "2px" }}>▾</span>
                    </button>
                  </Td>
                  <Td><Badge label={a.paymentStatus ?? "Sin pago"} /></Td>
                  <Td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                      <IconBtn icon={<IcoEdit />} onClick={() => open("edit", a)} variant="primary" title="Editar" />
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
        <Modal title={modal === "create" ? "Nueva Cita" : "Editar Cita"} onClose={() => setModal(null)} wide>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Cliente" required>
                <Select value={clientOptions.find(client => client.name === form.client)?.id ?? ""} onChange={id => {
                  const client = clientOptions.find(option => option.id === id);
                  setForm(current => ({ ...current, client: client?.name ?? "" }));
                }} options={clientOptions.map(client => ({ label: client.name, value: client.id }))} />
              </FormRow>
              <FormRow label="Estado" required>
                <Select value={form.status} onChange={status => setForm(current => ({ ...current, status: status as AppStatus }))} options={STATUSES.map(status => ({ label: status, value: status }))} />
              </FormRow>
            </div>
            <FormRow label="Servicios" required>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                {serviceOptions.map(service => (
                  <label key={service} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "9px 10px", border: "1px solid #E4E4E7", borderRadius: "8px", fontSize: "12px", color: "#221F20", cursor: "pointer" }}>
                    <input type="checkbox" checked={form.service.includes(service)} onChange={() => toggleService(service)} />
                    {service}
                  </label>
                ))}
              </div>
              {serviceOptions.length === 0 && <p style={{ fontSize: "12px", color: "#71717A" }}>No hay servicios activos en el catálogo para asignar a una cita.</p>}
            </FormRow>
              <FormRow label="Empleado" required>
              <Select value={form.employee} onChange={f("employee")} options={employeeOptions.map(e => ({ label: e, value: e }))} />
            </FormRow>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Fecha" required><Input value={form.date} onChange={f("date")} type="date" /></FormRow>
              <FormRow label="Hora de inicio" required><Input value={form.time} onChange={f("time")} type="time" /></FormRow>
            </div>
            <FormRow label="Observaciones"><Textarea value={form.obs} onChange={f("obs")} placeholder="Observaciones de la cita..." /></FormRow>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Registrar Cita" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle de Cita" onClose={() => setModal(null)}>
          <DetailRow label="Cliente" value={selected.client} />
          <DetailRow label="Teléfono" value={selected.phone} />
          <DetailRow label="Servicios" value={selected.service.join(", ")} />
          <DetailRow label="Empleado" value={selected.employee} />
          <DetailRow label="Fecha" value={selected.date} />
          <DetailRow label="Hora" value={selected.time} />
          <DetailRow label="Estado" value={<Badge label={selected.status} />} />
          {selected.arrivalAt && <DetailRow label="Llegada del cliente" value={formatDateTime(selected.arrivalAt)} />}
          <DetailRow label="Estado del pago" value={<Badge label={selected.paymentStatus ?? "Sin pago"} />} />
          {typeof selected.paidAmount === "number" && <DetailRow label="Abonado" value={`$${selected.paidAmount.toLocaleString("es-CO")}`} />}
          {selected.obs && (
            <div style={{ marginTop: "14px", padding: "12px", background: "#F9F9FB", borderRadius: "8px" }}>
              <p style={{ fontSize: "11px", color: "#71717A", fontWeight: 600, marginBottom: "4px" }}>OBSERVACIONES</p>
              <p style={{ fontSize: "13px", color: "#221F20", lineHeight: 1.6 }}>{selected.obs}</p>
            </div>
          )}
          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

      {/* Change Status */}
      {modal === "status" && selected && (
        <Modal title="Cambiar Estado de Cita" onClose={() => setModal(null)}>
          <p style={{ fontSize: "13px", color: "#71717A", marginBottom: "16px" }}>
            Cita de <strong style={{ color: "#221F20" }}>{selected.client}</strong> — {selected.service.join(", ")}, {selected.date} {selected.time}
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "16px" }}>
            {STATUSES.map(s => (
              <label key={s} onClick={() => {
                setNewStatus(s);
                if (s === "Atendida" && !newArrivalAt) setNewArrivalAt(currentDateTimeLocalInput());
              }}
                style={{ display: "flex", alignItems: "center", gap: "12px", padding: "10px 14px", border: `1.5px solid ${newStatus === s ? "#E88099" : "#E4E4E7"}`, borderRadius: "10px", cursor: "pointer", background: newStatus === s ? "#FCE8EE" : "#FAFAFA" }}>
                <div style={{ width: "16px", height: "16px", borderRadius: "50%", border: `2px solid ${newStatus === s ? "#E88099" : "#E4E4E7"}`, background: newStatus === s ? "#E88099" : "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {newStatus === s && <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#FFFFFF" }} />}
                </div>
                <Badge label={s} />
              </label>
            ))}
          </div>
          {newStatus === "Atendida" && (
            <>
              <FormRow label="Fecha y hora de llegada" required>
                <Input type="datetime-local" value={newArrivalAt} onChange={setNewArrivalAt} />
              </FormRow>
              <FormRow label="Observaciones del servicio prestado">
                <Textarea value={newObs} onChange={setNewObs} placeholder="Describe el servicio realizado, observaciones y resultado..." rows={3} />
              </FormRow>
            </>
          )}
          <ModalActions onClose={() => setModal(null)} onConfirm={saveStatus} confirmLabel="Confirmar Estado" />
        </Modal>
      )}
    </div>
  );
}

function localDateTime(date: string, time: string, offsetMinutes: number) {
  const [hours, minutes] = time.split(":").map(Number);
  const value = new Date(`${date}T00:00:00`);
  value.setMinutes(hours * 60 + minutes + offsetMinutes);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:00`;
}

function toDateTimeLocalInput(value?: string | null) {
  if (!value) return "";
  return value.replace(" ", "T").slice(0, 16);
}

function currentDateTimeLocalInput() {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function toDatabaseDateTimeInput(value: string) {
  return `${value.replace("T", " ")}:00`;
}

function formatDateTime(value: string) {
  return new Date(value.replace(" ", "T")).toLocaleString("es-CO");
}
