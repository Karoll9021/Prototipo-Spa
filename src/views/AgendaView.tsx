import { Fragment, useCallback, useEffect, useState } from "react";
import { Banner, useToast } from "../components/feedback";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, Modal, FormRow, Input, Select, ModalActions, DetailRow, Th, Td, IcoPlus, IcoEdit, IcoEye } from "../components/ui";
import { apiCreate, apiDelete, apiList, apiUpdate } from "../data/apiClient";
import { loadUserDirectory } from "../data/userDirectory";
import type { CitaRow, CitaServicioRow, ClienteRow, HorarioEmpleadoRow, ServicioRow } from "../data/prototypeDatabase";
import { WEEKDAYS, type EmployeeSchedule } from "../data/scheduling";
import { isEmployeeAccount } from "../data/auth";

const DAYS = WEEKDAYS;

type Schedule = EmployeeSchedule & { employeeId: string; rows: HorarioEmpleadoRow[] };
type Appointment = { id: string; client: string; service: string[]; employee: string; date: string; time: string; status: string };
const EMPTY = { employee: "", days: [] as string[], startTime: "08:00", endTime: "17:00" };
type ModalMode = "create" | "edit" | "detail" | null;

function mondayOfWeek(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  return monday;
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function AgendaView() {
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<string[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterEmployee, setFilterEmployee] = useState("Todos");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [weekStart, setWeekStart] = useState(() => mondayOfWeek(new Date()));
  const [selectedScheduleCell, setSelectedScheduleCell] = useState<{ employee: string; date: string } | null>(null);
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<Schedule | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const toast = useToast();

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [users, scheduleRows, citaRows, citaServiceRows, clients, services] = await Promise.all([
        loadUserDirectory(),
        apiList<HorarioEmpleadoRow>("horario_empleado"),
        apiList<CitaRow>("cita"),
        apiList<CitaServicioRow>("cita_servicio"),
        apiList<ClienteRow>("cliente"),
        apiList<ServicioRow>("servicio"),
      ]);
      const activeEmployees = users.filter(user => user.active && isEmployeeAccount(user));
      setEmployeeOptions(activeEmployees.map(user => user.name));
      const usersById = new Map(activeEmployees.map(user => [user.id, user]));
      const grouped = new Map<string, Schedule>();
      for (const row of scheduleRows) {
        const user = usersById.get(row.empleadoId);
        if (!user) continue;
        const current = grouped.get(row.empleadoId) ?? {
          id: `H-${row.empleadoId}`,
          employeeId: row.empleadoId,
          employee: user.name,
          days: [],
          startTime: row.horarioInicio.slice(0, 5),
          endTime: row.horarioFin.slice(0, 5),
          active: row.activo,
          rows: [],
        };
        const day = DAYS[row.diaSemana - 1];
        if (day && !current.days.includes(day)) current.days.push(day);
        current.rows.push(row);
        current.active = current.active || row.activo;
        grouped.set(row.empleadoId, current);
      }
      setSchedules([...grouped.values()]);

      const clientById = new Map(clients.map(client => [client.id, [client.primerNombre, client.segundoNombre, client.primerApellido, client.segundoApellido].filter(Boolean).join(" ")]));
      const serviceById = new Map(services.map(service => [service.id, service.nombre]));
      const appointmentsById = new Map(citaRows.map(row => [row.id, row]));
      const appointmentsByEmployee = new Map<string, Appointment>();
      for (const relation of citaServiceRows) {
        const cita = appointmentsById.get(relation.citaId);
        const employee = usersById.get(relation.empleadoId);
        if (!cita || !employee) continue;
        const key = `${cita.id}:${employee.id}`;
        const current = appointmentsByEmployee.get(key);
        if (current) {
          const serviceName = serviceById.get(relation.servicioId);
          if (serviceName) current.service.push(serviceName);
          continue;
        }
        const serviceName = serviceById.get(relation.servicioId);
        if (!serviceName) continue;
        const dateTime = String(cita.fechaHoraInicio).replace("T", " ");
        appointmentsByEmployee.set(key, {
          id: key,
          client: clientById.get(cita.clienteId) ?? "",
          service: [serviceName],
          employee: employee.name,
          date: dateTime.slice(0, 10),
          time: dateTime.slice(11, 16),
          status: cita.estado,
        });
      }
      setAppointments([...appointmentsByEmployee.values()]);
      setError("");
    } catch (loadError) {
      console.error("No se pudo cargar la agenda.", loadError);
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar la agenda.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = schedules.filter(s =>
    s.employee.toLowerCase().includes(search.toLowerCase())
    && (filterEmployee === "Todos" || s.employee === filterEmployee)
    && (filterStatus === "Todos" || (filterStatus === "Activo" ? s.active : !s.active))
  );
  const weekDates = DAYS.map((_, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    return date;
  });
  const visibleWeekEmployees = employeeOptions.filter(employee => filterEmployee === "Todos" || employee === filterEmployee);
  const dailyAppointments = selectedScheduleCell
    ? appointments.filter(appointment => appointment.employee === selectedScheduleCell.employee && appointment.date === selectedScheduleCell.date)
      .sort((left, right) => left.time.localeCompare(right.time))
    : [];
  const open = (mode: ModalMode, sc?: Schedule) => {
    setSelected(sc ?? null);
    if (mode === "create") setForm({ ...EMPTY, employee: employeeOptions[0] ?? "", days: [] });
    if (mode === "edit" && sc) setForm({ employee: sc.employee, days: [...sc.days], startTime: sc.startTime, endTime: sc.endTime });
    setModal(mode);
  };

  const save = async () => {
    if (!form.employee || form.days.length === 0 || form.startTime >= form.endTime) {
      toast.show("error", "Selecciona el empleado, al menos un día y un rango de horas válido");
      return;
    }
    const employee = (await loadUserDirectory()).find(user => user.name === form.employee);
    if (!employee) {
      toast.show("error", "No se encontró la cuenta del empleado seleccionado");
      return;
    }

    try {
      const previousRows = modal === "edit" ? selected?.rows ?? [] : [];
      const daysByIndex = new Map(previousRows.map(row => [row.diaSemana, row]));
      const updatedDays = new Set(form.days.map(day => DAYS.indexOf(day) + 1));
      for (const row of previousRows) {
        if (!updatedDays.has(row.diaSemana)) await apiDelete("horario_empleado", row.id);
      }
      for (const day of form.days) {
        const diaSemana = DAYS.indexOf(day) + 1;
        const row = {
          empleadoId: employee.id,
          diaSemana,
          horarioInicio: form.startTime,
          horarioFin: form.endTime,
          activo: true,
        };
        const existing = daysByIndex.get(diaSemana);
        if (existing) await apiUpdate("horario_empleado", existing.id, row);
        else await apiCreate("horario_empleado", row);
      }
      await refresh();
      toast.show("success", "Horario guardado correctamente");
    } catch (saveError) {
      console.error("No se pudo guardar el horario.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo guardar el horario");
    }
    setModal(null);
  };

  const toggleDay = (day: string) =>
    setForm(p => ({ ...p, days: p.days.includes(day) ? p.days.filter(d => d !== day) : [...p.days, day] }));

  const f = (k: "employee" | "startTime" | "endTime") => (v: string) => setForm(p => ({ ...p, [k]: v }));
  const changeWeek = (offset: number) => {
    setSelectedScheduleCell(null);
    setWeekStart(current => {
      const next = new Date(current);
      next.setDate(next.getDate() + offset * 7);
      return next;
    });
  };
  const weekRange = `${weekDates[0].toLocaleDateString("es-CO", { day: "numeric", month: "short" })} – ${weekDates[6].toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Horarios de Empleados" desc="Configura turnos laborales; las citas se crean y administran en Gestión de Citas.">
        <PrimaryBtn onClick={() => open("create")}><IcoPlus /> Asignar Horario</PrimaryBtn>
      </PageHeader>
      {loading && <Banner kind="info">Cargando horarios...</Banner>}
      {error && <Banner kind="error">{error}</Banner>}

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "end" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por empleado..." />
        <div style={{ minWidth: "180px" }}>
          <FormRow label="Empleado">
            <Select value={filterEmployee} onChange={setFilterEmployee} options={[{ label: "Todos los empleados", value: "Todos" }, ...employeeOptions.map(name => ({ label: name, value: name }))]} />
          </FormRow>
        </div>
        <div style={{ minWidth: "150px" }}>
          <FormRow label="Estado del horario">
            <Select value={filterStatus} onChange={setFilterStatus} options={[
              { label: "Todos", value: "Todos" },
              { label: "Activo", value: "Activo" },
              { label: "Inactivo", value: "Inactivo" },
            ]} />
          </FormRow>
        </div>
      </div>

      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Empleado</Th><Th>Días asignados</Th><Th>Hora inicio</Th><Th>Hora fin</Th><Th>Acciones</Th></tr></thead>
            <tbody>
              {!loading && filtered.map(s => (
                <tr key={s.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", s)} title="Ver detalle" />
                      {s.employee}
                    </div>
                  </Td>
                  <Td>
                    <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                      {s.days.map(d => <span key={d} style={{ fontSize: "10px", padding: "2px 7px", borderRadius: "999px", background: "#FCE8EE", color: "#B8405E", fontWeight: 600 }}>{d.slice(0, 3)}</span>)}
                    </div>
                  </Td>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>{s.startTime}</Td>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>{s.endTime}</Td>
                  <Td>
                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
                      <IconBtn icon={<IcoEdit />} onClick={() => open("edit", s)} variant="primary" title="Editar" />
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Weekly grid view */}
      <Card>
        <div style={{ padding: "18px 24px", borderBottom: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "15px", fontWeight: 600, color: "#221F20" }}>Agenda semanal</h2>
            <p style={{ fontSize: "12px", color: "#71717A", marginTop: "4px" }}>{weekRange} · Selecciona un día para consultar sus citas.</p>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <GhostBtn onClick={() => changeWeek(-1)}>‹ Semana anterior</GhostBtn>
            <GhostBtn onClick={() => changeWeek(1)}>Semana siguiente ›</GhostBtn>
          </div>
        </div>
        <div style={{ padding: "20px 24px", overflowX: "auto" }}>
          <div style={{ display: "grid", gridTemplateColumns: `120px repeat(7, 1fr)`, gap: "6px", minWidth: "700px" }}>
            <div />
            {DAYS.map((day, index) => {
              return (
                <div key={day} style={{ borderRadius: "8px", color: "#71717A", textAlign: "center", fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", padding: "6px 2px", display: "flex", flexDirection: "column", gap: "3px" }}>
                  <span>{day.slice(0, 3)}</span>
                  <span>{weekDates[index].toLocaleDateString("es-CO", { day: "numeric" })}</span>
                </div>
              );
            })}
            {visibleWeekEmployees.map(emp => {
              return (
                <Fragment key={emp}>
                  <div style={{ fontSize: "12px", fontWeight: 500, color: "#221F20", paddingTop: "8px", paddingRight: "8px", display: "flex", alignItems: "flex-start" }}>{emp.split(" ")[0]}</div>
                  {DAYS.map((d, index) => {
                    const sc = schedules.find(s => s.employee === emp && s.days.includes(d));
                    const on = Boolean(sc?.active);
                    return (
                      <button type="button" key={d} onClick={() => setSelectedScheduleCell({ employee: emp, date: dateKey(weekDates[index]) })} title={sc ? `${sc.startTime}–${sc.endTime}${sc.active ? "" : " · Inactivo"} · Ver citas` : "Sin horario · Ver citas"} aria-label={`Ver citas de ${emp} el ${weekDates[index].toLocaleDateString("es-CO")}`} style={{ height: "40px", borderRadius: "8px", background: on ? "#FCE8EE" : "#F9F9FB", border: `1px solid ${selectedScheduleCell?.employee === emp && selectedScheduleCell.date === dateKey(weekDates[index]) ? "#B8405E" : on ? "#F0C4D0" : "#E4E4E7"}`, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                        {sc && <span style={{ fontSize: "10px", color: on ? "#B8405E" : "#A1A1AA", fontWeight: 700 }}>{sc.startTime}–{sc.endTime.slice(0, 5)}</span>}
                      </button>
                    );
                  })}
                </Fragment>
              );
            })}
          </div>
        </div>
        {selectedScheduleCell && (
          <div style={{ borderTop: "1px solid #E4E4E7", padding: "18px 24px" }}>
            <h3 style={{ fontSize: "14px", fontWeight: 600, color: "#221F20", marginBottom: "12px" }}>
              Citas de {selectedScheduleCell.employee} · {new Date(`${selectedScheduleCell.date}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" })}
            </h3>
            {dailyAppointments.length ? (
              <div style={{ display: "grid", gap: "8px" }}>
                {dailyAppointments.map(appointment => (
                  <div key={appointment.id} style={{ display: "grid", gridTemplateColumns: "70px minmax(0, 1fr) auto", gap: "12px", alignItems: "center", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "10px 12px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: "#B8405E" }}>{appointment.time}</span>
                    <div>
                      <div style={{ fontSize: "12px", fontWeight: 600, color: "#221F20" }}>{appointment.client}</div>
                      <div style={{ fontSize: "11px", color: "#71717A", marginTop: "3px" }}>{appointment.service.join(", ")}</div>
                    </div>
                    <Badge label={appointment.status} />
                  </div>
                ))}
              </div>
            ) : <p style={{ fontSize: "12px", color: "#71717A" }}>No hay citas programadas para este día.</p>}
          </div>
        )}
      </Card>

      {/* Create / Edit */}
      {(modal === "create" || modal === "edit") && (
        <Modal title={modal === "create" ? "Asignar Horario" : "Editar Horario"} onClose={() => setModal(null)} wide>
          <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <FormRow label="Empleado" required>
              <Select value={form.employee} onChange={f("employee")} options={employeeOptions.map(e => ({ label: e, value: e }))} />
            </FormRow>
            <FormRow label="Días de atención" required>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {DAYS.map(d => {
                  const on = form.days.includes(d);
                  return (
                    <button key={d} type="button" onClick={() => toggleDay(d)}
                      style={{ padding: "7px 14px", borderRadius: "8px", fontSize: "12px", fontWeight: 600, border: `1.5px solid ${on ? "#E88099" : "#E4E4E7"}`, background: on ? "#FCE8EE" : "#FAFAFA", color: on ? "#B8405E" : "#71717A", cursor: "pointer", transition: "all 0.15s" }}>
                      {d}
                    </button>
                  );
                })}
              </div>
            </FormRow>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Hora de inicio" required><Input value={form.startTime} onChange={f("startTime")} type="time" /></FormRow>
              <FormRow label="Hora de fin" required><Input value={form.endTime} onChange={f("endTime")} type="time" /></FormRow>
            </div>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" ? "Asignar Horario" : "Guardar Cambios"} />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle del Horario" onClose={() => setModal(null)}>
            <DetailRow label="Empleado" value={selected.employee} />
          <DetailRow label="Hora inicio" value={selected.startTime} />
          <DetailRow label="Hora fin" value={selected.endTime} />
          <DetailRow label="Días asignados" value={
            <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", justifyContent: "flex-end" }}>
              {selected.days.map(d => <span key={d} style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "999px", background: "#FCE8EE", color: "#B8405E", fontWeight: 600 }}>{d}</span>)}
            </div>
          } />
          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

    </div>
  );
}
