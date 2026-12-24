// Contas da aba Insights. Só leitura: junta contentPosts com as métricas dos coletores.
//   ig_metricas/{igMediaId}_{d1|d7|d30} → retratos do Instagram com 1, 7 e 30 dias
//   tk_metricas/{id do post}            → TikTok pelo Buffer: último número + retratos nas mesmas idades
// Engajamento = curtidas + comentários + compartilhamentos, nas duas redes, para a conta ser a mesma.
// Dado ausente é null, nunca zero.
import { frameUrl, onInstagram, onTikTok, safeLink, tkCover, tkStatus, videoOf } from "./tiktok";

export const WINDOWS = ["d1", "d7", "d30"];
export const PERIODS = [
  { key: "7", label: "7 dias", days: 7 },
  { key: "30", label: "30 dias", days: 30 },
  { key: "tudo", label: "Tudo", days: null },
];
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const toMs = (v) => v?.toMillis?.() ?? (v?.toDate ? v.toDate().getTime() : null);
const fromLocal = (s) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s || "") ? Date.parse(s.slice(0, 16) + ":00-03:00") : null);

export function sum(list) {
  const ok = list.filter((v) => v !== null && v !== undefined);
  return ok.length ? ok.reduce((a, b) => a + b, 0) : null;
}
function values(m) {
  if (!m) return null;
  const v = { views: num(m.views), likes: num(m.likes), comments: num(m.comments), shares: num(m.shares) };
  v.engagement = sum([v.likes, v.comments, v.shares]);
  return v.views === null && v.engagement === null ? null : v;
}
// Os vídeos costumam começar em preto: sem capa escolhida, usa o quadro dos 2 segundos.
const coverOf = (p) => (videoOf(p) ? frameUrl(videoOf(p), p.tiktok?.capaMs ?? 2000, 160) : p.coverUrl || "");
const titleOf = (p, legenda) => p.title || String(legenda || "").split("\n")[0].slice(0, 70) || "Sem título";

// Uma linha por publicação em cada rede.
export function buildEntries(posts, igDocs, tkDocs) {
  const ig = new Map();
  for (const d of igDocs) {
    if (!WINDOWS.includes(d.janela)) continue;
    const k = String(d.igMediaId);
    if (!ig.has(k)) ig.set(k, { any: d, windows: {} });
    ig.get(k).windows[d.janela] = values(d.metricas);
  }
  const tk = new Map(tkDocs.map((d) => [d.postId || d.id, d]));
  const out = [];
  const seen = new Set();
  for (const p of posts) {
    if ((p.status === "postado" || p.posted) && (onInstagram(p) || p.igMediaId)) {
      const k = String(p.igMediaId || "");
      const m = ig.get(k);
      if (m) seen.add(k);
      const windows = m?.windows || {};
      const w = [...WINDOWS].reverse().find((x) => windows[x]) || null;
      out.push({ id: "ig-" + p.id, postId: p.id, network: "instagram", title: titleOf(p, p.caption), video: !!videoOf(p), cover: coverOf(p), url: safeLink(p.igPermalink) || "", at: toMs(p.publicadoEm) ?? toMs(m?.any.publicadoEm) ?? fromLocal(p.scheduledAt), windows, window: w, values: w ? windows[w] : null, ageHours: null });
    }
    if (onTikTok(p) && tkStatus(p) === "publicado") {
      const t = p.tiktok;
      const m = tk.get(p.id);
      const windows = Object.fromEntries(WINDOWS.filter((x) => m?.janelas?.[x]).map((x) => [x, values(m.janelas[x])]));
      const latest = values(m?.metricas);
      const manual = latest ? null : values({ views: num(t.visualizacoes) });
      out.push({ id: "tk-" + p.id, postId: p.id, network: "tiktok", title: titleOf(p, t.legenda), video: true, cover: tkCover(p, 160) || "", url: safeLink(t.url || m?.url) || "", at: toMs(t.publicadoEm) ?? toMs(m?.publicadoEm) ?? fromLocal(t.agendadoPara), windows, window: null, values: latest || manual, manual: !!manual, ageHours: latest ? num(m.idadeHoras) : null });
    }
  }
  // Posts feitos à mão no Instagram também têm métricas, mas não têm link no app.
  for (const [k, m] of ig) {
    if (seen.has(k)) continue;
    const w = [...WINDOWS].reverse().find((x) => m.windows[x]) || null;
    out.push({ id: "ig-" + k, postId: null, network: "instagram", title: m.any.titulo || "Post feito fora do app", video: m.any.formato === "reels", cover: "", url: "", at: toMs(m.any.publicadoEm), windows: m.windows, window: w, values: w ? m.windows[w] : null, ageHours: null });
  }
  return out;
}

export const inPeriod = (entries, days, now) => (days ? entries.filter((e) => e.at && now - e.at <= days * 864e5) : entries);

export function totals(entries) {
  const of = (n) => {
    const l = entries.filter((e) => !n || e.network === n);
    const m = l.filter((e) => e.values);
    const both = m.filter((e) => e.values.views > 0 && e.values.engagement !== null);
    const views = sum(both.map((e) => e.values.views));
    return { count: l.length, measured: m.length, views: sum(m.map((e) => e.values.views)), engagement: sum(m.map((e) => e.values.engagement)), rate: views ? sum(both.map((e) => e.values.engagement)) / views : null };
  };
  return { all: of(), instagram: of("instagram"), tiktok: of("tiktok") };
}

// O que ainda vai sair. Não depende do período, que olha para trás.
export function scheduled(posts, nowLocal) {
  const instagram = posts.filter((p) => p.scheduledAt && !p.posted && ["aprovado", "publicando"].includes(p.status) && p.scheduledAt >= nowLocal).length;
  const tiktok = posts.filter((p) => onTikTok(p) && ["agendado", "enviando", "enviado_buffer"].includes(tkStatus(p)) && p.tiktok.agendadoPara >= nowLocal).length;
  const pending = posts.filter((p) => p.scheduledAt && !p.posted && (p.status || "pendente") === "pendente" && p.scheduledAt >= nowLocal).length + posts.filter((p) => onTikTok(p) && tkStatus(p) === "pendente").length;
  return { instagram, tiktok, total: instagram + tiktok, pending };
}

export const ranking = (entries, key) => entries.filter((e) => e.video && e.values && e.values[key] !== null).sort((a, b) => b.values[key] - a.values[key] || b.at - a.at);

// Mesmo post nas duas redes. Só aponta vencedor quando os dois números têm a mesma idade.
export function pairs(entries) {
  const byPost = new Map();
  for (const e of entries) if (e.postId) byPost.set(e.postId, { ...byPost.get(e.postId), [e.network]: e });
  return [...byPost.values()]
    .filter((x) => x.instagram && x.tiktok)
    .map(({ instagram, tiktok }) => {
      const w = [...WINDOWS].reverse().find((k) => instagram.windows[k] && tiktok.windows[k]) || null;
      return { postId: instagram.postId, title: instagram.title, cover: instagram.cover || tiktok.cover, window: w, ig: w ? instagram.windows[w] : instagram.values, tk: w ? tiktok.windows[w] : tiktok.values, instagram, tiktok };
    })
    .sort((a, b) => Math.max(b.instagram.at, b.tiktok.at) - Math.max(a.instagram.at, a.tiktok.at));
}

export const WINDOW_LABEL = { d1: "1 dia", d7: "7 dias", d30: "30 dias" };
export function ageText(e) {
  if (!e?.values) return "Aguardando dados";
  if (e.manual) return "Digitado à mão";
  if (e.window) return "Com " + WINDOW_LABEL[e.window];
  if (e.ageHours !== null) return e.ageHours < 48 ? `Com ${Math.round(e.ageHours)} h` : `Com ${Math.floor(e.ageHours / 24)} dias`;
  return "";
}
export const fmt = (n) => (n === null || n === undefined ? "–" : n >= 10000 ? new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(n) : new Intl.NumberFormat("pt-BR").format(Math.round(n)));
export const pct = (r) => (r === null ? "–" : new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(r));
