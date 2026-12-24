import { useEffect, useMemo, useState } from "react";
import { useCollection } from "../../lib/useCollection";
import { nowLocalISO } from "../../lib/content";
import { PERIODS, WINDOW_LABEL, ageText, buildEntries, fmt, inPeriod, pairs, pct, ranking, scheduled, totals } from "../../lib/insights";
import "../../insights.css";

const NET = { instagram: "Instagram", tiktok: "TikTok" };
const dayText = (ms) => (ms ? new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "America/Sao_Paulo" }).replace(".", "") : "");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function Cover({ src }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return src && !bad ? <img className="in-cover" src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <span className="in-cover" />;
}
const Net = ({ n }) => <span className={"in-net " + n}>{NET[n]}</span>;

function Card({ label, value, note, rows }) {
  return (
    <div className="in-card">
      <span className="in-label">{label}</span>
      <b className="in-value">{value}</b>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {note && <small>{note}</small>}
    </div>
  );
}

function Side({ entry, v, other, fair }) {
  const ROWS = [
    ["views", "Visualizações"],
    ["engagement", "Engajamento"],
    ["likes", "Curtidas"],
    ["comments", "Comentários"],
    ["shares", "Compart."],
  ];
  return (
    <div className="in-side">
      <div className="in-side-head">
        <Net n={entry.network} />
        {entry.url && <a href={entry.url} target="_blank" rel="noreferrer">Ver post</a>}
      </div>
      {v ? (
        <dl>
          {ROWS.map(([k, label]) => {
            const win = fair && v[k] !== null && other?.[k] !== null && other && v[k] > other[k];
            return (
              <div key={k} className={win ? "win" : ""}>
                <dt>{label}</dt>
                <dd>{fmt(v[k])}{win && <span className="in-sr"> (maior)</span>}</dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="in-wait">Publicado em {dayText(entry.at)}. Aguardando dados.</p>
      )}
      {v && !fair && <small>{ageText(entry)}</small>}
    </div>
  );
}

export default function Insights() {
  const { data: posts, loading } = useCollection("contentPosts");
  const { data: igDocs, loading: l2 } = useCollection("ig_metricas");
  const { data: tkDocs, loading: l3 } = useCollection("tk_metricas");
  const [period, setPeriod] = useState("30");
  const [order, setOrder] = useState("views");
  const [all, setAll] = useState(false);

  const entries = useMemo(() => buildEntries(posts, igDocs, tkDocs), [posts, igDocs, tkDocs]);
  const shown = useMemo(() => inPeriod(entries, PERIODS.find((p) => p.key === period).days, Date.now()), [entries, period]);
  const t = totals(shown);
  const next = scheduled(posts, nowLocalISO());
  const top = ranking(shown, order);
  const max = top[0]?.values[order] || 0;
  const both = pairs(shown);
  const waiting = t.all.count - t.all.measured;

  if (loading || l2 || l3) return <div className="tab-loading"><div className="spinner" /></div>;
  return (
    <div className="in-page">
      <header className="in-head">
        <h2>Visão geral</h2>
        <div className="in-seg" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p.key} type="button" aria-pressed={period === p.key} className={period === p.key ? "on" : ""} onClick={() => setPeriod(p.key)}>{p.label}</button>
          ))}
        </div>
      </header>

      <div className="in-cards">
        <Card label="Visualizações" value={fmt(t.all.views)} rows={[["Instagram", fmt(t.instagram.views)], ["TikTok", fmt(t.tiktok.views)]]} />
        <Card label="Engajamento" value={fmt(t.all.engagement)} rows={[["Instagram", fmt(t.instagram.engagement)], ["TikTok", fmt(t.tiktok.engagement)]]} note={t.all.rate !== null ? `${pct(t.all.rate)} das visualizações` : ""} />
        <Card label="Publicados" value={t.all.count} rows={[["Instagram", t.instagram.count], ["TikTok", t.tiktok.count]]} note={waiting ? `${waiting} aguardando dados` : ""} />
        <Card label="Agendados" value={next.total} rows={[["Instagram", next.instagram], ["TikTok", next.tiktok]]} note={next.pending ? `${plural(next.pending, "espera", "esperam")} aprovação` : ""} />
      </div>
      <p className="in-note">O período vale para a data de publicação. Agendados mostra tudo o que ainda vai sair. Engajamento soma curtidas, comentários e compartilhamentos.</p>

      <section>
        <div className="in-section-head">
          <h3>Melhores vídeos</h3>
          <div className="in-seg small" role="group" aria-label="Ordenar por">
            {[["views", "Visualizações"], ["engagement", "Engajamento"]].map(([k, l]) => (
              <button key={k} type="button" aria-pressed={order === k} className={order === k ? "on" : ""} onClick={() => setOrder(k)}>{l}</button>
            ))}
          </div>
        </div>
        {!top.length && <p className="in-empty">Nenhum vídeo com métricas neste período. Os primeiros números chegam cerca de um dia depois de cada post.</p>}
        <ol className="in-rank">
          {(all ? top : top.slice(0, 5)).map((e, i) => (
            <li key={e.id}>
              <span className="in-pos">{i + 1}</span>
              <Cover src={e.cover} />
              <div className="in-rank-main">
                <b>{e.title}</b>
                <span className="in-meta"><Net n={e.network} /> {dayText(e.at)} · {ageText(e)}</span>
                <i className="in-bar"><i style={{ width: max ? `${Math.max(1, (e.values[order] / max) * 100)}%` : 0 }} /></i>
              </div>
              <div className="in-rank-end">
                <b>{fmt(e.values[order])}</b>
                {e.url && <a href={e.url} target="_blank" rel="noreferrer" aria-label={`Ver no ${NET[e.network]}: ${e.title}`}>Ver post</a>}
              </div>
            </li>
          ))}
        </ol>
        {top.length > 5 && <button type="button" className="in-more" onClick={() => setAll((v) => !v)}>{all ? "Mostrar menos" : `Mostrar todos (${top.length})`}</button>}
      </section>

      <section>
        <div className="in-section-head"><h3>Instagram x TikTok</h3></div>
        {!both.length && <p className="in-empty">Nenhum vídeo saiu nas duas redes neste período.</p>}
        <div className="in-pairs">
          {both.map((p) => (
            <article key={p.postId} className="in-pair">
              <div className="in-pair-head">
                <Cover src={p.cover} />
                <div>
                  <b>{p.title}</b>
                  <small>{p.window ? `Mesma idade nas duas: ${WINDOW_LABEL[p.window]}` : p.ig && p.tk ? "Idades diferentes, ainda não dá para dizer qual foi melhor" : "Falta dado de uma das redes"}</small>
                </div>
              </div>
              <div className="in-sides">
                <Side entry={p.instagram} v={p.ig} other={p.tk} fair={!!p.window} />
                <Side entry={p.tiktok} v={p.tk} other={p.ig} fair={!!p.window} />
              </div>
            </article>
          ))}
        </div>
      </section>
      <p className="in-note">Instagram: números com 1, 7 e 30 dias de publicado. TikTok: atualizado uma vez por dia pelo Buffer, durante 30 dias.</p>
    </div>
  );
}
