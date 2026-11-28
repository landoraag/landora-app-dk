// Cálculos do financeiro (usados na aba Financeiro e na tela de Início).
import { addDays, getCycleInfo, todayISO } from "./format";

// Os últimos `count` ciclos (do mais antigo ao atual), respeitando o dia de corte.
export function getCyclesRange(resetDay, count = 6) {
  const cycles = [];
  let cursor = todayISO();
  for (let i = 0; i < count; i++) {
    const info = getCycleInfo(cursor, resetDay);
    cycles.unshift(info);
    cursor = addDays(info.start, -1);
  }
  return cycles;
}

export function subscriptionActiveInCycle(sub, cycle) {
  if (sub.startDate >= cycle.end) return false;
  if (sub.deactivatedAt && sub.deactivatedAt < cycle.start) return false;
  return true;
}

// Totais de um ciclo: entradas manuais, implantações, assinaturas, saídas e saldo.
export function cycleTotals(cycle, entries, subscriptions) {
  const cycleEntries = entries.filter((e) => e.date >= cycle.start && e.date < cycle.end);
  const manualIn = cycleEntries.filter((e) => e.type === "entrada" && e.source === "manual").reduce((s, e) => s + e.value, 0);
  const implant = cycleEntries.filter((e) => e.source === "implantacao").reduce((s, e) => s + e.value, 0);
  const saidas = cycleEntries.filter((e) => e.type === "saida").reduce((s, e) => s + e.value, 0);
  const assinaturas = subscriptions.filter((s) => subscriptionActiveInCycle(s, cycle)).reduce((s, sub) => s + sub.value, 0);
  const entradasTotal = manualIn + implant + assinaturas;
  return { manualIn, implant, saidas, assinaturas, entradasTotal, saldo: entradasTotal - saidas };
}

/* ---------------- Mensalidades: quando começam e dia de pagamento ---------------- */
// Na venda escolhe-se:
//   startMode  "junto"       -> a 1ª mensalidade é paga junto com a implantação (no dia da venda)
//              "segundo_mes" -> a 1ª mensalidade é só no mês seguinte, no dia combinado
//   billingDay 1–31          -> dia do mês combinado para pagar (em meses mais curtos vale o último dia)
// A assinatura guarda startDate = data da 1ª mensalidade; o Financeiro conta a partir dela.

export const SUB_MODES = [
  { key: "junto", label: "Junto com a implantação" },
  { key: "segundo_mes", label: "A partir do 2º mês" },
];

const pad2 = (n) => String(n).padStart(2, "0");
const lastDayOf = (y, m0) => new Date(y, m0 + 1, 0).getDate();

// Data no dia `day` do mês (y, m0 = 0–11), ajustando para o último dia se o mês for mais curto.
export function dateOnDay(y, m0, day) {
  return `${y}-${pad2(m0 + 1)}-${pad2(Math.min(Math.max(1, Number(day) || 1), lastDayOf(y, m0)))}`;
}

export const dayOf = (dateStr) => Number(String(dateStr || "").slice(8, 10)) || 1;

// Data da 1ª mensalidade.
export function firstChargeDate(saleDate, mode, billingDay) {
  if (!saleDate) return "";
  if (mode !== "segundo_mes") return saleDate;
  const [y, m] = saleDate.split("-").map(Number); // m = 1–12; o mês seguinte (0–11) é o próprio m
  return m === 12 ? dateOnDay(y + 1, 0, billingDay || dayOf(saleDate)) : dateOnDay(y, m, billingDay || dayOf(saleDate));
}

// Próximo pagamento (hoje ou depois) de uma assinatura ativa; "" se estiver desativada.
export function nextChargeDate(sub, today = todayISO()) {
  if (!sub?.active || !sub.startDate) return "";
  if (today <= sub.startDate) return sub.startDate;
  const day = sub.billingDay || dayOf(sub.startDate);
  let [y, m] = today.split("-").map(Number);
  m -= 1;
  for (let i = 0; i < 3; i++) {
    const d = dateOnDay(y, m, day);
    if (d >= today) return d;
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return "";
}

// Texto curto: "todo dia 19 · 1ª em 19/12/2026".
export function subscriptionSummary(mode, billingDay, firstDate, formatDate) {
  const day = billingDay || dayOf(firstDate);
  return `todo dia ${day} · 1ª ${mode === "segundo_mes" ? "em" : "junto, em"} ${formatDate(firstDate)}`;
}
