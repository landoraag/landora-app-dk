// Gravações da interligação. Tudo parte de um toque da pessoa e vai num lote só: ou grava tudo, ou nada.
import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { db } from "./firebase";
import { clientFromLead } from "./links";
import { funnelOf, syncFunnel } from "./leads";

const closed = (lead) => syncFunnel({ status: lead.status, ...funnelOf(lead) }, "status", "Fechado");

// "Virou cliente": cria a ficha do cliente com os dados do lead e marca o lead como Fechado.
export async function leadToClient(lead) {
  const batch = writeBatch(db);
  const ref = doc(collection(db, "clients"));
  batch.set(ref, { ...clientFromLead(lead), createdAt: serverTimestamp() });
  batch.update(doc(db, "leads", lead.id), { ...closed(lead), clientId: ref.id, updatedAt: serverTimestamp() });
  await batch.commit();
  return ref.id;
}

// Liga um lead a um cliente que já existe (não muda mais nada nos dois).
export async function linkLeadToClient(lead, client) {
  const batch = writeBatch(db);
  batch.update(doc(db, "leads", lead.id), { clientId: client.id, updatedAt: serverTimestamp() });
  if (!client.leadId) batch.update(doc(db, "clients", client.id), { leadId: lead.id, updatedAt: serverTimestamp() });
  await batch.commit();
}

// Depois de registrar uma venda: anota de quem é a page e fecha o lead, se a venda veio de um.
export async function linkAfterSale({ page, clientId, lead, value }) {
  const batch = writeBatch(db);
  let n = 0;
  if (page && clientId && !page.clientId) {
    batch.update(doc(db, "landingPages", page.id), { clientId });
    n++;
  }
  if (lead) {
    const next = { ...closed(lead), updatedAt: serverTimestamp() };
    if (!lead.clientId) next.clientId = clientId;
    if (typeof lead.value !== "number" && value > 0) next.value = value;
    batch.update(doc(db, "leads", lead.id), next);
    n++;
  }
  if (n) await batch.commit();
}
