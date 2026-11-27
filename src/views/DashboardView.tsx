import { useEffect, useState } from "react";
import { Card, CardHeader, GhostBtn, Badge, Avatar, IcoDownload } from "../components/ui";
import { Banner } from "../components/feedback";
import { apiDashboard, apiList } from "../data/apiClient";
import { downloadCsv, type CitaServicioRow, type DetallePagoRow, type PagoRow } from "../data/prototypeDatabase";
import { loadUserDirectory } from "../data/userDirectory";

type Period = "Día" | "Semana" | "Mes";
type DashboardData = {
  revenue: number;
  appointments: number;
  clients: number;
  services: number;
  employees: { name: string; services: number; revenue: number }[];
  appointments_data: { client: string; service: string; employee: string; time: string; status: string }[];
  services_data: { name: string; count: number; revenue: number }[];
  daily: { label: string; value: number }[];
};

const EMPTY_DASHBOARD: DashboardData = {
  revenue: 0,
  appointments: 0,
  clients: 0,
  services: 0,
  employees: [],
  appointments_data: [],
  services_data: [],
  daily: [],
};

const fmt = (amount: number) => `$${amount.toLocaleString("es-CO")}`;

function BarChart({ data }: { data: DashboardData["daily"] }) {
  const max = Math.max(0, ...data.map(item => item.value));
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: "8px", height: "100px", padding: "0 4px" }}>
      {data.map(item => (
        <div key={item.label} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
          <div style={{ width: "100%", height: max > 0 ? `${(item.value / max) * 80}px` : "2px", background: item.value > 0 ? "linear-gradient(to top, #E88099, #FCE8EE)" : "#E4E4E7", borderRadius: "4px 4px 0 0", minHeight: item.value > 0 ? "4px" : "2px" }} />
          <span style={{ fontSize: "10px", color: "#71717A", fontWeight: 500 }}>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function DonutChart({ data }: { data: DashboardData["services_data"] }) {
  const total = data.reduce((sum, item) => sum + item.count, 0);
  if (total === 0) return <p style={{ color: "#71717A", fontSize: "13px" }}>No hay servicios registrados en este período.</p>;
  const colors = ["#E88099", "#D4607A", "#FCE8EE", "#F0C4D0", "#FADADF"];
  let cumulativePct = 0;
  const segments = data.map((item, index) => {
    const pct = item.count / total;
    const start = cumulativePct;
    cumulativePct += pct;
    return { ...item, pct, start, color: colors[index % colors.length]! };
  });
  const radius = 40;
  const circumference = 2 * Math.PI * radius;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
      <svg width="120" height="120" viewBox="0 0 120 120">
        {segments.map(segment => (
          <circle key={segment.name} cx="60" cy="60" r={radius} fill="none" stroke={segment.color} strokeWidth="16"
            strokeDasharray={`${segment.pct * circumference} ${circumference}`}
            strokeDashoffset={-segment.start * circumference}
            style={{ transform: "rotate(-90deg)", transformOrigin: "60px 60px" }} />
        ))}
        <text x="60" y="56" textAnchor="middle" fill="#221F20" fontSize="14" fontWeight="700" fontFamily="Montserrat">{total}</text>
        <text x="60" y="72" textAnchor="middle" fill="#71717A" fontSize="9">servicios</text>
      </svg>
      <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1 }}>
        {segments.map(segment => (
          <div key={segment.name} style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <div style={{ width: "10px", height: "10px", borderRadius: "2px", background: segment.color, flexShrink: 0 }} />
            <span style={{ flex: 1, minWidth: 0, fontSize: "11px", fontWeight: 500, color: "#221F20", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{segment.name}</span>
            <span style={{ fontSize: "11px", fontWeight: 700, color: "#B8405E" }}>{segment.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type FortnightRow = { employee: string; services: number; revenue: number };

function FortnightReport() {
  const today = new Date();
  const [month, setMonth] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`);
  const [fortnight, setFortnight] = useState<"1" | "2">("1");
  const [rows, setRows] = useState<FortnightRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthNumber = Number(monthText);
  const endOfMonth = year && monthNumber ? new Date(year, monthNumber, 0).getDate() : 0;
  const startDay = fortnight === "1" ? 1 : 16;
  const endDay = fortnight === "1" ? 15 : endOfMonth;
  const startDate = `${month}-${String(startDay).padStart(2, "0")}`;
  const endDate = `${month}-${String(endDay).padStart(2, "0")}`;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      apiList<PagoRow>("pago"),
      apiList<DetallePagoRow>("detalle_pago"),
      apiList<CitaServicioRow>("cita_servicio"),
      loadUserDirectory(),
    ]).then(([payments, details, assignments, users]) => {
      if (!active) return;
      const usersById = new Map(users.map(user => [user.id, user.name]));
      const detailsByPayment = new Map<number, number>();
      for (const detail of details) {
        detailsByPayment.set(detail.pagoId, (detailsByPayment.get(detail.pagoId) ?? 0) + Number(detail.monto));
      }
      const assignmentsByAppointment = new Map<number, CitaServicioRow[]>();
      for (const assignment of assignments) {
        assignmentsByAppointment.set(assignment.citaId, [
          ...(assignmentsByAppointment.get(assignment.citaId) ?? []),
          assignment,
        ]);
      }

      const totalsByEmployee = new Map<string, FortnightRow>();
      for (const payment of payments) {
        const paymentDate = String(payment.fecha).slice(0, 10);
        if (paymentDate < startDate || paymentDate > endDate) continue;
        const collected = detailsByPayment.get(payment.id) ?? 0;
        if (collected === 0) continue;
        const services = assignmentsByAppointment.get(payment.citaId) ?? [];
        const pricedServices = services.map(service => ({ service, price: Math.max(0, Number(service.precioAplicado)) }));
        const totalPrice = pricedServices.reduce((sum, item) => sum + item.price, 0);
        for (const item of pricedServices) {
          const employee = usersById.get(item.service.empleadoId);
          if (!employee) continue;
          const employeeRow = totalsByEmployee.get(employee) ?? { employee, services: 0, revenue: 0 };
          employeeRow.services += 1;
          employeeRow.revenue += totalPrice > 0 ? collected * item.price / totalPrice : collected / pricedServices.length;
          totalsByEmployee.set(employee, employeeRow);
        }
      }
      setRows([...totalsByEmployee.values()].sort((left, right) => right.revenue - left.revenue));
    }).catch(loadError => {
      if (!active) return;
      console.error("No se pudo cargar el reporte quincenal.", loadError);
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el reporte quincenal.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [startDate, endDate]);

  const total = rows.reduce((amount, row) => amount + row.revenue, 0);

  return (
    <Card>
      <CardHeader title="Ingresos quincenales por empleado">
        <button type="button" disabled={rows.length === 0} onClick={() => downloadCsv(`eko-reporte-${month}-quincena-${fortnight}`, rows.map(row => ({
          Empleado: row.employee,
          Servicios: row.services,
          Ingresos: row.revenue,
          Desde: startDate,
          Hasta: endDate,
        })))} style={{ display: "inline-flex", alignItems: "center", gap: "7px", minHeight: "34px", padding: "0 12px", border: "1px solid #E4E4E7", borderRadius: "8px", background: "#FFFFFF", color: rows.length ? "#B8405E" : "#A1A1AA", fontSize: "12px", fontWeight: 600, cursor: rows.length ? "pointer" : "not-allowed" }}><IcoDownload /> Exportar CSV</button>
      </CardHeader>
      <div style={{ padding: "16px 20px" }}>
        {loading && <Banner kind="info">Cargando reporte...</Banner>}
        {error && <Banner kind="error">{error}</Banner>}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: "12px", marginBottom: "16px" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "11px", color: "#71717A", fontWeight: 600 }}>
            Mes
            <input aria-label="Mes del reporte quincenal" type="month" value={month} onChange={event => setMonth(event.target.value)} style={{ minHeight: "36px", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "0 10px", color: "#221F20", font: "inherit" }} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: "5px", fontSize: "11px", color: "#71717A", fontWeight: 600 }}>
            Quincena
            <select aria-label="Quincena" value={fortnight} onChange={event => setFortnight(event.target.value as "1" | "2")} style={{ minHeight: "36px", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "0 10px", color: "#221F20", font: "inherit" }}>
              <option value="1">Del 1 al 15</option>
              <option value="2">Del 16 al {endOfMonth}</option>
            </select>
          </label>
          <span style={{ fontSize: "12px", color: "#71717A", paddingBottom: "9px" }}>{startDate} – {endDate}</span>
          <strong style={{ fontSize: "14px", color: "#B8405E", paddingBottom: "8px" }}>Total pagado: {fmt(total)}</strong>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr style={{ background: "#F9F9FB" }}>
              {["Empleado", "Servicios con pago", "Ingresos recibidos"].map(label => <th key={label} style={{ padding: "10px 12px", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "#71717A", textTransform: "uppercase" }}>{label}</th>)}
            </tr></thead>
            <tbody>
              {rows.length ? rows.map(row => (
                <tr key={row.employee} style={{ borderTop: "1px solid #E4E4E7" }}>
                  <td style={{ padding: "12px", fontSize: "13px", color: "#221F20" }}>{row.employee}</td>
                  <td style={{ padding: "12px", fontSize: "13px", color: "#71717A" }}>{row.services}</td>
                  <td style={{ padding: "12px", fontSize: "13px", fontWeight: 700, color: "#B8405E" }}>{fmt(row.revenue)}</td>
                </tr>
              )) : !loading && !error && <tr><td colSpan={3} style={{ padding: "20px 12px", textAlign: "center", fontSize: "13px", color: "#71717A" }}>No hay pagos recibidos en esta quincena.</td></tr>}
            </tbody>
            {rows.length > 0 && <tfoot><tr style={{ borderTop: "2px solid #E4E4E7", background: "#F9F9FB" }}><td colSpan={2} style={{ padding: "12px", fontSize: "13px", fontWeight: 700, color: "#221F20" }}>TOTAL QUINCENA</td><td style={{ padding: "12px", fontSize: "13px", fontWeight: 700, color: "#B8405E" }}>{fmt(total)}</td></tr></tfoot>}
          </table>
        </div>
        <p style={{ marginTop: "14px", fontSize: "11px", color: "#71717A" }}>El reporte consolida pagos y abonos registrados en el período por empleado; no calcula salario, comisión ni liquidación.</p>
      </div>
    </Card>
  );
}

export default function DashboardView() {
  const [period, setPeriod] = useState<Period>("Mes");
  const [data, setData] = useState(EMPTY_DASHBOARD);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiDashboard<DashboardData>(period)
      .then(result => {
        if (active) setData(result);
      })
      .catch(loadError => {
        if (!active) return;
        console.error("No se pudo cargar el dashboard.", loadError);
        setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el dashboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [period]);

  const statCards = [
    { label: "Ingresos", value: fmt(data.revenue), sub: "total del período", bg: "#FCE8EE", text: "#B8405E" },
    { label: "Citas", value: String(data.appointments), sub: "realizadas", bg: "#E0F2FE", text: "#0369A1" },
    { label: "Clientes", value: String(data.clients), sub: "atendidos", bg: "#DCFCE7", text: "#15803D" },
    { label: "Servicios", value: String(data.services), sub: "prestados", bg: "#FEF3C7", text: "#B45309" },
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px" }}>
        <div>
          <h1 style={{ fontFamily: "'Montserrat', sans-serif", fontSize: "22px", fontWeight: 700, color: "#221F20", marginBottom: "4px" }}>Dashboard</h1>
          <p style={{ fontSize: "13px", color: "#71717A" }}>Métricas, estadísticas y reportes del establecimiento</p>
        </div>
        {loading && <Banner kind="info">Cargando indicadores...</Banner>}
        {error && <Banner kind="error">{error}</Banner>}
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <div style={{ display: "flex", background: "#F9F9FB", borderRadius: "10px", padding: "3px", border: "1px solid #E4E4E7" }}>
            {(["Día", "Semana", "Mes"] as Period[]).map(p => (
              <button key={p} onClick={() => setPeriod(p)}
                style={{ padding: "7px 16px", borderRadius: "8px", fontSize: "13px", fontWeight: 500, border: "none", background: period === p ? "#B8405E" : "transparent", color: period === p ? "#FFFFFF" : "#71717A", cursor: "pointer", transition: "all 0.15s" }}>
                {p}
              </button>
            ))}
          </div>
          <GhostBtn onClick={() => window.print()}><IcoDownload /> Exportar PDF</GhostBtn>
          <GhostBtn onClick={() => downloadCsv(`eko-reporte-${period.toLowerCase()}`, data.services_data.map(service => ({ Servicio: service.name, Cantidad: service.count })))}><IcoDownload /> Excel</GhostBtn>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px" }}>
        {statCards.map(s => (
          <div key={s.label} style={{ background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: "12px", padding: "20px 22px", boxShadow: "0px 4px 12px rgba(0,0,0,0.05)" }}>
            <div style={{ width: "36px", height: "36px", borderRadius: "10px", background: s.bg, marginBottom: "12px" }} />
            <div style={{ fontSize: "26px", fontWeight: 700, color: s.text, fontFamily: "'Montserrat', sans-serif", lineHeight: 1, marginBottom: "4px" }}>{s.value}</div>
            <div style={{ fontSize: "13px", fontWeight: 600, color: "#221F20" }}>{s.label}</div>
            <div style={{ fontSize: "11px", color: "#71717A" }}>{s.sub}</div>
          </div>
        ))}
      </div>

      {/* Charts row */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
        {/* Bar chart */}
        <Card>
          <CardHeader title={`Actividad — por ${period}`}>
            <span style={{ fontSize: "11px", color: "#71717A" }}>Citas</span>
          </CardHeader>
          <div style={{ padding: "20px 24px" }}>
            <BarChart data={data.daily} />
          </div>
        </Card>

        {/* Services donut */}
        <Card>
          <CardHeader title="Servicios por tipo" />
          <div style={{ padding: "20px 24px" }}>
            <DonutChart data={data.services_data} />
          </div>
        </Card>
      </div>

      {/* Bottom section */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 340px", gap: "16px" }}>
        {/* Appointments report */}
        <Card>
          <CardHeader title={`Reporte de Citas (${period})`}>
            <button style={{ fontSize: "12px", color: "#B8405E", fontWeight: 600, background: "none", border: "none", cursor: "pointer" }}>Ver todas →</button>
          </CardHeader>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ background: "#F9F9FB" }}>
                  {["Cliente", "Servicio", "Empleado", "Fecha/Hora", "Estado"].map(h => (
                    <th key={h} style={{ padding: "10px 20px", textAlign: "left", fontSize: "11px", fontWeight: 600, color: "#71717A", letterSpacing: "0.06em", textTransform: "uppercase" as const, whiteSpace: "nowrap" as const }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.appointments_data.map((a, i) => (
                  <tr key={i} style={{ borderTop: "1px solid #E4E4E7" }} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                    <td style={{ padding: "12px 20px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <Avatar name={a.client} size={28} />
                        <span style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{a.client}</span>
                      </div>
                    </td>
                    <td style={{ padding: "12px 20px", fontSize: "13px", color: "#71717A" }}>{a.service}</td>
                    <td style={{ padding: "12px 20px", fontSize: "13px", color: "#71717A" }}>{a.employee}</td>
                    <td style={{ padding: "12px 20px", fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{a.time}</td>
                    <td style={{ padding: "12px 20px" }}><Badge label={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Employee report */}
        <Card>
              <CardHeader title="Reporte de empleados" />
          <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: "14px" }}>
            {data.employees.map((emp, i) => {
              const maxRev = Math.max(...data.employees.map(e => e.revenue));
              const pct = maxRev > 0 ? (emp.revenue / maxRev) * 100 : 0;
              return (
                <div key={i}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
                    <Avatar name={emp.name} size={34} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{emp.name}</div>
                      <div style={{ fontSize: "11px", color: "#71717A" }}>{emp.services} servicios</div>
                    </div>
                    <span style={{ fontSize: "14px", fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{fmt(emp.revenue)}</span>
                  </div>
                  <div style={{ height: "4px", background: "#F4F4F5", borderRadius: "999px", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, background: "linear-gradient(to right, #E88099, #D4607A)", borderRadius: "999px", transition: "width 0.4s ease" }} />
                  </div>
                </div>
              );
            })}

            {/* Services table */}
            <div style={{ marginTop: "8px", borderTop: "1px solid #E4E4E7", paddingTop: "16px" }}>
              <p style={{ fontSize: "12px", fontWeight: 700, color: "#221F20", marginBottom: "10px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Servicios más vendidos</p>
              {data.services_data.slice(0, 4).map((s, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ width: "20px", height: "20px", borderRadius: "50%", background: "#FCE8EE", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "10px", fontWeight: 700, color: "#B8405E" }}>{i + 1}</span>
                    <span style={{ fontSize: "12px", color: "#221F20" }}>{s.name}</span>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: "#221F20" }}>{s.count}×</div>
                    <div style={{ fontSize: "10px", color: "#71717A" }}>{fmt(s.revenue)}</div>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ background: "linear-gradient(135deg, #B8405E, #A33652)", borderRadius: "10px", padding: "14px 16px" }}>
              <p style={{ fontSize: "11px", fontWeight: 700, color: "#FFFFFF", textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: "4px" }}>Reporte quincenal</p>
              <p style={{ fontSize: "12px", color: "#FFFFFF", marginTop: "2px" }}>Consulta y exporta los ingresos pagados por empleado.</p>
              <a href="#fortnight-report" style={{ display: "inline-block", marginTop: "10px", fontSize: "11px", fontWeight: 600, color: "#B8405E", background: "#FFFFFF", borderRadius: "6px", padding: "6px 12px", textDecoration: "none" }}>
                Ver reporte
              </a>
            </div>
          </div>
        </Card>
      </div>
      <div id="fortnight-report"><FortnightReport /></div>
    </div>
  );
}
