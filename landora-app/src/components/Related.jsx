// "Caminho" de um lead, cliente ou page: mostra o que já está ligado, abre cada parte com um toque
// e oferece o próximo passo. Não faz leituras extras: usa as listas que o app já mantém abertas.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useCollection } from "../lib/useCollection";
import { formatBRL, formatDate, todayISO } from "../lib/format";
import { nextStep, relatedTo, suggestFor } from "../lib/links";
import { leadToClient, linkLeadToClient } from "../lib/linkActions";
import { sortTasks, taskWhen } from "../lib/tasks";
import Icon from "./Icons";

const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();

export default function Related({ kind, id, name }) {
  const { data: leads } = useCollection("leads", "createdAt", "desc");
  const { data: clients } = useCollection("clients", "createdAt", "desc");
  const { data: pages } = useCollection("landingPages", "createdAt", "desc");
  const { data: sales } = useCollection("sales", "date", "desc");
  const { data: tasks } = useCollection("tasks", "createdAt", "desc");
  const { data: events } = useCollection("events", "date", "asc");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const data = { leads, clients, pages, sales, tasks, events };
  const rel = useMemo(() => relatedTo(kind, id, data), [kind, id, leads, clients, pages, sales, tasks, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggestion = useMemo(() => suggestFor(kind, id, data), [kind, id, leads, clients]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = nextStep(kind, rel);

  const lead = rel.leads[0];
  const client = rel.clients[0];
  const page = rel.pages[0];
  const today = todayISO();
  const upcoming = rel.events.filter((e) => e.date >= today && !e.done).slice(0, 3);
  const openTasks = sortTasks(rel.tasks);
  const total = rel.sales.reduce((n, s) => n + (s.implantationValue || 0), 0);

  async function run(fn) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      console.error(e);
      setError("Não deu para ligar agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  const attach = kind === "lead" ? { lead: id, cliente: client?.id } : kind === "client" ? { cliente: id } : { page: id, cliente: client?.id };
  const saleQuery = q({ novo: 1, cliente: client?.id, page: page?.id, lead: lead?.id });

  const steps = [
    { key: "lead", label: "Lead", list: rel.leads, to: (x) => `/leads?abrir=${x.id}`, text: (x) => x.company || x.name },
    { key: "client", label: "Cliente", list: rel.clients, to: (x) => `/clientes?abrir=${x.id}`, text: (x) => x.brandName || x.name },
    { key: "page", label: "Page", list: rel.pages, to: (x) => `/landing-pages?abrir=${x.id}`, text: (x) => x.title },
    { key: "sale", label: "Venda", list: rel.sales, to: () => "/vendas", text: () => formatBRL(total).replace(/,00$/, "") },
  ];

  return (
    <section className="rel" aria-label={`Ligações de ${name || "este cadastro"}`}>
      <ol className="rel-steps">
        {steps.map((s) => {
          const x = s.list[0];
          const here = s.key === kind;
          const body = (
            <>
              <i aria-hidden="true">{x ? <Icon name="check" size={13} strokeWidth={3} /> : null}</i>
              <span>{s.label}</span>
              <b>{x ? s.text(x) : "Falta"}</b>
              {s.list.length > 1 && s.key !== "sale" && <small>e mais {s.list.length - 1}</small>}
            </>
          );
          return (
            <li key={s.key} className={(x ? "on" : "") + (here ? " here" : "")}>
              {x && !here ? <Link to={s.to(x)}>{body}</Link> : <div>{body}</div>}
            </li>
          );
        })}
      </ol>

      {suggestion && (
        <div className="rel-suggest">
          <p>
            {kind === "lead"
              ? `Já existe o cliente ${suggestion.client.name} com o mesmo contato.`
              : `O lead ${suggestion.lead.company || suggestion.lead.name} tem o mesmo contato.`}{" "}
            É a mesma pessoa?
          </p>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => linkLeadToClient(suggestion.lead, suggestion.client))}>
            Sim, ligar os dois
          </button>
        </div>
      )}

      {next === "client" && lead && (
        <button
          type="button"
          className="btn btn-gradient rel-next"
          disabled={busy}
          onClick={() => {
            if (confirm(`Criar o cliente "${lead.company || lead.name}" com os dados deste lead e marcar o lead como Fechado?`)) run(() => leadToClient(lead));
          }}
        >
          {busy ? "Salvando…" : "Virou cliente"}
        </button>
      )}
      {next === "page" && client && (
        <Link className="btn btn-gradient rel-next" to={`/landing-pages?${q({ novo: 1, cliente: client.id })}`}>
          Criar a page deste cliente
        </Link>
      )}
      {next === "sale" && (
        <Link className="btn btn-gradient rel-next" to={`/vendas?${saleQuery}`}>
          Registrar a venda
        </Link>
      )}
      {error && <p className="auth-error">{error}</p>}

      {kind !== "page" && openTasks.length > 0 && (
        <div className="rel-list">
          <h4>Tarefas abertas</h4>
          {openTasks.slice(0, 4).map((t) => (
            <Link key={t.id} to={`/tarefas?abrir=${t.id}`}>
              <b>{t.title}</b>
              <span>{taskWhen(t)}</span>
            </Link>
          ))}
          {openTasks.length > 4 && <Link to="/tarefas">Ver mais {openTasks.length - 4}</Link>}
        </div>
      )}
      {upcoming.length > 0 && (
        <div className="rel-list">
          <h4>Na agenda</h4>
          {upcoming.map((e) => (
            <Link key={e.id} to={`/agenda?abrir=${e.id}`}>
              <b>{e.title}</b>
              <span>
                {formatDate(e.date)}
                {e.startTime ? `, ${e.startTime}` : ""}
              </span>
            </Link>
          ))}
        </div>
      )}

      <div className="rel-add">
        <Link to={`/tarefas?${q({ novo: 1, ...attach })}`}>
          <Icon name="tarefas" size={17} /> Nova tarefa
        </Link>
        <Link to={`/agenda?${q({ novo: 1, ...attach, page: "" })}`}>
          <Icon name="agenda" size={17} /> Marcar na agenda
        </Link>
      </div>
    </section>
  );
}
