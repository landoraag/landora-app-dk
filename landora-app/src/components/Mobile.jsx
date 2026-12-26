// Peças do visual do celular (usadas pelas abas quando useMobile() é true; estilos em mobile.css).
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useSearchParams } from "react-router-dom";
import Avatar from "./Avatar";
import Icon from "./Icons";
import { ViewSwitch, tabAt } from "./Views";

// Coloca algo no lado direito da barra do topo (ex.: "Nova meta").
export function TopAction({ children }) {
  const [slot, setSlot] = useState(null);
  useLayoutEffect(() => setSlot(document.getElementById("m-top-slot")), []);
  return slot ? createPortal(children, slot) : null;
}

// Nas abas com mais de uma tela, o título é o da aba e a troca de tela fica logo abaixo.
export function MHead({ title, sub, late, action }) {
  const tab = tabAt(useLocation().pathname);
  const views = !!tab?.views;
  return (
    <>
      {action && <TopAction>{action}</TopAction>}
      <header className="m-head">
        <h1>{views ? tab.label : title}</h1>
        {sub && <p className={late ? "late" : ""}>{sub}</p>}
      </header>
      {views && <ViewSwitch />}
    </>
  );
}

export function MSection({ title, children, right }) {
  return (
    <section className="m-section">
      <div className="m-section-head">
        <h2>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

// Opções que rolam de lado: [{ key, label, n }]
export function MChips({ items, value, onChange, label }) {
  return (
    <div className="m-chips" role="group" aria-label={label}>
      {items.map((i) => (
        <button key={i.key} type="button" aria-pressed={value === i.key} onClick={() => onChange(i.key)}>
          {i.label}
          {i.n > 0 && <span>{i.n}</span>}
        </button>
      ))}
    </div>
  );
}

export function MSeg({ items, value, onChange, label }) {
  return (
    <div className="m-seg" role="group" aria-label={label} style={{ "--n": items.length }}>
      {items.map((i) => (
        <button key={i.key} type="button" aria-pressed={value === i.key} onClick={() => onChange(i.key)}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function MSearch({ value, onChange, placeholder }) {
  return (
    <label className="m-search">
      <Icon name="search" size={20} strokeWidth={2} />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} enterKeyHint="search" />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Limpar busca">
          <Icon name="close" size={17} strokeWidth={2} />
        </button>
      )}
    </label>
  );
}

const WAVES = [0, 1, 2, 3, 4, 5].map(
  (k) => `M-10 ${158 - 8 * k}C80 ${162 - 6 * k} ${130 + 4 * k} ${74 - 8 * k} ${210 + 4 * k} ${80 - 8 * k}S${290 + 2 * k} ${146 - 8 * k} 360 ${84 - 10 * k}`
);
export function Waves() {
  return (
    <svg className="m-waves" viewBox="0 0 350 170" preserveAspectRatio="none" aria-hidden="true">
      {WAVES.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

// Cartão azul: só um por tela, no que mais importa.
export function MBlue({ children, className = "" }) {
  return (
    <section className={"m-blue " + className}>
      <Waves />
      <div className="m-blue-in">{children}</div>
    </section>
  );
}

export function MBar({ pct, tone = "" }) {
  return (
    <div className={"m-bar " + tone} aria-hidden="true">
      <i style={{ width: Math.min(100, Math.max(0, pct || 0)) + "%" }} />
    </div>
  );
}

// Linha de lista: foto/inicial (opcional) · título e detalhe · algo à direita (valor ou botão).
export function MRow({ title, detail, src, avatar, icon, onClick, right, done, tone }) {
  const body = (
    <>
      {avatar && <Avatar src={src} name={avatar} size={44} />}
      {icon && (
        <span className="m-row-icon">
          <Icon name={icon} size={20} />
        </span>
      )}
      <span className="m-row-txt">
        <b>{title}</b>
        {detail && <span className={tone || ""}>{detail}</span>}
      </span>
    </>
  );
  return (
    <div className={"m-row" + (done ? " done" : "")}>
      {onClick ? (
        <button type="button" className="m-row-main" onClick={onClick}>
          {body}
        </button>
      ) : (
        <div className="m-row-main">{body}</div>
      )}
      {right}
    </div>
  );
}

export function MIconLink({ icon, href, label, external }) {
  return (
    <a className="m-icon-btn" href={href} aria-label={label} title={label} data-no-vt="" {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
      <Icon name={icon} size={20} />
    </a>
  );
}

export const MEmpty = ({ children }) => <p className="m-empty">{children}</p>;

// Telefone para o discador: aceita com ou sem 55 na frente. null se o número estiver incompleto.
export function telLink(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return `tel:+${d.length > 11 && d.startsWith("55") ? d : "55" + d}`;
}

// Barras simples (sem biblioteca). Tocar numa barra mostra o valor dela.
export function MBars({ data, format, label }) {
  const [sel, setSel] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const few = data.length <= 7;
  const last = data.length - 1;
  const best = data.reduce((m, d, i) => (d.value > (data[m]?.value || 0) ? i : m), -1);
  const active = sel !== null && data[sel] ? sel : best >= 0 ? best : last;
  const step = Math.ceil(data.length / 6);
  return (
    <div className={"m-bars" + (few ? " few" : "")} role="group" aria-label={label}>
      <div className="m-bars-cap">
        {data[active] && (
          <>
            {data[active].name}: <b>{format(data[active].value)}</b>
          </>
        )}
      </div>
      <div className="m-bars-plot" style={{ "--n": data.length }}>
        {data.map((d, i) => (
          <button key={d.key} type="button" className={i === active ? "on" : ""} onClick={() => setSel(i)} aria-label={`${d.name}: ${format(d.value)}`}>
            <i style={{ height: Math.max(d.value ? 4 : 2, (d.value / max) * 100) + "%" }} />
          </button>
        ))}
      </div>
      <div className="m-bars-axis" style={{ "--n": data.length }} aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.key}>{few || i === last || (i % step === 0 && last - i >= step / 2) ? d.label : ""}</span>
        ))}
      </div>
    </div>
  );
}

// Ação vinda pelo endereço (ex.: /tarefas?novo=1 abre o formulário; /leads?abrir=ID abre a ficha).
// "novo" pode trazer de quem é (?novo=1&cliente=ID&lead=ID&page=ID): vem no 2º parâmetro.
// Roda uma vez, quando "ready", e limpa o endereço.
const URL_EXTRAS = ["cliente", "lead", "page"];
export function useUrlAction(name, run, ready = true) {
  const [params, setParams] = useSearchParams();
  const value = params.get(name);
  useEffect(() => {
    if (!value || !ready) return;
    run(value, Object.fromEntries(URL_EXTRAS.map((k) => [k, params.get(k) || ""])));
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete(name);
        URL_EXTRAS.forEach((k) => n.delete(k));
        return n;
      },
      { replace: true }
    );
  }, [value, ready]); // eslint-disable-line react-hooks/exhaustive-deps
}
