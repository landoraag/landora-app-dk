// Interligação das abas: quem é de quem.
//
// Caminho do negócio:  Radar / Site / Post  →  Lead  →  Cliente  →  Page  →  Venda (→ Financeiro)
// Tarefas e compromissos se prendem a qualquer ponto do caminho.
//
// Campos novos, TODOS opcionais (documento antigo, sem eles, continua funcionando igual):
//   leads:        clientId, radarId, siteThreadId
//   clients:      leadId
//   landingPages: clientId
//   sales:        leadId
//   tasks:        leadId, clientId
//   events:       leadId, clientId
// Este arquivo só faz contas (não lê nem grava nada no banco).

const digits = (v) => String(v || "").replace(/\D/g, "");
// Telefone sem o 55 da frente. "" se estiver incompleto (não serve para comparar).
export const phoneKey = (v) => {
  let d = digits(v);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  return d.length >= 10 ? d : "";
};
const mailKey = (v) => String(v || "").trim().toLowerCase();

export function sameContact(a, b) {
  const p = phoneKey(a?.phone);
  if (p && p === phoneKey(b?.phone)) return true;
  const m = mailKey(a?.email);
  return !!m && m.includes("@") && m === mailKey(b?.email);
}

const byId = (list, id) => (id ? list.find((x) => x.id === id) || null : null);

// Tudo que se liga a um lead, cliente ou page. data = { leads, clients, pages, sales, tasks, events }
export function relatedTo(kind, id, data) {
  const { leads, clients, pages, sales, tasks, events } = data;
  const ids = { leads: new Set(), clients: new Set(), pages: new Set() };

  if (kind === "lead") {
    const l = byId(leads, id);
    ids.leads.add(id);
    if (l?.clientId) ids.clients.add(l.clientId);
  } else if (kind === "client") {
    ids.clients.add(id);
  } else {
    const p = byId(pages, id);
    ids.pages.add(id);
    if (p?.clientId) ids.clients.add(p.clientId);
    // Page antiga, sem cliente anotado: a venda diz de quem é.
    else sales.filter((s) => s.landingPageId === id && s.clientId).forEach((s) => ids.clients.add(s.clientId));
  }

  for (const c of ids.clients) {
    leads.filter((l) => l.clientId === c).forEach((l) => ids.leads.add(l.id));
    const lead = byId(clients, c)?.leadId;
    if (lead) ids.leads.add(lead);
    if (kind !== "page") {
      pages.filter((p) => p.clientId === c).forEach((p) => ids.pages.add(p.id));
      sales.filter((s) => s.clientId === c && s.landingPageId).forEach((s) => ids.pages.add(s.landingPageId));
    }
  }

  const mine = (x) =>
    kind === "page"
      ? ids.pages.has(x.pageId) || (!x.pageId && (ids.clients.has(x.clientId) || ids.leads.has(x.leadId)))
      : ids.pages.has(x.pageId) || ids.clients.has(x.clientId) || ids.leads.has(x.leadId);

  return {
    leads: leads.filter((l) => ids.leads.has(l.id)),
    clients: clients.filter((c) => ids.clients.has(c.id)),
    pages: pages.filter((p) => ids.pages.has(p.id)),
    sales: sales.filter((s) => (kind === "page" ? s.landingPageId === id : ids.clients.has(s.clientId) || (s.leadId && ids.leads.has(s.leadId)))),
    tasks: tasks.filter((t) => t.status !== "done" && mine(t)),
    events: events.filter(mine),
  };
}

// Cadastros antigos, ainda sem ligação, que parecem ser a mesma pessoa (mesmo telefone ou e-mail).
export function suggestFor(kind, id, data) {
  if (kind === "lead") {
    const l = byId(data.leads, id);
    if (!l || byId(data.clients, l.clientId)) return null;
    const client = data.clients.find((c) => sameContact(c, l));
    return client ? { lead: l, client } : null;
  }
  if (kind === "client") {
    const c = byId(data.clients, id);
    if (!c || data.leads.some((l) => l.clientId === id)) return null; // já tem lead ligado
    const lead = data.leads.find((l) => !byId(data.clients, l.clientId) && sameContact(c, l));
    return lead ? { lead, client: c } : null;
  }
  return null;
}

// Próximo passo que falta no caminho (é o que o botão principal oferece). null = caminho completo.
export function nextStep(kind, rel) {
  if (kind === "lead" && !rel.clients.length) return "client";
  if (kind === "page" && !rel.clients.length) return null; // escolher o cliente é na edição da page
  if (!rel.pages.length) return "page";
  if (!rel.sales.length) return "sale";
  return null;
}

// Ficha de cliente a partir de um lead.
export const clientFromLead = (l) => ({
  name: l.name || l.company || "",
  brandName: l.company || "",
  phone: l.phone || "",
  email: l.email || "",
  location: l.address || "",
  leadId: l.id,
});
