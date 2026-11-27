import { useEffect, useState } from "react";
import { Banner } from "../components/feedback";
import { Badge, Card, DetailRow, FilterPill, Modal, PageHeader, SearchInput, Th, Td } from "../components/ui";
import type { UserSession } from "../data/auth";
import { apiMe, apiMeAppointments, apiMeSchedules, apiMeServices } from "../data/apiClient";
import { WEEKDAYS } from "../data/scheduling";

type EmployeeAppointment = {
  id: string;
  appointmentId: number;
  client: string;
  phone: string;
  service: string[];
  employee: string;
  date: string;
  time: string;
  sortTime: number;
  status: string;
  obs: string;
  arrivalAt: string | null;
  price: number;
  paidAmount?: number;
  paymentStatus: string;
};

type AppointmentServiceRow = {
  citaId: number;
  fechaHoraInicio: string;
  estado: string;
  observaciones: string | null;
  arrivalAt: string | null;
  paymentStatus: string;
  paidAmount: number;
  cliente: string;
  telefono: string | null;
  servicio: string;
  precioAplicado: number;
};
type EmployeeProfile = { specialties: string[] };
type EmployeeService = { id: number; nombre: string; desc: string | null; duracionEstimada: number; precio: number; specialty: string; activo: boolean };
type EmployeeSchedule = { id: number; diaSemana: number; horarioInicio: string; horarioFin: string; activo: boolean };

function formatCurrency(value: number) {
  return `$${value.toLocaleString("es-CO")}`;
}

export default function EmployeeAppointmentsView({ session, title = "Mis citas" }: { session: UserSession; title?: string }) {
  const [appointments, setAppointments] = useState<EmployeeAppointment[]>([]);
  const [specialties, setSpecialties] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<EmployeeService[]>([]);
  const [schedules, setSchedules] = useState<EmployeeSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Todas");
  const [selected, setSelected] = useState<EmployeeAppointment | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");

    Promise.all([
      apiMe<EmployeeProfile>(),
      apiMeAppointments<AppointmentServiceRow>(),
      apiMeSchedules<EmployeeSchedule>(),
      apiMeServices<EmployeeService>(),
    ]).then(([profile, appointmentRows, scheduleRows, services]) => {
      if (!active) return;
      const byAppointment = new Map<number, EmployeeAppointment>();
      for (const row of appointmentRows) {
        const appointment = byAppointment.get(row.citaId);
        if (appointment) {
          appointment.service.push(row.servicio);
          appointment.price += Number(row.precioAplicado);
          continue;
        }
        const startsAt = new Date(row.fechaHoraInicio.replace(" ", "T"));
        byAppointment.set(row.citaId, {
          id: `C-${String(row.citaId).padStart(3, "0")}`,
          appointmentId: row.citaId,
          client: row.cliente,
          phone: row.telefono ?? "",
          service: [row.servicio],
          employee: session.name,
          date: Number.isNaN(startsAt.getTime()) ? row.fechaHoraInicio : startsAt.toLocaleDateString("es-CO"),
          time: Number.isNaN(startsAt.getTime()) ? "" : startsAt.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" }),
          sortTime: startsAt.getTime(),
          status: row.estado,
          obs: row.observaciones ?? "",
          arrivalAt: row.arrivalAt ?? null,
          price: Number(row.precioAplicado),
          paidAmount: Number(row.paidAmount),
          paymentStatus: row.paymentStatus,
        });
      }
      setAppointments([...byAppointment.values()].sort((left, right) =>
        left.sortTime - right.sortTime
      ));
      setSpecialties(Array.isArray(profile.specialties) ? profile.specialties : []);
      setCatalog(services);
      setSchedules(scheduleRows);
    }).catch(loadError => {
      if (!active) return;
      console.error("No se pudo cargar la actividad del empleado.", loadError);
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar la información.");
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => { active = false; };
  }, [session.id, session.name]);

  const ownAppointments = appointments;
  const ownServices = catalog;
  const ownHistory = ownAppointments
    .filter(appointment => appointment.status === "Atendida")
    .slice()
    .reverse();
  const ownSales = ownAppointments
    .filter(appointment => ["Pagada", "Parcial"].includes(appointment.paymentStatus))
    .map(appointment => ({ ...appointment, serviceLabel: appointment.service.join(", ") }))
    .sort((left, right) => right.sortTime - left.sortTime);
  const totalPaid = ownSales.reduce((total, sale) => total + (sale.paidAmount ?? 0), 0);

  const statuses = ["Todas", ...new Set(ownAppointments.map(appointment => appointment.status))];
  const filtered = ownAppointments.filter(appointment => {
    const query = search.trim().toLocaleLowerCase("es");
    const matchesSearch = !query
      || appointment.client.toLocaleLowerCase("es").includes(query)
      || appointment.service.join(", ").toLocaleLowerCase("es").includes(query);
    return matchesSearch && (filterStatus === "Todas" || appointment.status === filterStatus);
  });

  const activeSchedules = schedules
    .filter(schedule => schedule.activo)
    .sort((left, right) => left.diaSemana - right.diaSemana);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title={title} desc="Consulta únicamente las citas y el horario asignados a tu cuenta. Esta vista no permite editar citas." />
      {loading && <Banner kind="info">Cargando tu actividad...</Banner>}
      {error && <Banner kind="error">{error}</Banner>}

      {activeSchedules.length > 0 && (
        <Card style={{ padding: "16px 20px" }}>
          <div style={{ fontSize: "13px", fontWeight: 600, color: "#221F20", marginBottom: "6px" }}>Mi horario habitual</div>
          {activeSchedules.map(schedule => (
            <div key={schedule.id} style={{ fontSize: "12px", color: "#71717A", marginTop: "5px" }}>
              {WEEKDAYS[schedule.diaSemana - 1] ?? "Día no definido"} · {schedule.horarioInicio.slice(0, 5)}–{schedule.horarioFin.slice(0, 5)}
            </div>
          ))}
        </Card>
      )}

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por cliente o servicio..." />
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {statuses.map(status => (
            <FilterPill key={status} label={status} active={filterStatus === status} onClick={() => setFilterStatus(status)} />
          ))}
        </div>
      </div>

      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Cliente</Th><Th>Servicio</Th><Th>Fecha</Th><Th>Hora</Th><Th>Estado</Th><Th>Detalle</Th></tr></thead>
            <tbody>
              {!loading && !error && filtered.map(appointment => (
                <tr key={appointment.id}>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>
                    <div>{appointment.client}</div>
                    <div style={{ fontSize: "11px", color: "#71717A", marginTop: "3px" }}>{appointment.phone}</div>
                  </Td>
                  <Td>{appointment.service.join(", ")}</Td>
                  <Td>{appointment.date}</Td>
                  <Td style={{ fontWeight: 600, color: "#221F20" }}>{appointment.time}</Td>
                  <Td><Badge label={appointment.status} /></Td>
                  <Td>
                    <button type="button" onClick={() => setSelected(appointment)} style={{ border: "none", background: "transparent", color: "#B8405E", cursor: "pointer", fontSize: "12px", fontWeight: 600 }}>
                      Ver detalle
                    </button>
                  </Td>
                </tr>
              ))}
              {!loading && !error && filtered.length === 0 && (
                <tr><td colSpan={6} style={{ padding: "28px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>No tienes citas para mostrar con estos filtros.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card style={{ padding: "20px" }}>
        <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "16px", fontWeight: 700, color: "#221F20", marginBottom: "6px" }}>Servicios de mis especialidades</h2>
        <p style={{ fontSize: "12px", color: "#71717A", marginBottom: "16px" }}>
          {specialties.length ? `Especialidades: ${specialties.join(", ")}` : "Aún no tienes especialidades registradas en tu perfil."}
        </p>
        {ownServices.length ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
            {ownServices.map(service => (
              <div key={service.id} style={{ border: "1px solid #E4E4E7", borderRadius: "10px", padding: "14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                    <h3 style={{ fontSize: "13px", fontWeight: 600, color: "#221F20" }}>{service.nombre}</h3>
                  <Badge label={service.specialty} />
                </div>
                <p style={{ fontSize: "11px", color: "#71717A", lineHeight: 1.5, marginTop: "7px" }}>{service.desc}</p>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid #E4E4E7", marginTop: "12px", paddingTop: "10px" }}>
                    <span style={{ fontSize: "11px", color: "#71717A" }}>{service.duracionEstimada} min</span>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: "#B8405E" }}>{formatCurrency(Number(service.precio))}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ fontSize: "12px", color: "#71717A" }}>No hay servicios activos asociados a tus especialidades.</p>
        )}
      </Card>

      <Card>
        <div style={{ padding: "18px 20px", borderBottom: "1px solid #E4E4E7" }}>
          <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "16px", fontWeight: 700, color: "#221F20" }}>Mi historial de atenciones</h2>
          <p style={{ fontSize: "12px", color: "#71717A", marginTop: "5px" }}>{ownHistory.length} citas marcadas como atendidas</p>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Fecha</Th><Th>Cliente</Th><Th>Servicio</Th><Th>Observaciones</Th></tr></thead>
            <tbody>
              {ownHistory.map(appointment => (
                <tr key={appointment.id}>
                  <Td>{appointment.date}</Td>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>{appointment.client}</Td>
                  <Td>{appointment.service.join(", ")}</Td>
                  <Td>{appointment.obs || "—"}</Td>
                </tr>
              ))}
              {ownHistory.length === 0 && (
                <tr><td colSpan={4} style={{ padding: "24px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>Aún no tienes atenciones completadas.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div style={{ padding: "18px 20px", borderBottom: "1px solid #E4E4E7", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
          <div>
            <h2 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "16px", fontWeight: 700, color: "#221F20" }}>Ingresos generados por mis servicios</h2>
            <p style={{ fontSize: "11px", color: "#71717A", marginTop: "5px" }}>Solo ventas pagadas asociadas a tus citas; no representa una liquidación de sueldo.</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "19px", fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{formatCurrency(totalPaid)}</div>
            <div style={{ fontSize: "11px", color: "#71717A" }}>{ownSales.length} ventas pagadas</div>
          </div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Fecha</Th><Th>Cliente</Th><Th>Servicio</Th><Th>Total cobrado</Th></tr></thead>
            <tbody>
              {ownSales.map(sale => (
                <tr key={sale.id}>
                  <Td>{sale.date}</Td>
                  <Td style={{ fontWeight: 500, color: "#221F20" }}>{sale.client}</Td>
                  <Td>{sale.serviceLabel}</Td>
                  <Td style={{ fontWeight: 700, color: "#B8405E" }}>{formatCurrency(sale.paidAmount ?? 0)}</Td>
                </tr>
              ))}
              {ownSales.length === 0 && (
                <tr><td colSpan={4} style={{ padding: "24px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>No hay ventas pagadas asociadas a tus citas.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {selected && (
        <Modal title="Detalle de cita" onClose={() => setSelected(null)}>
          <DetailRow label="Cliente" value={selected.client} />
          <DetailRow label="Teléfono" value={selected.phone} />
          <DetailRow label="Servicio" value={selected.service.join(", ")} />
          <DetailRow label="Fecha y hora" value={`${selected.date} · ${selected.time}`} />
          {selected.arrivalAt && <DetailRow label="Llegada del cliente" value={new Date(selected.arrivalAt.replace(" ", "T")).toLocaleString("es-CO")} />}
          <DetailRow label="Estado" value={<Badge label={selected.status} />} />
          {selected.obs && <DetailRow label="Notas de atención" value={selected.obs} />}
          <p style={{ marginTop: "16px", fontSize: "11px", color: "#71717A" }}>Solo puedes consultar las citas asignadas a tu cuenta.</p>
        </Modal>
      )}
    </div>
  );
}
