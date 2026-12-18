import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { collection, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../lib/firebase";
import { useAuth } from "../context/AuthContext";
import Icon from "./Icons";

// Sino dos alertas de publicação do Instagram (coleção alertas_publicacao).
// Quem grava os alertas é o publicador (conta de serviço). Aqui só se lê e se marca como lido.
// Documento: { tipo: "sucesso" | "erro" | "aviso", mensagem, criadoEm, lido, postId?, postTitulo? }

const LIMIT = 20;
const TIPOS = {
  sucesso: { label: "Publicado", icon: "check" },
  erro: { label: "Erro", icon: "close" },
  aviso: { label: "Aviso", icon: "bell" },
};

// Uma única escuta para todos os sinos da tela (menu lateral e barra do celular).
const store = { data: [], loaded: false, subs: new Set(), unsub: null, timer: null };

function useAlerts() {
  const [state, setState] = useState(() => ({ data: store.data, loaded: store.loaded }));
  useEffect(() => {
    const sync = () => setState({ data: store.data, loaded: store.loaded });
    store.subs.add(sync);
    clearTimeout(store.timer);
    if (!store.unsub) {
      const q = query(collection(db, "alertas_publicacao"), orderBy("criadoEm", "desc"), limit(LIMIT));
      store.unsub = onSnapshot(
        q,
        (snap) => {
          store.data = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          store.loaded = true;
          store.subs.forEach((f) => f());
        },
        (err) => {
          console.error("Erro lendo alertas_publicacao:", err);
          store.loaded = true;
          store.unsub = null;
          store.subs.forEach((f) => f());
        }
      );
    }
    sync();
    return () => {
      store.subs.delete(sync);
      if (!store.subs.size) {
        store.timer = setTimeout(() => {
          if (store.subs.size) return;
          store.unsub?.();
          store.unsub = null;
        }, 5000);
      }
    };
  }, []);
  return state;
}

function when(ts) {
  const d = ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null;
  if (!d) return "";
  const diff = (Date.now() - d.getTime()) / 60000;
  if (diff < 1) return "agora";
  if (diff < 60) return `há ${Math.floor(diff)} min`;
  if (diff < 60 * 24) return `há ${Math.floor(diff / 60)} h`;
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function PublishAlerts({ variant = "side" }) {
  const { user, profile } = useAuth();
  const { data, loaded } = useAlerts();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [busy, setBusy] = useState(false);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  const unread = data.filter((a) => a.lido !== true);
  const who = profile?.nickname || user?.email || "";

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
    }
    setOpen((v) => !v);
  }

  async function markRead(a) {
    try {
      await updateDoc(doc(db, "alertas_publicacao", a.id), { lido: true, lidoEm: serverTimestamp(), lidoPor: who });
    } catch (e) {
      console.error(e);
    }
  }

  async function markAll() {
    if (!unread.length) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      unread.forEach((a) => batch.update(doc(db, "alertas_publicacao", a.id), { lido: true, lidoEm: serverTimestamp(), lidoPor: who }));
      await batch.commit();
    } catch (e) {
      console.error(e);
    }
    setBusy(false);
  }

  // Painel: no computador abre ao lado do menu; no celular, logo abaixo da barra do topo.
  const style =
    pos && variant === "side"
      ? { left: Math.min(pos.right + 10, window.innerWidth - 370), bottom: Math.max(12, window.innerHeight - pos.bottom) }
      : pos
        ? { top: pos.bottom + 8, right: 10 }
        : undefined;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={"alerts-bell " + variant + (unread.length ? " has-unread" : "") + (open ? " open" : "")}
        onClick={toggle}
        aria-label={unread.length ? `Alertas de publicação: ${unread.length} não lidos` : "Alertas de publicação"}
        aria-expanded={open}
        title="Alertas de publicação"
      >
        <Icon name="bell" size={variant === "side" ? 18 : 21} />
        {unread.length > 0 && <span className="alerts-count">{unread.length > 9 ? "9+" : unread.length}</span>}
      </button>
      {open &&
        createPortal(
          <div ref={panelRef} className={"alerts-panel " + variant} style={style} role="dialog" aria-label="Alertas de publicação">
            <div className="alerts-head">
              <b>Alertas de publicação</b>
              <button type="button" className="alerts-all" onClick={markAll} disabled={!unread.length || busy}>
                Marcar todos como lidos
              </button>
            </div>
            <div className="alerts-list">
              {!loaded && (
                <div className="alerts-empty">
                  <span className="ig-mini-spin" />
                </div>
              )}
              {loaded && data.length === 0 && (
                <div className="alerts-empty">
                  <Icon name="bell" size={26} />
                  <p>Nenhum alerta ainda.</p>
                  <span className="muted">Quando um post for publicado ou der erro, aparece aqui.</span>
                </div>
              )}
              {data.map((a) => {
                const t = TIPOS[a.tipo] || TIPOS.aviso;
                const tipo = TIPOS[a.tipo] ? a.tipo : "aviso";
                return (
                  <div key={a.id} className={"alerts-item " + tipo + (a.lido === true ? " read" : "")}>
                    <span className="alerts-ic">
                      <Icon name={t.icon} size={14} />
                    </span>
                    <div className="alerts-txt">
                      <p>
                        {a.postTitulo && <b>{a.postTitulo}: </b>}
                        {a.mensagem || t.label}
                      </p>
                      <span className="muted">
                        {t.label} · {when(a.criadoEm)}
                      </span>
                    </div>
                    {a.lido !== true && (
                      <button type="button" className="alerts-read" onClick={() => markRead(a)} title="Marcar como lido" aria-label="Marcar como lido">
                        <Icon name="check" size={15} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
