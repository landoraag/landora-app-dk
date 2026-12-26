// Abas que juntam mais de uma tela: Agenda (calendário + tarefas), Leads (lista + site) e
// Dinheiro (vendas + financeiro + exportar). Cada tela continua com o endereço de sempre
// (/tarefas, /site, /financeiro…): links, avisos no celular e favoritos antigos seguem valendo.
import { createContext, useContext, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";

export const TABS = [
  { to: "/inicio", label: "Início", icon: "home" },
  {
    to: "/agenda",
    label: "Agenda",
    icon: "agenda",
    views: [
      { to: "/agenda", label: "Calendário" },
      { to: "/tarefas", label: "Lista de tarefas" },
    ],
  },
  { to: "/metas", label: "Metas", icon: "metas" },
  { to: "/conteudos", label: "Conteúdos", icon: "conteudos" },
  {
    to: "/leads",
    label: "Leads",
    icon: "leads",
    views: [
      { to: "/leads", label: "Meus leads" },
      { to: "/site", label: "Do site", badge: "site" },
    ],
  },
  { to: "/prospeccao", label: "Prospecção", icon: "radar" },
  { to: "/clientes", label: "Clientes", icon: "clientes" },
  { to: "/landing-pages", label: "Pages", icon: "pages" },
  {
    to: "/vendas",
    label: "Dinheiro",
    icon: "financeiro",
    views: [
      { to: "/vendas", label: "Vendas" },
      { to: "/financeiro", label: "Financeiro" },
    ],
    action: { to: "/relatorios", label: "Exportar", search: "relatórios excel pdf" },
  },
  { to: "/chat", label: "Chat", icon: "chat" },
];

const under = (path, to) => path === to || path.startsWith(to + "/");
export const inTab = (t, path) => [t, ...(t.views || []), ...(t.action ? [t.action] : [])].some((v) => under(path, v.to));
export const tabAt = (path) => TABS.find((t) => inTab(t, path));

const norm = (str) => str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Busca do menu: também acha as telas de dentro ("tarefas", "site", "financeiro", "relatórios").
export function searchTabs(text) {
  const q = norm(text.trim());
  if (!q) return TABS;
  return TABS.flatMap((t) => {
    if (norm(t.label).includes(q)) return [t];
    const inner = [...(t.views || []), ...(t.action ? [t.action] : [])].filter((v) => norm(`${v.label} ${v.search || ""}`).includes(q));
    return inner.map((v) => ({ ...t, to: v.to, label: v.label, views: null, action: null }));
  });
}

// Quantas conversas do site têm mensagem nova (só lê as que têm novidade).
export function useSiteNews(user) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!user) return undefined;
    return onSnapshot(
      query(collection(db, "site_threads"), where("novas", ">", 0), limit(20)),
      (snap) => setN(snap.docs.length),
      () => setN(0) // lista de acesso desligada: a tela "Do site" explica como ativar
    );
  }, [user]);
  return n;
}

export const SiteNews = createContext(0);

// Troca de tela dentro da aba. No celular fica embaixo do título; no computador, em cima da tela.
export function ViewSwitch() {
  const { pathname } = useLocation();
  const news = useContext(SiteNews);
  const tab = tabAt(pathname);
  if (!tab?.views) return null;
  const { action } = tab;
  return (
    <nav className="views" aria-label={`Telas de ${tab.label}`}>
      <div className="views-seg">
        {tab.views.map((v) => (
          <Link key={v.to} to={v.to} data-no-vt="" aria-current={under(pathname, v.to) ? "page" : undefined}>
            {v.label}
            {v.badge === "site" && news > 0 && (
              <span className="views-badge" aria-label={`${news} com mensagem nova`}>
                {news}
              </span>
            )}
          </Link>
        ))}
      </div>
      {action && (
        <Link className="views-action" to={action.to} data-no-vt="" aria-current={under(pathname, action.to) ? "page" : undefined}>
          {action.label}
        </Link>
      )}
    </nav>
  );
}
