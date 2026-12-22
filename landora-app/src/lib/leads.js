// Funil dos leads: qualificado, proposta, fechou e valor, sempre coerentes com o status.
// Campos no Firestore: originPostId, originPostTitle, qualified, proposal, closed ("" | "sim" | "nao"), value (número ou null).

export const SEM_POST = "sem-post"; // o lead não veio de um post

// Lead antigo não tem os campos novos: deduz o que o status já diz.
export function funnelOf(lead) {
  const status = lead?.status || "Novo";
  return {
    originPostId: lead?.originPostId || "",
    originPostTitle: lead?.originPostTitle || "",
    qualified: lead?.qualified || "",
    proposal: lead?.proposal || (status === "Proposta" ? "sim" : ""),
    closed: lead?.closed || (status === "Fechado" ? "sim" : status === "Perdido" ? "nao" : ""),
    value: typeof lead?.value === "number" ? lead.value : null,
  };
}

// Mudou um dos três, os outros acompanham. Ex.: fechou = sim → status Fechado.
export function syncFunnel(current, key, value) {
  const next = { status: current.status || "Novo", proposal: current.proposal || "", closed: current.closed || "", [key]: value };
  if (key === "status") {
    if (value === "Proposta") next.proposal = "sim";
    next.closed = value === "Fechado" ? "sim" : value === "Perdido" ? "nao" : "";
  }
  if (key === "closed") {
    if (value === "sim") next.status = "Fechado";
    else if (value === "nao") next.status = "Perdido";
    else if (["Fechado", "Perdido"].includes(next.status)) next.status = next.proposal === "sim" ? "Proposta" : "Em contato";
  }
  if (key === "proposal") {
    if (value === "sim" && ["Novo", "Em contato"].includes(next.status)) next.status = "Proposta";
    if (value !== "sim" && next.status === "Proposta") next.status = "Em contato";
  }
  return next;
}

// "1.500,00", "1500", "R$ 1.500" ou "1500.50" → número. Vazio → null. Inválido → NaN.
export function parseMoney(text) {
  let t = String(text ?? "").replace(/R\$|\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
}
export const formatMoney = (n) => (typeof n === "number" ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "");
export const moneyInput = (n) => (typeof n === "number" ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
