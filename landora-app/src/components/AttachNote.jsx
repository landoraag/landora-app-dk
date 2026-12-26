// Aviso "Ligada a Fulano" nos formulários de tarefa e de compromisso.
import { useCollection } from "../lib/useCollection";

export default function AttachNote({ leadId, clientId, onClear }) {
  const { data: leads } = useCollection("leads", "createdAt", "desc");
  const { data: clients } = useCollection("clients", "createdAt", "desc");
  const client = clientId && clients.find((c) => c.id === clientId);
  const lead = !client && leadId && leads.find((l) => l.id === leadId);
  if (!client && !lead) return null;
  return (
    <p className="attach-note">
      <span>
        Ligado ao {client ? "cliente" : "lead"} <b>{client ? client.brandName || client.name : lead.company || lead.name}</b>
      </span>
      <button type="button" className="btn-link" onClick={onClear}>
        tirar
      </button>
    </p>
  );
}
