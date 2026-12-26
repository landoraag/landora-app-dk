import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { addDoc, collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from "firebase/firestore";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { db } from "../../lib/firebase";
import { useCollection } from "../../lib/useCollection";
import { useAuth } from "../../context/AuthContext";
import { addDays, formatBRL, formatDate, matchesRange, todayISO } from "../../lib/format";
import { notify } from "../../lib/push";
import { SUB_MODES, dayOf, firstChargeDate, subscriptionSummary } from "../../lib/finance";
import { C, ChartCard, GlassTooltip, LegendRows, StatCard, axisProps, makeStackShape, shortMoney } from "../charts/ChartKit";
import Icon from "../Icons";
import { linkAfterSale } from "../../lib/linkActions";
import { useMobile } from "../../lib/useMobile";
import { MBars, MChips, MEmpty, MHead, MRow, MSection, useUrlAction } from "../Mobile";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTHS_FULL = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const STACK_KEYS = ["Implantação", "Assinatura"];
const stackShape = makeStackShape(STACK_KEYS);

// Período do filtro como intervalo de datas (para o gráfico mostrar também os dias sem venda).
function rangeBounds(range, customStart, customEnd) {
  const today = todayISO();
  if (range === "dia") return [today, today];
  if (range === "semana") return [addDays(today, -7), today];
  if (range === "mes") return [addDays(today, -30), today];
  if (range === "ano") return [addDays(today, -365), today];
  if (range === "custom" && customStart && customEnd) return customStart <= customEnd ? [customStart, customEnd] : [customEnd, customStart];
  return [addDays(today, -30), today];
}

const RANGES = [
  { key: "dia", label: "Último dia" },
  { key: "semana", label: "Semana" },
  { key: "mes", label: "Mês" },
  { key: "ano", label: "Ano" },
  { key: "custom", label: "Personalizado" },
];

const EMPTY_FORM = () => ({
  clientId: "",
  landingPageId: "",
  date: todayISO(),
  implantationValue: "",
  subscriptionValue: "",
  subscriptionMode: "junto",
  billingDay: "",
  leadId: "", // venda que veio de um lead (interligação)
});

// Data da 1ª mensalidade de uma venda (vendas antigas, sem essa informação, começam no dia da venda).
const subStartOf = (s) => s.subscriptionStart || s.date;

// Campos da mensalidade (usados na nova venda e na edição de uma venda já feita).
function SubscriptionFields({ date, mode, billingDay, onChange }) {
  const day = billingDay === "" ? dayOf(date) : billingDay;
  const first = firstChargeDate(date, mode, day);
  return (
    <>
      <div className="two-col">
        <label>
          Mensalidade começa
          <select value={mode} onChange={(e) => onChange({ subscriptionMode: e.target.value })}>
            {SUB_MODES.map((m) => (
              <option key={m.key} value={m.key}>{m.label}</option>
            ))}
          </select>
        </label>
        <label>
          Dia do pagamento (todo mês)
          <input
            type="number"
            min="1"
            max="31"
            inputMode="numeric"
            value={billingDay}
            placeholder={String(dayOf(date))}
            onChange={(e) => onChange({ billingDay: e.target.value === "" ? "" : String(Math.min(31, Math.max(1, Number(e.target.value) || 1))) })}
          />
        </label>
      </div>
      {first && (
        <span className="hint">
          1ª mensalidade em <b>{formatDate(first)}</b>
          {mode === "junto" ? " (junto com a implantação)" : ""}, depois todo dia {day}.
        </span>
      )}
    </>
  );
}

export default function Vendas() {
  const navigate = useNavigate();
  const { data: sales } = useCollection("sales", "date", "desc");
  const { data: clients } = useCollection("clients", "createdAt", "desc");
  const { data: pages } = useCollection("landingPages", "createdAt", "desc");
  const { data: leads } = useCollection("leads", "createdAt", "desc");
  const { profile } = useAuth();

  const [range, setRange] = useState("mes");
  const [customStart, setCustomStart] = useState(todayISO());
  const [customEnd, setCustomEnd] = useState(todayISO());
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editSale, setEditSale] = useState(null); // venda cuja mensalidade está sendo editada
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(
    () => sales.filter((s) => matchesRange(s.date, range, customStart, customEnd)),
    [sales, range, customStart, customEnd]
  );

  // Barras por dia (ou por mês, em períodos longos), separando implantação e assinatura.
  const { chartData, byMonth } = useMemo(() => {
    const [from, to] = rangeBounds(range, customStart, customEnd);
    const days = [];
    for (let d = from; d <= to && days.length < 400; d = addDays(d, 1)) days.push(d);
    const monthly = days.length > 62;
    const buckets = new Map();
    const keyOf = (d) => (monthly ? d.slice(0, 7) : d);
    days.forEach((d) => {
      const k = keyOf(d);
      if (!buckets.has(k)) buckets.set(k, { key: k, Implantação: 0, Assinatura: 0 });
    });
    // A implantação cai no dia da venda; a assinatura, no dia da 1ª mensalidade.
    for (const s of sales) {
      const bi = buckets.get(keyOf(s.date));
      if (bi) bi.Implantação += s.implantationValue || 0;
      const bs = buckets.get(keyOf(subStartOf(s)));
      if (bs) bs.Assinatura += s.subscriptionValue || 0;
    }
    const data = [...buckets.values()].map((b) => ({
      ...b,
      label: monthly ? MONTHS[Number(b.key.slice(5, 7)) - 1] : String(Number(b.key.slice(8, 10))),
      total: b.Implantação + b.Assinatura,
    }));
    return { chartData: data, byMonth: monthly };
  }, [sales, range, customStart, customEnd]);

  const best = chartData.reduce((m, d) => (d.total > (m?.total || 0) ? d : m), null);
  const bestLabel = best
    ? byMonth
      ? `${MONTHS_FULL[Number(best.key.slice(5, 7)) - 1]} de ${best.key.slice(0, 4)}`
      : `Dia ${formatDate(best.key)}`
    : "Sem vendas no período";

  const totals = useMemo(() => {
    const implantation = filtered.reduce((a, s) => a + (s.implantationValue || 0), 0);
    const subscription = sales
      .filter((s) => matchesRange(subStartOf(s), range, customStart, customEnd))
      .reduce((a, s) => a + (s.subscriptionValue || 0), 0);
    return { implantation, subscription, total: implantation + subscription };
  }, [filtered, sales, range, customStart, customEnd]);

  const mobile = useMobile();
  useUrlAction("novo", (_, from) => {
    const lead = leads.find((l) => l.id === from.lead);
    setForm({
      ...EMPTY_FORM(),
      clientId: from.cliente,
      landingPageId: from.page,
      leadId: from.lead,
      implantationValue: typeof lead?.value === "number" ? String(lead.value) : "",
    });
    setShowForm(true);
  });

  // Escolheu o cliente: se ele só tem uma page, já preenche. Escolheu a page: preenche o dono dela.
  function pickClient(clientId) {
    const own = pages.filter((p) => p.clientId === clientId);
    setForm({ ...form, clientId, landingPageId: form.landingPageId || (own.length === 1 ? own[0].id : "") });
  }
  function pickPage(landingPageId) {
    setForm({ ...form, landingPageId, clientId: form.clientId || pageOf(landingPageId)?.clientId || "" });
  }
  // As pages do cliente escolhido aparecem primeiro na lista.
  const pagesForForm = [...pages].sort((a, b) => (b.clientId === form.clientId && !!form.clientId) - (a.clientId === form.clientId && !!form.clientId));

  function pageOf(id) { return pages.find((p) => p.id === id); }
  function clientOf(id) { return clients.find((c) => c.id === id); }

  async function handleCreateSale(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const implantationValue = Number(form.implantationValue) || 0;
      const subscriptionValue = Number(form.subscriptionValue) || 0;
      const billingDay = Number(form.billingDay) || dayOf(form.date);
      const subscriptionStart = firstChargeDate(form.date, form.subscriptionMode, billingDay);
      const subInfo = subscriptionValue > 0 ? { subscriptionMode: form.subscriptionMode, billingDay, subscriptionStart } : {};

      const saleRef = await addDoc(collection(db, "sales"), {
        clientId: form.clientId,
        landingPageId: form.landingPageId,
        date: form.date,
        implantationValue,
        subscriptionValue,
        ...subInfo,
        ...(form.leadId ? { leadId: form.leadId } : {}),
        createdBy: profile?.nickname || "—",
        createdAt: serverTimestamp(),
      });
      notify({
        kind: "sale",
        title: `💰 Nova venda: ${formatBRL(implantationValue + subscriptionValue)}`,
        body: [clientOf(form.clientId)?.name, pageOf(form.landingPageId)?.title, `por ${profile?.nickname || "alguém"}`]
          .filter(Boolean)
          .join(" · "),
        url: "/vendas",
        tag: "sales",
      });

      if (implantationValue > 0) {
        await addDoc(collection(db, "financeEntries"), {
          type: "entrada",
          value: implantationValue,
          date: form.date,
          description: `Implantação · ${pageOf(form.landingPageId)?.title || ""}`,
          source: "implantacao",
          saleId: saleRef.id,
          landingPageId: form.landingPageId,
          createdAt: serverTimestamp(),
        });
      }

      if (subscriptionValue > 0) {
        await addDoc(collection(db, "subscriptions"), {
          clientId: form.clientId,
          landingPageId: form.landingPageId,
          saleId: saleRef.id,
          value: subscriptionValue,
          startDate: subscriptionStart,
          saleDate: form.date,
          startMode: form.subscriptionMode,
          billingDay,
          active: true,
          deactivatedAt: null,
          createdAt: serverTimestamp(),
        });
      }

      // A venda já está salva: se a ligação falhar, só avisa.
      try {
        const lead = leads.find((l) => l.id === form.leadId) || leads.find((l) => l.clientId === form.clientId && l.status !== "Fechado");
        await linkAfterSale({ page: pageOf(form.landingPageId), clientId: form.clientId, lead, value: implantationValue });
      } catch (err) {
        console.error("Venda salva, mas a ligação falhou:", err);
      }

      setForm(EMPTY_FORM());
      setShowForm(false);
    } finally {
      setSaving(false);
    }
  }

  // Muda quando a mensalidade começa e o dia de pagamento de uma venda já feita
  // (atualiza a venda e a assinatura ligada a ela, que é o que o Financeiro usa).
  async function saveSubscriptionEdit(e) {
    e.preventDefault();
    const s = editSale;
    setSaving(true);
    try {
      const billingDay = Number(s.billingDay) || dayOf(s.date);
      const subscriptionStart = firstChargeDate(s.date, s.subscriptionMode, billingDay);
      const batch = writeBatch(db);
      batch.update(doc(db, "sales", s.id), { subscriptionMode: s.subscriptionMode, billingDay, subscriptionStart });
      const subs = await getDocs(query(collection(db, "subscriptions"), where("saleId", "==", s.id)));
      subs.docs.forEach((d) =>
        batch.update(d.ref, { startDate: subscriptionStart, saleDate: s.date, startMode: s.subscriptionMode, billingDay })
      );
      await batch.commit();
      setEditSale(null);
    } catch (err) {
      console.error(err);
      alert("Não deu para salvar: " + (err.message || "erro"));
    } finally {
      setSaving(false);
    }
  }

  function editMonthly(s) {
    setEditSale({ ...s, subscriptionMode: s.subscriptionMode || "junto", billingDay: String(s.billingDay || dayOf(subStartOf(s))) });
  }

  function goToPage(landingPageId) {
    navigate("/landing-pages", { state: { openPageId: landingPageId } });
  }

  return (
    <div>
      {mobile ? (
        <>
          <MHead title="Vendas" sub={`${filtered.length} ${filtered.length === 1 ? "venda" : "vendas"} no período`} />
          <MChips
            label="Período"
            value={range}
            onChange={setRange}
            items={["mes", "semana", "ano", "dia", "custom"].map((k) => ({ key: k, label: k === "mes" ? "30 dias" : k === "semana" ? "7 dias" : k === "ano" ? "12 meses" : k === "dia" ? "Hoje" : "Escolher datas" }))}
          />
          {range === "custom" && (
            <div className="m-dates">
              <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} aria-label="De" />
              <span>até</span>
              <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} aria-label="Até" />
            </div>
          )}
          <div className="m-big">{formatBRL(totals.total)}</div>
          <p className="m-big-sub">
            {formatBRL(totals.implantation)} de implantação e {formatBRL(totals.subscription)} de assinatura
          </p>
          {chartData.length > 1 && (
            <MBars
              label={byMonth ? "Vendas por mês" : "Vendas por dia"}
              format={formatBRL}
              data={chartData.map((d) => ({
                key: d.key,
                label: d.label,
                value: d.total,
                name: byMonth ? `${MONTHS_FULL[Number(d.key.slice(5, 7)) - 1]} de ${d.key.slice(0, 4)}` : formatDate(d.key),
              }))}
            />
          )}
          <MSection title="Histórico">
            {sales.map((s) => (
              <div key={s.id} className="m-sale">
                <MRow
                  title={clientOf(s.clientId)?.name || "Cliente removido"}
                  detail={`${pageOf(s.landingPageId)?.title || "Page removida"}, ${formatDate(s.date)}`}
                  onClick={() => goToPage(s.landingPageId)}
                  right={<b className="m-val">{formatBRL((s.implantationValue || 0) + (s.subscriptionValue || 0))}</b>}
                />
                {s.subscriptionValue > 0 && (
                  <button type="button" className="m-sale-sub" onClick={() => editMonthly(s)}>
                    Mensalidade de {formatBRL(s.subscriptionValue)}, todo dia {s.billingDay || dayOf(subStartOf(s))} a partir de {formatDate(subStartOf(s))}
                    <Icon name="edit" size={14} />
                  </button>
                )}
              </div>
            ))}
            {sales.length === 0 && <MEmpty>Nenhuma venda ainda. Toque no + para registrar a primeira.</MEmpty>}
          </MSection>
        </>
      ) : (
        <>
          <header className="content-header row">
            <div>
              <h2>Vendas</h2>
              <p className="muted">Dashboard de vendas e histórico completo.</p>
            </div>
            <button className="btn btn-gradient" onClick={() => { setForm(EMPTY_FORM()); setShowForm(true); }}>+ Nova venda</button>
          </header>

          <div className="filter-row">
            {RANGES.map((r) => (
              <button key={r.key} className={"period-tab" + (range === r.key ? " active" : "")} onClick={() => setRange(r.key)}>
                {r.label}
              </button>
            ))}
            {range === "custom" && (
              <>
                <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
                <span className="muted">até</span>
                <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
              </>
            )}
          </div>

          <div className="kpi-row">
            <StatCard main label="Total no período" value={formatBRL(totals.total)} accent={C.b} tone="tone-b" sub={`${filtered.length} ${filtered.length === 1 ? "venda" : "vendas"}`} />
            <StatCard label={byMonth ? "Melhor mês" : "Melhor dia"} value={formatBRL(best?.total || 0)} sub={bestLabel} />
            <StatCard label="Implantações" value={formatBRL(totals.implantation)} accent={C.a} />
            <StatCard label="Assinaturas" value={formatBRL(totals.subscription)} accent={C.b} />
          </div>

          <ChartCard title={byMonth ? "Vendas por mês" : "Vendas por dia"}>
            <div className="chart-box">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={chartData} barCategoryGap="22%" margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={8} />
                  <YAxis {...axisProps} tickFormatter={shortMoney} width={44} />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    content={
                      <GlassTooltip
                        labelFormatter={(l, p) => {
                          const k = p?.[0]?.payload?.key || "";
                          return byMonth ? `${MONTHS_FULL[Number(k.slice(5, 7)) - 1]} de ${k.slice(0, 4)}` : formatDate(k);
                        }}
                      />
                    }
                  />
                  <Bar dataKey="Implantação" stackId="v" fill={C.a} shape={stackShape} maxBarSize={34} />
                  <Bar dataKey="Assinatura" stackId="v" fill={C.b} shape={stackShape} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <LegendRows
              items={[
                { name: "Implantação", color: C.a, value: totals.implantation },
                { name: "Assinatura", color: C.b, value: totals.subscription },
              ]}
            />
          </ChartCard>

          <h3 className="section-title">Histórico de vendas</h3>
          <div className="table-card">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Cliente</th>
                  <th>Landing page</th>
                  <th className="num">Implantação</th>
                  <th className="num">Assinatura</th>
                  <th className="num">Valor</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {sales.map((s) => (
                  <tr key={s.id}>
                    <td>{formatDate(s.date)}</td>
                    <td>{clientOf(s.clientId)?.name || "—"}</td>
                    <td>{pageOf(s.landingPageId)?.title || "—"}</td>
                    <td className="num mono">{formatBRL(s.implantationValue)}</td>
                    <td className="num">
                      <span className="mono">{formatBRL(s.subscriptionValue)}</span>
                      {s.subscriptionValue > 0 && (
                        <div className="sale-sub-info">
                          {subscriptionSummary(s.subscriptionMode || "junto", s.billingDay, subStartOf(s), formatDate)}{" "}
                          <button
                            className="btn-link"
                            onClick={() => editMonthly(s)}
                          >
                            alterar
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="num mono positive">{formatBRL((s.implantationValue || 0) + (s.subscriptionValue || 0))}</td>
                    <td><button className="btn-link" onClick={() => goToPage(s.landingPageId)}>ver página</button></td>
                  </tr>
                ))}
                {sales.length === 0 && <tr><td colSpan={7} className="muted empty">Nenhuma venda registrada ainda.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {showForm && (
        <div className="modal-backdrop" onClick={() => setShowForm(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowForm(false)}>✕</button>
            <form onSubmit={handleCreateSale} className="lp-form">
              <h3>Nova venda</h3>

              <label>
                Cliente
                <select required value={form.clientId} onChange={(e) => pickClient(e.target.value)}>
                  <option value="">— selecione —</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.brandName ? ` · ${c.brandName}` : ""}</option>)}
                </select>
                {clients.length === 0 && <span className="hint">Cadastre um cliente primeiro na aba Clientes.</span>}
              </label>

              <label>
                Landing page
                <select required value={form.landingPageId} onChange={(e) => pickPage(e.target.value)}>
                  <option value="">— selecione —</option>
                  {pagesForForm.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
                {pages.length === 0 && <span className="hint">Cadastre a landing page primeiro na aba Landing Pages.</span>}
              </label>

              <div className="two-col">
                <label>
                  Data
                  <input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </label>
              </div>
              <div className="two-col">
                <label>
                  Valor de implantação
                  <input type="number" step="0.01" value={form.implantationValue} onChange={(e) => setForm({ ...form, implantationValue: e.target.value })} placeholder="0,00" />
                </label>
                <label>
                  Valor de assinatura (mensal)
                  <input type="number" step="0.01" value={form.subscriptionValue} onChange={(e) => setForm({ ...form, subscriptionValue: e.target.value })} placeholder="0,00" />
                </label>
              </div>
              {Number(form.subscriptionValue) > 0 && (
                <SubscriptionFields
                  date={form.date}
                  mode={form.subscriptionMode}
                  billingDay={form.billingDay}
                  onChange={(patch) => setForm({ ...form, ...patch })}
                />
              )}

              <div className="modal-actions">
                <button className="btn btn-gradient" type="submit" disabled={saving || !clients.length || !pages.length}>
                  {saving ? "Salvando…" : "Registrar venda"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editSale && (
        <div className="modal-backdrop" onClick={() => !saving && setEditSale(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setEditSale(null)}>✕</button>
            <form onSubmit={saveSubscriptionEdit} className="lp-form">
              <h3>Mensalidade</h3>
              <p className="muted" style={{ margin: 0 }}>
                {clientOf(editSale.clientId)?.name || "Venda"} · venda de {formatDate(editSale.date)} ·{" "}
                {formatBRL(editSale.subscriptionValue)}/mês
              </p>
              <SubscriptionFields
                date={editSale.date}
                mode={editSale.subscriptionMode}
                billingDay={editSale.billingDay}
                onChange={(patch) => setEditSale({ ...editSale, ...patch })}
              />
              <div className="modal-actions">
                <button type="button" className="btn-link" onClick={() => setEditSale(null)} disabled={saving}>cancelar</button>
                <button className="btn btn-gradient" type="submit" disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
