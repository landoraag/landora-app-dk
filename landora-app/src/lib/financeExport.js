// Planilha do Dinheiro → Exportar: resumo dos ciclos, lançamentos, vendas, assinaturas e clientes.
import { addDays, todayISO } from "./format";
import { cycleTotals, dayOf, getCyclesRange } from "./finance";
import { downloadXlsx } from "./xlsx";

export function exportFinanceExcel({ entries, subscriptions, sales, clients, pages, resetDay }) {
  const cycles = getCyclesRange(resetDay || 1, 6);
  const clientName = (id) => clients.find((c) => c.id === id)?.name || "—";
  const pageTitle = (id) => pages.find((p) => p.id === id)?.title || "—";
  const resumo = cycles.map((c) => ({ label: c.label, start: c.start, end: addDays(c.end, -1), ...cycleTotals(c, entries, subscriptions) }));
  downloadXlsx(`Landora-financeiro-${todayISO()}`, [
    {
      name: "Resumo por ciclo",
      columns: [
        { header: "Ciclo", key: "label" },
        { header: "Início", key: "start", type: "date" },
        { header: "Fim", key: "end", type: "date" },
        { header: "Entradas manuais", key: "manualIn", type: "money", width: 18 },
        { header: "Implantações", key: "implant", type: "money", width: 16 },
        { header: "Assinaturas", key: "assinaturas", type: "money", width: 16 },
        { header: "Total de entradas", key: "entradasTotal", type: "money", width: 18 },
        { header: "Saídas", key: "saidas", type: "money", width: 14 },
        { header: "Saldo", key: "saldo", type: "money", width: 14 },
      ],
      rows: resumo,
    },
    {
      name: "Lançamentos",
      columns: [
        { header: "Data", key: "date", type: "date" },
        { header: "Tipo", value: (e) => (e.type === "entrada" ? "Entrada" : "Saída") },
        { header: "Descrição", value: (e) => e.description || (e.source === "implantacao" ? "Implantação (automático)" : ""), width: 44 },
        { header: "Origem", value: (e) => (e.source === "implantacao" ? "Venda" : "Manual") },
        { header: "Valor", key: "value", type: "money", width: 14 },
      ],
      rows: [...entries].sort((a, b) => (a.date < b.date ? 1 : -1)),
    },
    {
      name: "Vendas",
      columns: [
        { header: "Data", key: "date", type: "date" },
        { header: "Cliente", value: (v) => clientName(v.clientId), width: 28 },
        { header: "Landing page", value: (v) => pageTitle(v.landingPageId), width: 32 },
        { header: "Implantação", key: "implantationValue", type: "money", width: 16 },
        { header: "Assinatura mensal", key: "subscriptionValue", type: "money", width: 18 },
        { header: "Vendido por", key: "createdBy", width: 18 },
      ],
      rows: sales,
    },
    {
      name: "Assinaturas",
      columns: [
        { header: "Cliente", value: (x) => clientName(x.clientId), width: 28 },
        { header: "Landing page", value: (x) => pageTitle(x.landingPageId), width: 32 },
        { header: "Valor mensal", key: "value", type: "money", width: 16 },
        { header: "1ª mensalidade", key: "startDate", type: "date" },
        { header: "Dia do pagamento", value: (x) => x.billingDay || dayOf(x.startDate), width: 16 },
        { header: "Situação", value: (x) => (x.active ? "Ativa" : "Desativada") },
        { header: "Desativada em", key: "deactivatedAt", type: "date", width: 16 },
      ],
      rows: subscriptions,
    },
    {
      name: "Clientes",
      columns: [
        { header: "Nome", key: "name", width: 28 },
        { header: "Marca", key: "brandName", width: 24 },
        { header: "Telefone", key: "phone", width: 18 },
        { header: "E-mail", key: "email", width: 30 },
        { header: "Local", key: "location", width: 24 },
      ],
      rows: clients,
    },
  ]);
}
