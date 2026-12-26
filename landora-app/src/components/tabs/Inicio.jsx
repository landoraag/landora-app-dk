import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useCollection } from "../../lib/useCollection";
import { useAuth } from "../../context/AuthContext";
import { addDays, formatBRL, formatDate, todayISO } from "../../lib/format";
import { cycleTotals, getCyclesRange } from "../../lib/finance";
import { goalProgress, kindOf, mainGoal } from "../../lib/goals";
import { isOverdue, sortTasks, taskWhen } from "../../lib/tasks";
import { useVoiceMembers } from "../../lib/useVoiceMembers";
import { C, RingGauge, StatCard } from "../charts/ChartKit";
import { TaskFormModal, TaskItem } from "../TaskParts";
import { useMobile } from "../../lib/useMobile";
import { MBar, MEmpty, MRow, MSearch, MSection, Waves } from "../Mobile";
import Avatar from "../Avatar";
import Icon from "../Icons";

const msOf = (m) => m.createdAt?.toMillis?.() ?? (m.createdAt?.seconds ? m.createdAt.seconds * 1000 : 0);

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Boa noite" : h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

// Cabeçalho de um cartão com link "ver tudo".
function CardHead({ icon, title, to, linkText = "ver tudo", count }) {
  return (
    <header className="home-card-head">
      <span className="home-card-icon">
        <Icon name={icon} size={17} />
      </span>
      <h3>{title}</h3>
      {count > 0 && <span className="home-count">{count}</span>}
      {to && (
        <Link to={to} className="home-more">
          {linkText} ›
        </Link>
      )}
    </header>
  );
}

// Busca geral: clientes, tarefas, leads e pages num lugar só.
const plain = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const onlyDigits = (v) => String(v || "").replace(/\D/g, "");
function searchAll(text, { clients, tasks, leads, pages }) {
  const q = plain(text.trim());
  const qd = onlyDigits(text);
  const hit = (fields, phone) => plain(fields.join(" ")).includes(q) || (qd.length >= 4 && onlyDigits(phone).includes(qd));
  return [
    ["Clientes", clients.filter((c) => hit([c.name, c.brandName, c.location], c.phone)).map((c) => ({ id: c.id, title: c.name, detail: c.brandName || c.location, to: `/clientes?abrir=${c.id}` }))],
    ["Leads", leads.filter((l) => hit([l.company, l.name, l.industry, l.address], l.phone)).map((l) => ({ id: l.id, title: l.company || l.name, detail: [l.industry, l.status].filter(Boolean).join(", "), to: `/leads?abrir=${l.id}` }))],
    ["Tarefas", tasks.filter((t) => hit([t.title, t.description, t.pageTitle])).map((t) => ({ id: t.id, title: t.title, detail: taskWhen(t), to: `/tarefas?abrir=${t.id}` }))],
    ["Pages", pages.filter((p) => hit([p.title, p.category, p.city])).map((p) => ({ id: p.id, title: p.title, detail: [p.category, p.city].filter(Boolean).join(", "), to: `/landing-pages?abrir=${p.id}` }))],
  ].filter(([, list]) => list.length);
}

// Um canal de voz com gente dentro (só aparece se tiver alguém).
function LiveCall({ c, onOpen }) {
  const members = useVoiceMembers(c.id);
  if (!members.length) return null;
  return (
    <button type="button" className="home-call" onClick={() => onOpen(c)}>
      <span className="home-call-dot" />
      <span className="home-call-name">🔊 {c.name}</span>
      <span className="home-call-avatars">
        {members.slice(0, 4).map((m) => (
          <Avatar key={m.id} src={m.photoURL} name={m.nickname} size={24} />
        ))}
      </span>
      <span className="home-call-n">{members.length}</span>
    </button>
  );
}

export default function Inicio() {
  const navigate = useNavigate();
  const { user, profile } = useAuth();

  const { data: entries } = useCollection("financeEntries", "date", "desc");
  const { data: subscriptions } = useCollection("subscriptions", "createdAt", "desc");
  const { data: settingsDocs } = useCollection("settings");
  const { data: tasks } = useCollection("tasks", "createdAt", "desc");
  const { data: leads } = useCollection("leads", "createdAt", "desc");
  const { data: sales } = useCollection("sales", "date", "desc");
  const { data: clients } = useCollection("clients", "createdAt", "desc");
  const { data: pages } = useCollection("landingPages", "createdAt", "desc");
  const { data: channels } = useCollection("channels", "createdAt", "asc");
  const { data: messages } = useCollection("chatMessages", "createdAt", "asc", 20);
  const { data: calls } = useCollection("calls", "createdAt", "asc");

  // Até onde eu já li em cada canal (o mesmo que o Chat usa).
  const [reads, setReads] = useState(null);
  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(
      doc(db, "chatReads", user.uid),
      (snap) => setReads(snap.exists() ? snap.data() : { __since: Date.now() }),
      () => setReads({ __since: Date.now() })
    );
  }, [user]);

  /* ----- financeiro do ciclo atual ----- */
  const resetDay = settingsDocs.find((s) => s.id === "finance")?.resetDay || 1;
  const cycle = useMemo(() => getCyclesRange(resetDay, 1)[0], [resetDay]);
  const fin = useMemo(() => cycleTotals(cycle, entries, subscriptions), [cycle, entries, subscriptions]);
  const spentPct = fin.entradasTotal > 0 ? (fin.saidas / fin.entradasTotal) * 100 : 0;

  /* ----- tarefas ----- */
  const today = todayISO();
  const urgentTasks = useMemo(
    () => sortTasks(tasks.filter((t) => t.status !== "done" && (isOverdue(t) || t.dueDate === today || t.priority === "urgente"))),
    [tasks, today]
  );
  const openTasks = tasks.filter((t) => t.status !== "done");
  const lateCount = tasks.filter(isOverdue).length;

  /* ----- vendas (últimos 30 dias) ----- */
  const since30 = addDays(today, -30);
  const sales30 = sales.filter((s) => s.date >= since30 && s.date <= today);
  // A assinatura entra quando chega a 1ª mensalidade (pode ser no mês seguinte ao da venda).
  const in30 = (d) => d >= since30 && d <= today;
  const sales30Total =
    sales30.reduce((s, v) => s + (v.implantationValue || 0), 0) +
    sales.filter((v) => in30(v.subscriptionStart || v.date)).reduce((s, v) => s + (v.subscriptionValue || 0), 0);
  const clientName = (id) => clients.find((c) => c.id === id)?.name || "—";
  const pageTitle = (id) => pages.find((p) => p.id === id)?.title || "—";

  /* ----- meta principal ----- */
  const { data: goals } = useCollection("goals", "createdAt", "asc");
  const { data: goalLogs } = useCollection("goalLogs", "createdAt", "asc");
  const { data: events } = useCollection("events", "date", "asc");
  const goal = useMemo(
    () => mainGoal(goals.map((g) => ({ goal: g, kind: kindOf(g.kind), p: goalProgress(g, { sales, leads, events, logs: goalLogs }, today) }))),
    [goals, goalLogs, sales, leads, events, today]
  );
  const goalName = goal && (goal.goal.title || goal.kind.label);
  const goalLeft = goal && (goal.p.done ? "Meta batida" : `Faltam ${goal.p.left}, ${goal.p.days === 1 ? "último dia" : `${goal.p.days} dias para acabar`}`);

  /* ----- leads da última semana ----- */
  const weekAgo = Date.now() - 7 * 86400000;
  const newLeads = leads.filter((l) => msOf(l) >= weekAgo).length;

  /* ----- chat: não lidas por canal ----- */
  const unread = useMemo(() => {
    if (!reads) return [];
    const by = {};
    for (const m of messages) {
      if (m.senderId === user.uid) continue;
      const seen = Math.max(reads[m.channelId] || 0, reads.__since || 0);
      if (msOf(m) <= seen) continue;
      const o = (by[m.channelId] ||= { count: 0, mention: false, last: m });
      o.count += 1;
      o.last = m;
      if (m.mentions?.includes(user.uid)) o.mention = true;
    }
    return channels.filter((c) => by[c.id]).map((c) => ({ channel: c, ...by[c.id] }));
  }, [messages, reads, channels, user.uid]);
  const unreadTotal = unread.reduce((s, u) => s + u.count, 0);

  const firstName = (profile?.nickname || "").split(" ")[0];
  const rawDate = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const dateLabel = rawDate.charAt(0).toUpperCase() + rawDate.slice(1); // "Domingo, 18 de outubro"

  const mobile = useMobile();
  const [q, setQ] = useState("");
  const [taskModal, setTaskModal] = useState(null);
  const results = useMemo(() => (q.trim().length > 1 ? searchAll(q, { clients, tasks, leads, pages }) : null), [q, clients, tasks, leads, pages]);

  if (mobile) {
    // Projetos: primeiro os que têm tarefa em aberto (a mais importante aparece no cartão).
    const projects = pages
      .filter((p) => p.active !== false)
      .map((p) => ({ p, next: sortTasks(openTasks.filter((t) => t.pageId === p.id))[0] }))
      .sort((a, b) => !!b.next - !!a.next)
      .slice(0, 8);
    const pending = urgentTasks.length;
    return (
      <div className="m-home">
        <header className="m-hero">
          <Waves />
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p>{pending === 0 ? "Tudo em dia por aqui." : pending === 1 ? "Falta 1 tarefa para hoje." : `Faltam ${pending} tarefas para hoje.`}</p>
        </header>
        <MSearch value={q} onChange={setQ} placeholder="Cliente, tarefa ou lead" />

        {results ? (
          <>
            {results.map(([title, list]) => (
              <MSection key={title} title={title}>
                {list.slice(0, 6).map((r) => (
                  <MRow key={r.id} title={r.title} detail={r.detail} onClick={() => navigate(r.to)} />
                ))}
              </MSection>
            ))}
            {results.length === 0 && <MEmpty>Nada encontrado com “{q.trim()}”.</MEmpty>}
          </>
        ) : (
          <>
            <div className="m-nums">
              <Link to="/financeiro">
                <b>{formatBRL(fin.saldo).replace(/,00$/, "")}</b>
                <span>Saldo do mês</span>
              </Link>
              <Link to="/vendas">
                <b>{sales30.length}</b>
                <span>{sales30.length === 1 ? "Venda" : "Vendas"} 30 dias</span>
              </Link>
              <Link to="/leads">
                <b>{newLeads}</b>
                <span>{newLeads === 1 ? "Lead novo" : "Leads novos"}</span>
              </Link>
            </div>
            {goal && (
              <Link className="m-goal-home" to="/metas">
                <div>
                  <span>{goalName}</span>
                  <b>
                    {goal.p.current} de {goal.p.target}
                  </b>
                </div>
                <MBar pct={goal.p.pct} />
                <small>{goalLeft}</small>
              </Link>
            )}

            {projects.length > 0 && (
              <MSection title="Projetos" right={<Link to="/landing-pages">Ver todos</Link>}>
                <div className="m-projects">
                  {projects.map(({ p, next }) => (
                    <Link key={p.id} to={`/landing-pages?abrir=${p.id}`}>
                      <b>{p.title}</b>
                      <span>{next ? next.title : "Nada pendente"}</span>
                      <i aria-hidden="true">
                        <Icon name="chevron" size={17} strokeWidth={2.4} />
                      </i>
                    </Link>
                  ))}
                </div>
              </MSection>
            )}

            <MSection title="Para hoje" right={<Link to="/agenda">Ver agenda</Link>}>
              <div className="m-tasks">
                {urgentTasks.slice(0, 6).map((t) => (
                  <TaskItem key={t.id} task={t} onOpen={setTaskModal} />
                ))}
              </div>
              {pending > 6 && (
                <Link className="m-more" to="/tarefas">
                  Ver mais {pending - 6}
                </Link>
              )}
              {pending === 0 && <MEmpty>Nada urgente, atrasado ou vencendo hoje.</MEmpty>}
            </MSection>

            <div className="m-live">
              {calls.map((c) => (
                <LiveCall key={c.id} c={c} onOpen={(call) => navigate(`/chat?v=${call.id}`)} />
              ))}
            </div>
            {unread.length > 0 && (
              <MSection title="Mensagens novas" right={<Link to="/chat">Abrir chat</Link>}>
                {unread.map((u) => (
                  <MRow
                    key={u.channel.id}
                    icon="hash"
                    title={u.channel.name}
                    detail={`${u.last.senderNickname}: ${u.last.text || (u.last.images?.length || u.last.imageUrl ? "imagem" : u.last.files?.length ? "arquivo" : u.last.audio ? "áudio" : "")}`}
                    onClick={() => navigate(`/chat?c=${u.channel.id}`)}
                    right={<span className="m-count">{u.count > 99 ? "99+" : u.count}</span>}
                  />
                ))}
              </MSection>
            )}
            {sales.length > 0 && (
              <MSection title="Últimas vendas" right={<Link to="/vendas">Ver todas</Link>}>
                {sales.slice(0, 3).map((s) => (
                  <MRow
                    key={s.id}
                    title={clientName(s.clientId)}
                    detail={`${pageTitle(s.landingPageId)}, ${formatDate(s.date)}`}
                    right={<b className="m-val">{formatBRL((s.implantationValue || 0) + (s.subscriptionValue || 0))}</b>}
                  />
                ))}
              </MSection>
            )}
          </>
        )}
        {taskModal && <TaskFormModal task={taskModal} pages={pages} onClose={() => setTaskModal(null)} />}
      </div>
    );
  }

  return (
    <div className="home">
      <header className="home-hero">
        <Waves />
        <div>
          <p className="home-date">{dateLabel}</p>
          <h2>
            {greeting()}
            {firstName ? `, ${firstName}` : ""}
          </h2>
          <p className="muted">
            {lateCount > 0
              ? `Você tem ${lateCount} ${lateCount === 1 ? "tarefa atrasada" : "tarefas atrasadas"}.`
              : unreadTotal > 0
                ? `${unreadTotal} ${unreadTotal === 1 ? "mensagem nova" : "mensagens novas"} no chat.`
                : "Tudo em dia por aqui."}
          </p>
        </div>
        <label className="home-search">
          <Icon name="search" size={20} strokeWidth={2} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cliente, tarefa, lead ou page" aria-label="Buscar cliente, tarefa, lead ou page" />
        </label>
      </header>

      {results && (
        <div className="home-results">
          {results.map(([title, list]) => (
            <section key={title} className="glass-card home-card">
              <header className="home-card-head">
                <h3>{title}</h3>
              </header>
              <div className="home-list">
                {list.slice(0, 6).map((r) => (
                  <button type="button" key={r.id} className="home-row home-row-btn" onClick={() => navigate(r.to)}>
                    <div className="home-row-main">
                      <b>{r.title}</b>
                      <span>{r.detail || "—"}</span>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {results.length === 0 && <p className="home-empty">Nada encontrado com “{q.trim()}”.</p>}
        </div>
      )}

      <div className="kpi-row">
        <StatCard
          label={`Saldo do ciclo ${cycle.label}`}
          value={formatBRL(fin.saldo)}
          tone={fin.saldo >= 0 ? "" : "negative"}
          sub={`Entrou ${formatBRL(fin.entradasTotal)}`}
        />
        <StatCard label="Vendas (30 dias)" value={formatBRL(sales30Total)} accent={C.b} tone="tone-b" sub={`${sales30.length} ${sales30.length === 1 ? "venda" : "vendas"}`} />
        <StatCard
          label="Tarefas abertas"
          value={String(openTasks.length)}
          accent={lateCount ? "#ef4444" : C.a}
          sub={lateCount ? `${lateCount} atrasada${lateCount > 1 ? "s" : ""}` : "nenhuma atrasada"}
        />
        <StatCard label="Leads novos (7 dias)" value={String(newLeads)} accent={C.brand} sub={`${leads.length} no total`} />
      </div>

      <div className="home-grid">
        <div className="home-col">
          <section className="glass-card home-card">
            <CardHead icon="tarefas" title="Para hoje" to="/tarefas" count={urgentTasks.length} />
            <div className="task-list compact">
              {urgentTasks.slice(0, 6).map((t) => (
                <TaskItem key={t.id} task={t} onOpen={() => navigate("/tarefas")} onGoPage={(id) => navigate("/landing-pages", { state: { openPageId: id } })} />
              ))}
              {urgentTasks.length === 0 && <p className="home-empty">Nada urgente, atrasado ou vencendo hoje. ✨</p>}
            </div>
          </section>

          <section className="glass-card home-card">
            <CardHead icon="vendas" title="Últimas vendas" to="/vendas" />
            <div className="home-list">
              {sales.slice(0, 5).map((s) => (
                <div key={s.id} className="home-row">
                  <div className="home-row-main">
                    <b>{clientName(s.clientId)}</b>
                    <span>
                      {pageTitle(s.landingPageId)} · {formatDate(s.date)}
                    </span>
                  </div>
                  <b className="home-money">{formatBRL((s.implantationValue || 0) + (s.subscriptionValue || 0))}</b>
                </div>
              ))}
              {sales.length === 0 && <p className="home-empty">Nenhuma venda registrada ainda.</p>}
            </div>
          </section>
        </div>

        <div className="home-col">
          <section className="glass-card home-card home-ring">
            <CardHead icon="financeiro" title="Ciclo atual" to="/financeiro" linkText="financeiro" />
            <RingGauge pct={spentPct} label={"da entrada\njá saiu"} size={170} />
            <p className="ring-note">
              {fin.entradasTotal > 0 ? `${formatBRL(fin.saidas)} de ${formatBRL(fin.entradasTotal)}` : "Sem entradas neste ciclo ainda."}
            </p>
          </section>

          {goal && (
            <section className="glass-card home-card">
              <CardHead icon="metas" title="Meta principal" to="/metas" linkText="ver metas" />
              <Link className="home-goal" to="/metas">
                <span className="muted">{goalName}</span>
                <div>
                  <b>{goal.p.current}</b> de {goal.p.target}
                </div>
                <div className="goal-bar" aria-hidden="true">
                  <i style={{ width: Math.min(100, goal.p.pct) + "%" }} />
                </div>
                <span className="muted">{goalLeft}</span>
              </Link>
            </section>
          )}

          <section className="glass-card home-card">
            <CardHead icon="chat" title="Chat" to="/chat" linkText="abrir" count={unreadTotal} />
            <div className="home-list">
              {calls.map((c) => (
                <LiveCall key={c.id} c={c} onOpen={(call) => navigate(`/chat?v=${call.id}`)} />
              ))}
              {unread.map((u) => (
                <button type="button" key={u.channel.id} className="home-row home-row-btn" onClick={() => navigate(`/chat?c=${u.channel.id}`)}>
                  <div className="home-row-main">
                    <b># {u.channel.name}</b>
                    <span>
                      {u.last.senderNickname}: {u.last.text || (u.last.images?.length || u.last.imageUrl ? "📷 Imagem" : u.last.files?.length ? "📎 Arquivo" : u.last.audio ? "🎤 Áudio" : "")}
                    </span>
                  </div>
                  <span className={"chat-unread" + (u.mention ? " mention" : "")}>
                    {u.mention ? "@" : ""}
                    {u.count > 99 ? "99+" : u.count}
                  </span>
                </button>
              ))}
              {unread.length === 0 && <p className="home-empty">Nenhuma mensagem nova.</p>}
            </div>
          </section>

          <section className="glass-card home-card">
            <CardHead icon="leads" title="Leads recentes" to="/leads" />
            <div className="home-list">
              {leads.slice(0, 4).map((l) => (
                <div key={l.id} className="home-row">
                  {l.logoUrl ? <img className="home-lead-logo" src={l.logoUrl} alt="" /> : <Avatar name={l.company || l.name} size={32} />}
                  <div className="home-row-main">
                    <b>{l.company || l.name}</b>
                    <span>{[l.industry, l.status].filter(Boolean).join(" · ") || "—"}</span>
                  </div>
                </div>
              ))}
              {leads.length === 0 && <p className="home-empty">Nenhum lead cadastrado ainda.</p>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
