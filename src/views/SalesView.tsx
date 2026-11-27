import { useCallback, useEffect, useState } from "react";
import { Badge, Card, PageHeader, PrimaryBtn, GhostBtn, IconBtn, SearchInput, FilterPill, Modal, FormRow, Input, Select, ModalActions, DetailRow, Avatar, Th, Td, IcoPlus, IcoEye, IcoDownload, IcoX, IcoToggle, IcoTrash } from "../components/ui";
import { Banner, useToast } from "../components/feedback";
import { ApiError, apiCreate, apiDelete, apiList, apiUpdate } from "../data/apiClient";
import { downloadCsv, type CitaRow, type CitaServicioRow, type ClienteRow, type DetallePagoRow, type MetodoPagoRow, type PagoRow, type ServicioRow } from "../data/prototypeDatabase";
import { loadUserDirectory } from "../data/userDirectory";

type SaleStatus = "Pagada" | "Parcial" | "Pendiente" | "Anulada";
type Payment = { date: string; amount: number; payMethod: string };

type Sale = {
  id: string; client: string; appointmentId: string; service: string; employee: string;
  date: string; time: string; price: number; discount: number; payMethod: string;
  status: SaleStatus; paidAmount?: number; payments?: Payment[];
  previousStatus?: Exclude<SaleStatus, "Anulada">;
  paymentId: number;
};

type AppointmentOption = { id: string; citaId: number; client: string; service: string[]; employee: string; date: string; time: string; status: string; paymentStatus?: string; paidAmount?: number };
const EMPTY = { client: "", appointmentId: "", service: "", employee: "", date: "", time: "", price: "", paymentAmount: "", payMethod: "" };
type ModalMode = "create" | "pay" | "detail" | "void" | "restore" | null;

const fmt = (n: number) => `$${n.toLocaleString("es-CO")}`;
const netTotal = (sale: Pick<Sale, "price" | "discount">) => Math.max(0, sale.price - sale.discount);
const paidAmount = (sale: Sale) => sale.paidAmount ?? (sale.status === "Pagada" ? netTotal(sale) : 0);

function toPaymentDate() {
  const date = new Date();
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export default function SalesView() {
  const [sales, setSales] = useState<Sale[]>([]);
  const [appointmentOptions, setAppointmentOptions] = useState<AppointmentOption[]>([]);
  const [serviceRows, setServiceRows] = useState<ServicioRow[]>([]);
  const [methods, setMethods] = useState<MetodoPagoRow[]>([]);
  const [paymentDetails, setPaymentDetails] = useState<DetallePagoRow[]>([]);
  const [showMethods, setShowMethods] = useState(false);
  const [newMethod, setNewMethod] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("Todos");
  const [modal, setModal] = useState<ModalMode>(null);
  const [selected, setSelected] = useState<Sale | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const toast = useToast();

  const formFromAppointment = (appointmentId: string, payMethod = methods[0]?.nombre ?? "") => {
    const appointment = appointmentOptions.find(item => item.id === appointmentId);
    if (!appointment) return { ...EMPTY, appointmentId, payMethod };
    const existingSale = sales.find(sale => sale.appointmentId === appointmentId);
    const calculatedPrice = appointment.service.reduce((total, serviceName) => {
      const catalogPrice = Number(serviceRows.find(service => service.nombre === serviceName)?.precio);
      return total + (catalogPrice || 0);
    }, 0);
    const price = existingSale?.price ?? calculatedPrice;
    const balance = Math.max(0, price - (existingSale ? paidAmount(existingSale) : 0));
    return {
      ...EMPTY,
      client: appointment.client,
      appointmentId: appointment.id,
      service: appointment.service.join(", "),
      employee: appointment.employee,
      date: appointment.date,
      time: appointment.time,
      price: String(price),
      paymentAmount: String(balance),
      payMethod,
    };
  };

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [citas, relations, clients, serviceCatalog, users, payments, details, paymentMethods] = await Promise.all([
        apiList<CitaRow>("cita"),
        apiList<CitaServicioRow>("cita_servicio"),
        apiList<ClienteRow>("cliente"),
        apiList<ServicioRow>("servicio"),
        loadUserDirectory(),
        apiList<PagoRow>("pago"),
        apiList<DetallePagoRow>("detalle_pago"),
        apiList<MetodoPagoRow>("metodo_pago"),
      ]);
      const clientsById = new Map(clients.map(client => [client.id, [client.primerNombre, client.segundoNombre, client.primerApellido, client.segundoApellido].filter(Boolean).join(" ")]));
      const servicesById = new Map(serviceCatalog.map(service => [service.id, service.nombre]));
      const usersById = new Map(users.map(user => [user.id, user.name]));
      const relationsByAppointment = new Map<number, CitaServicioRow[]>();
      relations.forEach(relation => relationsByAppointment.set(relation.citaId, [...(relationsByAppointment.get(relation.citaId) ?? []), relation]));
      const options = citas.map(cita => {
        const assigned = relationsByAppointment.get(cita.id) ?? [];
        const dateTime = String(cita.fechaHoraInicio).replace("T", " ");
        return {
          id: `C-${String(cita.id).padStart(3, "0")}`,
          citaId: cita.id,
          client: clientsById.get(cita.clienteId) ?? "",
          service: assigned.map(relation => servicesById.get(relation.servicioId)).filter((name): name is string => Boolean(name)),
          employee: assigned.map(relation => usersById.get(relation.empleadoId)).filter((name): name is string => Boolean(name)).join(", "),
          date: dateTime.slice(0, 10),
          time: dateTime.slice(11, 16),
          status: cita.estado,
          paymentStatus: cita.paymentStatus,
          paidAmount: cita.paidAmount,
        };
      });
      const methodNames = new Map(paymentMethods.map(method => [method.id, method.nombre]));
      const detailsByPayment = new Map<number, DetallePagoRow[]>();
      details.forEach(detail => detailsByPayment.set(detail.pagoId, [...(detailsByPayment.get(detail.pagoId) ?? []), detail]));
      const saleRows: Sale[] = payments.flatMap(payment => {
        const appointment = options.find(option => option.citaId === payment.citaId);
        if (!appointment) return [];
        const paymentDetails = detailsByPayment.get(payment.id) ?? [];
         const collected = paymentDetails.reduce((total, detail) => total + Number(detail.monto), 0);
        const history = paymentDetails.map(detail => ({
          date: payment.fecha,
          amount: Number(detail.monto),
          payMethod: methodNames.get(detail.metodoPagoId) ?? "Sin método",
        }));
        const lastPayment = history[history.length - 1];
         const storedStatus = appointment.paymentStatus;
         const status: SaleStatus = storedStatus === "Pagada" || storedStatus === "Parcial" || storedStatus === "Pendiente" || storedStatus === "Anulada"
           ? storedStatus
           : collected >= Math.max(0, Number(payment.montoTotal) - Number(payment.discount))
               ? "Pagada"
               : collected > 0 ? "Parcial" : "Pendiente";
         const storedPaidAmount = Number(appointment.paidAmount);
        return [{
          id: `V-${String(payment.id).padStart(3, "0")}`,
          paymentId: payment.id,
          client: appointment.client,
          appointmentId: appointment.id,
          service: appointment.service.join(", "),
          employee: appointment.employee,
          date: String(payment.fecha).slice(0, 10),
          time: String(payment.fecha).slice(11, 16),
          price: Number(payment.montoTotal),
          discount: Number(payment.discount ?? 0),
          payMethod: lastPayment?.payMethod ?? "",
          status,
           paidAmount: Number.isFinite(storedPaidAmount) ? storedPaidAmount : collected,
          payments: history,
        } satisfies Sale];
      });
      setAppointmentOptions(options);
      setServiceRows(serviceCatalog);
      setMethods(paymentMethods);
      setPaymentDetails(details);
      setSales(saleRows);
    } catch (loadError) {
      console.error("No se pudieron cargar los pagos.", loadError);
      setError(loadError instanceof Error ? loadError.message : "No se pudieron cargar los pagos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const filtered = sales.filter(s => {
    const q = search.toLowerCase();
    const matchSearch = s.client.toLowerCase().includes(q) || s.service.toLowerCase().includes(q) || s.employee.toLowerCase().includes(q);
    const matchStatus = filterStatus === "Todos" || s.status === filterStatus;
    return matchSearch && matchStatus;
  });

  const availableAppointments = appointmentOptions.filter(appointment =>
    appointment.status.trim().toLocaleLowerCase("es") === "atendida"
    && !sales.some(sale => sale.appointmentId === appointment.id)
  );

  const open = (mode: ModalMode, sale?: Sale) => {
    setSelected(sale ?? null);
    if (mode === "create") {
      const available = appointmentOptions.find(appointment =>
        appointment.status.trim().toLocaleLowerCase("es") === "atendida"
        && !sales.some(existing => existing.appointmentId === appointment.id)
      );
      setForm(formFromAppointment(available?.id ?? ""));
    }
    if (mode === "pay" && sale) setForm(formFromAppointment(sale.appointmentId, sale.payMethod));
    setModal(mode);
  };

  const save = async () => {
    if (loading || saving) return;
    const price = Number(form.price);
    const discount = 0;
    const paymentAmount = Number(form.paymentAmount);
    if (!form.appointmentId || !Number.isFinite(price) || price <= 0 || !Number.isFinite(paymentAmount) || paymentAmount <= 0 || !form.payMethod) {
      toast.show("error", "Selecciona una cita y registra un abono válido");
      return;
    }
    const existingSale = selected ?? sales.find(sale => sale.appointmentId === form.appointmentId);
    const currentBalance = Math.max(0, price - (existingSale ? paidAmount(existingSale) : 0));
    if (paymentAmount > currentBalance) {
      toast.show("error", `El abono no puede superar el saldo pendiente de ${fmt(currentBalance)}`);
      return;
    }
    const payment: Payment = { date: toPaymentDate(), amount: paymentAmount, payMethod: form.payMethod };
    const nextPaidAmount = (existingSale ? paidAmount(existingSale) : 0) + paymentAmount;
    const nextStatus: Exclude<SaleStatus, "Anulada"> = nextPaidAmount >= price ? "Pagada" : "Parcial";
    const appointment = appointmentOptions.find(item => item.id === form.appointmentId);
    const method = methods.find(item => item.nombre === form.payMethod);
    if (!appointment || !method) {
      toast.show("error", "La cita o el método de pago ya no están disponibles");
      return;
    }
    if (modal === "create" && existingSale) {
      toast.show("error", "La cita ya tiene un registro de pago; registra el abono desde esa venta");
      return;
    }

    setSaving(true);
    try {
      let paymentId = existingSale?.paymentId;
      if (paymentId) {
        await apiUpdate("pago", paymentId, { montoTotal: price, discount });
      } else {
        const created = await apiCreate<Omit<PagoRow, "id">, PagoRow>("pago", {
          citaId: appointment.citaId,
          fecha: payment.date,
          montoTotal: price,
          discount,
        });
        paymentId = created.id;
      }
      await apiCreate<Partial<DetallePagoRow>, DetallePagoRow>("detalle_pago", {
        pagoId: paymentId,
        metodoPagoId: method.id,
        monto: paymentAmount,
        abono: paymentAmount,
        saldoDeber: Math.max(0, price - discount - nextPaidAmount),
      });
      await apiUpdate("cita", appointment.citaId, { paymentStatus: nextStatus, paidAmount: nextPaidAmount });
      await refresh();
      toast.show("success", "Pago registrado correctamente");
    } catch (saveError) {
      console.error("No se pudo registrar el pago.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo registrar el pago");
    } finally {
      setSaving(false);
    }
    setModal(null);
  };

  const voidSale = async () => {
    if (!selected || selected.status === "Anulada") {
      setModal(null);
      return;
    }
    setSaving(true);
    try {
      await apiUpdate("cita", Number(selected.appointmentId.replace(/\D/g, "")), { paymentStatus: "Anulada", paidAmount: 0 });
      await refresh();
      toast.show("success", `Venta de ${selected.client} anulada`);
    } catch (saveError) {
      console.error("No se pudo anular el pago.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo anular la venta");
    } finally {
      setSaving(false);
    }
    setModal(null);
  };

  const restoreSale = async () => {
    if (!selected || selected.status !== "Anulada" || saving) {
      setModal(null);
      return;
    }
    setSaving(true);
    try {
      const recoveredAmount = (selected.payments ?? []).reduce((total, item) => total + item.amount, 0);
      const status: Exclude<SaleStatus, "Anulada"> = recoveredAmount >= netTotal(selected) ? "Pagada" : recoveredAmount > 0 ? "Parcial" : "Pendiente";
      await apiUpdate("cita", Number(selected.appointmentId.replace(/\D/g, "")), { paymentStatus: status, paidAmount: recoveredAmount });
      await refresh();
      toast.show("success", `Venta de ${selected.client} restaurada`);
    } catch (saveError) {
      console.error("No se pudo restaurar la venta.", saveError);
      toast.show("error", saveError instanceof Error ? saveError.message : "No se pudo restaurar la venta");
    } finally {
      setSaving(false);
    }
    setModal(null);
  };

  const f = (k: keyof typeof EMPTY) => (v: string) => setForm(p => ({ ...p, [k]: v }));

  const addMethod = async () => {
    const name = newMethod.trim();
    if (!name) {
      toast.show("error", "Ingresa el nombre del método de pago");
      return;
    }
    if (methods.some(method => method.nombre.toLocaleLowerCase("es") === name.toLocaleLowerCase("es"))) {
      toast.show("error", "Ese método de pago ya existe");
      return;
    }
    setSaving(true);
    try {
      const created = await apiCreate<Omit<MetodoPagoRow, "id">, MetodoPagoRow>("metodo_pago", { nombre: name });
      setMethods(current => [...current, created]);
      setNewMethod("");
      toast.show("success", "Método de pago agregado");
    } catch (saveError) {
      toast.show("error", saveError instanceof ApiError ? saveError.message : "No se pudo crear el método de pago");
    } finally {
      setSaving(false);
    }
  };

  const deleteMethod = async (method: MetodoPagoRow) => {
    if (paymentDetails.some(detail => detail.metodoPagoId === method.id)) {
      toast.show("error", "Este método ya tiene pagos registrados y no se puede eliminar");
      return;
    }
    setSaving(true);
    try {
      await apiDelete("metodo_pago", method.id);
      setMethods(current => current.filter(item => item.id !== method.id));
      toast.show("success", "Método de pago eliminado");
    } catch (saveError) {
      toast.show("error", saveError instanceof ApiError ? saveError.message : "No se pudo eliminar el método de pago");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>
      <PageHeader title="Pagos de Citas" desc="Consulta las citas con pagos recibidos y registra abonos hasta completar el valor del servicio">
        <GhostBtn onClick={() => setShowMethods(true)}>Métodos de pago</GhostBtn>
        <GhostBtn onClick={() => downloadCsv("eko-pagos", filtered.map(sale => ({
          Cliente: sale.client, Servicio: sale.service,
          Empleado: sale.employee, Fecha: sale.date, Hora: sale.time, Total: netTotal(sale),
          Abonado: paidAmount(sale), Saldo: Math.max(0, netTotal(sale) - paidAmount(sale)),
          Metodo: sale.payMethod, Estado: sale.status,
        })))}><IcoDownload /> Exportar CSV</GhostBtn>
        <PrimaryBtn onClick={() => open("create")}><IcoPlus /> Registrar pago</PrimaryBtn>
      </PageHeader>
      {loading && <Banner kind="info">Cargando pagos...</Banner>}
      {error && <Banner kind="error">{error}</Banner>}

      {/* Summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "12px" }}>
        {[
          { label: "Ingresos recibidos", val: fmt(sales.filter(s => s.status === "Pagada" || s.status === "Parcial").reduce((a, s) => a + paidAmount(s), 0)), sub: "pagos y abonos registrados", color: "#DCFCE7" },
          { label: "Saldo por cobrar", val: fmt(sales.filter(s => s.status === "Parcial").reduce((a, s) => a + Math.max(0, netTotal(s) - paidAmount(s)), 0)), sub: `${sales.filter(s => s.status === "Parcial").length} citas con abonos`, color: "#FEF3C7" },
          { label: "Citas pagadas", val: String(sales.filter(s => s.status === "Pagada").length), sub: "pagadas completamente", color: "#FCE8EE" },
          { label: "Anuladas", val: String(sales.filter(s => s.status === "Anulada").length), sub: "ventas anuladas", color: "#FEE2E2" },
        ].map(s => (
          <div key={s.label} style={{ background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: "12px", padding: "16px 20px", boxShadow: "0px 4px 12px rgba(0,0,0,0.05)" }}>
            <div style={{ width: "32px", height: "32px", borderRadius: "8px", background: s.color, marginBottom: "8px" }} />
            <div style={{ fontSize: "20px", fontWeight: 700, color: "#221F20", fontFamily: "'Montserrat', sans-serif", lineHeight: 1 }}>{s.val}</div>
            <div style={{ fontSize: "11px", color: "#71717A", marginTop: "4px" }}>{s.label}</div>
            <div style={{ fontSize: "10px", color: "#71717A", marginTop: "2px" }}>{s.sub}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
        <SearchInput value={search} onChange={setSearch} placeholder="Buscar por cliente, servicio o empleado..." />
        <div style={{ display: "flex", gap: "6px" }}>
          {["Todos", "Pagada", "Parcial", "Pendiente", "Anulada"].map(s => <FilterPill key={s} label={s} active={filterStatus === s} onClick={() => setFilterStatus(s)} />)}
        </div>
      </div>

      <Card>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><Th>Cliente</Th><Th>Servicio</Th><Th>Empleado</Th><Th>Fecha</Th><Th>Total cita</Th><Th>Método de pago</Th><Th>Estado</Th><Th>Acciones</Th></tr></thead>
            <tbody>
              {!loading && filtered.map(s => (
                <tr key={s.id} onMouseEnter={e => (e.currentTarget.style.background = "#FAFAFA")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
                  <Td>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <IconBtn icon={<IcoEye />} onClick={() => open("detail", s)} title="Ver detalle" />
                      <Avatar name={s.client} size={28} />
                      <span style={{ fontSize: "13px", fontWeight: 500, color: "#221F20" }}>{s.client}</span>
                    </div>
                  </Td>
                  <Td>{s.service}</Td>
                  <Td>{s.employee}</Td>
                  <Td>{s.date}</Td>
                  <Td>{fmt(netTotal(s))}</Td>
                  <Td>
                    <span style={{ fontSize: "11px", background: "#F4F4F5", color: "#52525B", padding: "2px 8px", borderRadius: "999px", fontWeight: 500 }}>{s.payments?.slice(-1)[0]?.payMethod ?? s.payMethod}</span>
                  </Td>
                  <Td>
                    <Badge label={s.status} />
                  </Td>
                   <Td style={{ position: "sticky", right: 0, zIndex: 1, minWidth: "96px", background: "#FFFFFF" }}>
                     <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px", whiteSpace: "nowrap" }}>
                      <button type="button" role="switch" aria-checked={s.status !== "Anulada"} aria-label={s.status === "Anulada" ? "Restaurar venta" : "Anular venta"} title={s.status === "Anulada" ? "Restaurar venta" : "Anular venta"} onClick={() => open(s.status === "Anulada" ? "restore" : "void", s)} disabled={saving}
                        style={{ width: "38px", height: "22px", border: "none", borderRadius: "999px", background: s.status === "Anulada" ? "#D4D4D8" : "#16A765", padding: "3px", cursor: saving ? "not-allowed" : "pointer", flexShrink: 0 }}>
                        <span style={{ display: "block", width: "16px", height: "16px", borderRadius: "50%", background: "#FFFFFF", transform: s.status !== "Anulada" ? "translateX(16px)" : "translateX(0)", transition: "transform 0.18s" }} />
                      </button>
                      {(s.status === "Parcial" || s.status === "Pendiente") && <IconBtn icon={<IcoPlus />} onClick={() => open("pay", s)} variant="primary" title={s.status === "Pendiente" ? "Registrar pago" : "Registrar abono"} />}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Create / Edit */}
      {(modal === "create" || modal === "pay") && (
        <Modal title={modal === "create" ? "Registrar pago de cita" : selected?.status === "Pendiente" ? "Registrar pago" : "Registrar abono"} onClose={() => setModal(null)} wide>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <FormRow label="Cita" required>
              <Select value={form.appointmentId} disabled={modal === "pay"} onChange={id => setForm(formFromAppointment(id, form.payMethod))} options={(modal === "create" ? availableAppointments : appointmentOptions.filter(appointment => appointment.id === selected?.appointmentId)).map(appointment => ({
                label: `${appointment.client} · ${appointment.date} ${appointment.time}`,
                value: appointment.id,
              })).concat(availableAppointments.length === 0 && modal === "create" ? [{ label: "No hay citas atendidas disponibles", value: "" }] : [])} />
            </FormRow>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Cliente"><Input value={form.client} disabled /></FormRow>
              <FormRow label="Empleado"><Input value={form.employee} disabled /></FormRow>
              <FormRow label="Servicio"><Input value={form.service} disabled /></FormRow>
              <FormRow label="Fecha"><Input value={form.date} disabled /></FormRow>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <FormRow label="Monto (COP)"><Input value={fmt(Number(form.price) || 0)} disabled /></FormRow>
              <FormRow label="Método de pago" required><Select value={form.payMethod} onChange={f("payMethod")} options={methods.map(method => ({ label: method.nombre, value: method.nombre }))} /></FormRow>
            </div>
            <FormRow label="Abono (COP)" required><Input value={form.paymentAmount} onChange={f("paymentAmount")} placeholder="0" type="number" /></FormRow>
            {form.price && (
              <div style={{ background: "#FCE8EE", borderRadius: "8px", padding: "12px 16px", display: "flex", justifyContent: "space-between" }}>
                <span style={{ fontSize: "13px", fontWeight: 600, color: "#B8405E" }}>Saldo a deber</span>
                <span style={{ fontSize: "16px", fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{fmt(Math.max(0, Number(form.price) - (Number(form.paymentAmount) || 0) - (selected ? paidAmount(selected) : 0)))}</span>
              </div>
            )}
          </div>
          {modal === "create" && availableAppointments.length === 0 && <p style={{ marginTop: "12px", color: "#B91C1C", fontSize: "12px" }}>Primero marca la cita como Atendida en Gestión de Citas; aparecerá aquí para registrar el pago.</p>}
          {methods.length === 0 && <p style={{ marginTop: "8px", color: "#B91C1C", fontSize: "12px" }}>No hay métodos de pago registrados; créalos desde "Métodos de pago".</p>}
          <ModalActions onClose={() => setModal(null)} onConfirm={save} confirmLabel={modal === "create" || selected?.status === "Pendiente" ? "Registrar pago" : "Registrar abono"} />
        </Modal>
      )}

      {showMethods && (
        <Modal title="Métodos de pago" onClose={() => setShowMethods(false)}>
          <p style={{ fontSize: "12px", color: "#71717A", marginBottom: "16px" }}>Crea y administra los métodos de pago disponibles al registrar pagos o abonos.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "10px", alignItems: "end", marginBottom: "16px" }}>
            <FormRow label="Nuevo método de pago">
              <Input value={newMethod} onChange={setNewMethod} placeholder="Ej. Efectivo, Nequi, Tarjeta" />
            </FormRow>
            <PrimaryBtn onClick={addMethod}><IcoPlus /> Agregar</PrimaryBtn>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {methods.map(method => (
              <div key={method.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", border: "1px solid #E4E4E7", borderRadius: "8px", padding: "10px 12px" }}>
                <strong style={{ fontSize: "13px", color: "#221F20" }}>{method.nombre}</strong>
                <IconBtn icon={<IcoTrash />} onClick={() => void deleteMethod(method)} variant="danger" title="Eliminar método de pago" />
              </div>
            ))}
            {methods.length === 0 && <p style={{ fontSize: "12px", color: "#71717A" }}>Aún no hay métodos de pago registrados.</p>}
          </div>
          <ModalActions onClose={() => setShowMethods(false)} onConfirm={() => setShowMethods(false)} confirmLabel="Cerrar" />
        </Modal>
      )}

      {/* Detail */}
      {modal === "detail" && selected && (
        <Modal title="Detalle de Venta" onClose={() => setModal(null)}>
          <DetailRow label="Cliente" value={selected.client} />
          <DetailRow label="Servicio" value={selected.service} />
          <DetailRow label="Empleado" value={selected.employee} />
          <DetailRow label="Fecha" value={`${selected.date} ${selected.time}`} />
          <DetailRow label="Monto" value={fmt(netTotal(selected))} />
          <DetailRow label="Abono" value={<span style={{ fontWeight: 700, color: "#B8405E", fontFamily: "'Montserrat', sans-serif" }}>{fmt(paidAmount(selected))}</span>} />
          <DetailRow label="Saldo a deber" value={fmt(Math.max(0, netTotal(selected) - paidAmount(selected)))} />
          <DetailRow label="Método de pago" value={selected.payments?.slice(-1)[0]?.payMethod ?? selected.payMethod} />
          <DetailRow label="Estado" value={<Badge label={selected.status} />} />
          <div style={{ marginTop: "16px" }}>
            <p style={{ fontSize: "12px", fontWeight: 700, color: "#221F20", marginBottom: "8px" }}>Historial de pagos</p>
            {(selected.payments ?? []).map((payment, index) => (
              <DetailRow key={`${selected.id}-${index}`} label={`${new Date(payment.date).toLocaleDateString("es-CO")} · ${payment.payMethod}`} value={fmt(payment.amount)} />
            ))}
            {(!selected.payments || selected.payments.length === 0) && <p style={{ fontSize: "12px", color: "#71717A" }}>No hay abonos registrados.</p>}
          </div>
          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}><GhostBtn onClick={() => setModal(null)}>Cerrar</GhostBtn></div>
        </Modal>
      )}

      {/* Void */}
      {modal === "void" && selected && (
        <Modal title="Anular Venta" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#FEE2E2", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#B91C1C" }}><IcoX /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Anular esta venta?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>
              Venta de <strong>{selected.client}</strong> por <strong>{fmt(selected.price - selected.discount)}</strong>.<br />
              Esta acción cambiará el estado a Anulada y no afecta el historial.
            </p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={voidSale} confirmLabel="Sí, anular venta" danger />
        </Modal>
      )}

      {modal === "restore" && selected && (
        <Modal title="Desanular Venta" onClose={() => setModal(null)}>
          <div style={{ textAlign: "center", padding: "16px 0" }}>
            <div style={{ width: "52px", height: "52px", borderRadius: "50%", background: "#DCFCE7", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", color: "#15803D" }}><IcoToggle /></div>
            <p style={{ fontSize: "15px", fontWeight: 600, color: "#221F20", marginBottom: "8px" }}>¿Desanular esta venta?</p>
            <p style={{ fontSize: "13px", color: "#71717A" }}>Se quitará la anulación y el estado se calculará de nuevo a partir de los abonos registrados.</p>
          </div>
          <ModalActions onClose={() => setModal(null)} onConfirm={restoreSale} confirmLabel="Sí, desanular venta" />
        </Modal>
      )}
    </div>
  );
}
