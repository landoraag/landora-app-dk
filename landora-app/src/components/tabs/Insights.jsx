import { useEffect, useMemo, useRef, useState } from "react";
import { useCollection } from "../../lib/useCollection";
import { nowLocalISO } from "../../lib/content";
import { BLOCKS, DAYS, DAY_NAMES, FEW_POSTS, PERIODS, WINDOW_LABEL, adCandidates, ageText, blockText, buildEntries, fmt, heatmap, inPeriod, pairs, pct, ranking, scheduled, summaryText, totals } from "../../lib/insights";
import "../../insights.css";

const NET = { instagram: "Instagram", tiktok: "TikTok" };
const dayText = (ms) => (ms ? new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", timeZone: "America/Sao_Paulo" }).replace(".", "") : "");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

function Cover({ src }) {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [src]);
  return src && !bad ? <img className="in-cover" src={src} alt="" loading="lazy" onError={() => setBad(true)} /> : <span className="in-cover" />;
}
// Alcance e salvamentos só existem no Instagram (e, às vezes, alcance no TikTok).
const extraText = (v) => [v.reach !== null && `Alcance ${fmt(v.reach)}`, v.saved !== null && plural(v.saved, "salvo", "salvos")].filter(Boolean).join(" · ");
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
    ["rate", "Taxa"],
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
                <dd>{k === "rate" ? pct(v[k]) : fmt(v[k])}{win && <span className="in-sr"> (maior)</span>}</dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="in-wait">Publicado em {dayText(entry.at)}. Aguardando dados.</p>
      )}
      {v && extraText(v) && <small>{extraText(v)}</small>}
      {v && !fair && <small>{ageText(entry)}</small>}
    </div>
  );
}

function Seg({ label, options, value, onChange, small = true }) {
  return (
    <div className={"in-seg" + (small ? " small" : "")} role="group" aria-label={label}>
      {options.map(([k, l]) => (
        <button key={k} type="button" aria-pressed={value === k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>{l}</button>
      ))}
    </div>
  );
}

function Heat({ entries }) {
  const [network, setNetwork] = useState("todas");
  const [key, setKey] = useState("views");
  const [at, setAt] = useState(null); // [bloco, dia]
  const h = useMemo(() => heatmap(entries, network, key), [entries, network, key]);
  const name = key === "views" ? "visualizações" : "engajamento";
  const describe = (b, d) => {
    const c = h.cells[b][d];
    const slot = `${DAY_NAMES[d]}, ${blockText(BLOCKS[b])}`;
    return c.count ? `${slot}: ${plural(c.count, "post", "posts")}, média de ${fmt(c.mean)} ${key === "views" ? name : "de " + name}` : `${slot}: nenhum post com dados`;
  };
  return (
    <section>
      <div className="in-section-head">
        <h3>Melhor dia e horário</h3>
        <div className="in-filters">
          <Seg label="Rede" value={network} onChange={setNetwork} options={[["todas", "Todas"], ["instagram", "Instagram"], ["tiktok", "TikTok"]]} />
          <Seg label="Medida" value={key} onChange={setKey} options={[["views", "Visualizações"], ["engagement", "Engajamento"]]} />
        </div>
      </div>
      <div className="in-heat">
        <div className="in-heat-grid" onMouseLeave={() => setAt(null)}>
          <span />
          {DAYS.map((d) => <span key={d} className="in-heat-day">{d}</span>)}
          {BLOCKS.map((start, b) => [
            <span key={"h" + b} className="in-heat-hour">{start}h</span>,
            ...DAYS.map((_, d) => {
              const c = h.cells[b][d];
              const on = at && at[0] === b && at[1] === d;
              const show = () => setAt([b, d]);
              return (
                <button
                  key={b + "-" + d}
                  type="button"
                  tabIndex={c.count ? 0 : -1}
                  className={"in-cell" + (c.count ? " has" : "") + (on ? " on" : "")}
                  style={c.count ? { background: `rgba(0, 87, 255, ${(0.25 + 0.75 * (h.max ? c.mean / h.max : 0)).toFixed(3)})` } : undefined}
                  aria-label={describe(b, d)}
                  onMouseEnter={show}
                  onFocus={show}
                  onClick={show}
                />
              );
            }),
          ])}
        </div>
        <p className="in-heat-read" aria-live="polite">{at ? describe(at[0], at[1]) : "Passe o mouse ou toque em um quadro para ver os números."}</p>
        <div className="in-heat-foot">
          <span>{h.posts < FEW_POSTS ? "Poucos dados ainda para indicar padrão." : `${h.posts} posts com dados. Horário de Brasília.`}</span>
          <span className="in-scale">Menor média <i /> Maior média</span>
        </div>
      </div>
    </section>
  );
}

export default function Insights() {
  const { data: posts, loading } = useCollection("contentPosts");
  const { data: igDocs, loading: l2 } = useCollection("ig_metricas");
  const { data: tkDocs, loading: l3 } = useCollection("tk_metricas");
  const [period, setPeriod] = useState("30");
  const [order, setOrder] = useState("views");
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(""); // "" | ok | erro
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const entries = useMemo(() => buildEntries(posts, igDocs, tkDocs), [posts, igDocs, tkDocs]);
  const shown = useMemo(() => inPeriod(entries, PERIODS.find((p) => p.key === period).days, Date.now()), [entries, period]);
  const t = totals(shown);
  const next = scheduled(posts, nowLocalISO());
  const top = ranking(shown, order);
  const max = top[0]?.values[order] || 0;
  const both = pairs(shown);
  const badges = useMemo(() => adCandidates(shown), [shown]);
  const text = () => summaryText(shown, PERIODS.find((p) => p.key === period).label, order, badges);
  async function copy() {
    let ok = true;
    try {
      await navigator.clipboard.writeText(text());
    } catch {
      ok = false;
    }
    setCopied(ok ? "ok" : "erro");
    clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(""), 2500);
  }
  const waiting = t.all.count - t.all.measured;

  if (loading || l2 || l3) return <div className="tab-loading"><div className="spinner" /></div>;
  return (
    <div className="in-page">
      <header className="in-head">
        <h2>Visão geral</h2>
        <div className="in-filters">
          <button type="button" className="in-copy" onClick={copy} disabled={!t.all.count}>{copied === "ok" ? "Copiado" : "Copiar resumo para o Claude"}</button>
          <Seg label="Período" small={false} value={period} onChange={setPeriod} options={PERIODS.map((p) => [p.key, p.label])} />
        </div>
      </header>
      {copied === "erro" && (
        <div className="in-manual">
          <p>O navegador não deixou copiar. Selecione o texto e copie à mão.</p>
          <textarea readOnly rows={8} value={text()} onFocus={(e) => e.target.select()} aria-label="Resumo para copiar" />
        </div>
      )}
      <span className="in-sr" role="status">{copied === "ok" ? "Resumo copiado" : ""}</span>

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
          <Seg label="Ordenar por" value={order} onChange={setOrder} options={[["views", "Visualizações"], ["engagement", "Engajamento"]]} />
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
                {(e.values.rate !== null || extraText(e.values)) && (
                  <span className="in-meta">
                    {e.values.rate !== null && <strong>{pct(e.values.rate)} de engajamento</strong>}
                    {e.values.rate !== null && extraText(e.values) && " · "}
                    {extraText(e.values)}
                  </span>
                )}
                {badges.has(e.id) && (
                  <span className="in-ad"><em>Candidato a anúncio</em> Acima da média do {NET[e.network]} em {badges.get(e.id).join(" e ")}</span>
                )}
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

      <Heat entries={shown} />
      <p className="in-note">Candidato a anúncio aparece com 3 ou mais vídeos com dados na mesma rede. É um sinal para olhar de perto, não uma ordem para gastar.</p>
      <p className="in-note">Instagram: números com 1, 7 e 30 dias de publicado. TikTok: atualizado uma vez por dia pelo Buffer, durante 30 dias.</p>
    </div>
  );
}
