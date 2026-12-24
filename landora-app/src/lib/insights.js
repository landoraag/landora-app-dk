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
  const v = { views: num(m.views), likes: num(m.likes), comments: num(m.comments), shares: num(m.shares), reach: num(m.reach), saved: num(m.saved) };
  v.engagement = sum([v.likes, v.comments, v.shares]);
  v.rate = v.views > 0 && v.engagement !== null ? v.engagement / v.views : null;
  return v.views === null && v.engagement === null ? null : v;
}
// Os vídeos costumam começar em preto: sem capa escolhida, usa o quadro dos 2 segundos.
const coverOf = (p) => (videoOf(p) ? frameUrl(videoOf(p), p.tiktok?.capaMs ?? 2000, 160) : p.coverUrl || "");
const firstLine = (s) => String(s || "").trim().split("\n")[0].slice(0, 90);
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
      out.push({ id: "ig-" + p.id, postId: p.id, network: "instagram", title: titleOf(p, p.caption), caption: firstLine(p.caption), video: !!videoOf(p), cover: coverOf(p), url: safeLink(p.igPermalink) || "", at: toMs(p.publicadoEm) ?? toMs(m?.any.publicadoEm) ?? fromLocal(p.scheduledAt), windows, window: w, values: w ? windows[w] : null, ageHours: null });
    }
    if (onTikTok(p) && tkStatus(p) === "publicado") {
      const t = p.tiktok;
      const m = tk.get(p.id);
      const windows = Object.fromEntries(WINDOWS.filter((x) => m?.janelas?.[x]).map((x) => [x, values(m.janelas[x])]));
      const latest = values(m?.metricas);
      const manual = latest ? null : values({ views: num(t.visualizacoes) });
      out.push({ id: "tk-" + p.id, postId: p.id, network: "tiktok", title: titleOf(p, t.legenda), caption: firstLine(t.legenda), video: true, cover: tkCover(p, 160) || "", url: safeLink(t.url || m?.url) || "", at: toMs(t.publicadoEm) ?? toMs(m?.publicadoEm) ?? fromLocal(t.agendadoPara), windows, window: null, values: latest || manual, manual: !!manual, ageHours: latest ? num(m.idadeHoras) : null });
    }
  }
  // Posts feitos à mão no Instagram também têm métricas, mas não têm link no app.
  for (const [k, m] of ig) {
    if (seen.has(k)) continue;
    const w = [...WINDOWS].reverse().find((x) => m.windows[x]) || null;
    out.push({ id: "ig-" + k, postId: null, network: "instagram", title: m.any.titulo || "Post feito fora do app", caption: "", video: m.any.formato === "reels", cover: "", url: "", at: toMs(m.any.publicadoEm), windows: m.windows, window: w, values: w ? m.windows[w] : null, ageHours: null });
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

// Vídeos acima da média da própria rede no período, em visualizações ou engajamento.
// Só com 3 ou mais vídeos com dado. É um sinal para olhar, não uma ordem para gastar.
export const MIN_FOR_BADGE = 3;
export function adCandidates(entries) {
  const out = new Map();
  for (const network of ["instagram", "tiktok"]) {
    const list = entries.filter((e) => e.network === network && e.video && e.values);
    for (const [key, label] of [["views", "visualizações"], ["engagement", "engajamento"]]) {
      const ok = list.filter((e) => e.values[key] !== null);
      if (ok.length < MIN_FOR_BADGE) continue;
      const mean = sum(ok.map((e) => e.values[key])) / ok.length;
      for (const e of ok) if (e.values[key] > mean) out.set(e.id, [...(out.get(e.id) || []), label]);
    }
  }
  return out;
}

// ------------------------------------------------------------------ mapa de calor (horário de Brasília)
export const DAYS = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
export const DAY_NAMES = ["Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado", "Domingo"];
export const BLOCKS = [0, 3, 6, 9, 12, 15, 18, 21];
export const blockText = (h) => `${h}h às ${h + 3}h`;
export const FEW_POSTS = 5;
// Brasília é UTC-3 o ano todo, sem horário de verão.
export function slotOf(ms) {
  const d = new Date(ms - 3 * 3600e3);
  return { day: (d.getUTCDay() + 6) % 7, block: Math.floor(d.getUTCHours() / 3) };
}
export function heatmap(entries, network, key) {
  const list = entries.filter((e) => e.at && e.values && e.values[key] !== null && (network === "todas" || e.network === network));
  const cells = BLOCKS.map(() => DAYS.map(() => ({ count: 0, mean: null })));
  const totals = BLOCKS.map(() => DAYS.map(() => 0));
  for (const e of list) {
    const { day, block } = slotOf(e.at);
    cells[block][day].count++;
    totals[block][day] += e.values[key];
  }
  let max = 0;
  cells.forEach((row, b) =>
    row.forEach((c, d) => {
      if (!c.count) return;
      c.mean = totals[b][d] / c.count;
      max = Math.max(max, c.mean);
    })
  );
  return { cells, max, posts: list.length };
}

// ------------------------------------------------------------------ resumo para colar no Claude
const whenText = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "sem data");
export function summaryText(entries, periodLabel, order, badges) {
  const t = totals(entries);
  const names = { instagram: "Instagram", tiktok: "TikTok" };
  const by = order === "engagement" ? "engajamento" : "visualizações";
  const list = ranking(entries, order);
  const best = list.slice(0, 5);
  const worst = list.slice(5).slice(-3).reverse(); // nunca repete quem já está entre os melhores
  const nums = (v) => [v.views === null ? "visualizações sem dado" : `${fmt(v.views)} visualizações`, v.engagement === null ? "engajamento sem dado" : `${fmt(v.engagement)} de engajamento`, v.rate !== null && `taxa ${pct(v.rate)}`].filter(Boolean).join(" · ");
  const net = (n) => `- ${names[n]}: ${t[n].count} publicados (${t[n].measured} com dados) · ${nums(t[n])}`;
  const line = (e, i) => {
    const v = e.values;
    const extra = [v.reach !== null && `alcance ${fmt(v.reach)}`, v.saved !== null && `${fmt(v.saved)} ${v.saved === 1 ? "salvo" : "salvos"}`, badges.has(e.id) && "acima da média da rede"].filter(Boolean);
    return `${i + 1}. ${e.title} [${names[e.network]}] · ${ageText(e).toLowerCase()} · publicado ${whenText(e.at)}\n   ${nums(v)}${extra.length ? " · " + extra.join(" · ") : ""}${e.caption && e.caption !== e.title ? `\n   Legenda: "${e.caption}"` : ""}`;
  };
  return [
    "Resultados do @landora.ag para análise. Diga o que os melhores têm em comum, o que os piores têm de diferente e o que testar nos próximos vídeos.",
    `Período: ${periodLabel === "Tudo" ? "tudo" : "últimos " + periodLabel} (pela data de publicação)`,
    `Totais por rede\n${net("instagram")}\n${net("tiktok")}`,
    `${best.length < 5 ? "Melhores vídeos" : "5 melhores vídeos"} (por ${by})\n${best.map(line).join("\n") || "Nenhum vídeo com dados."}`,
    worst.length ? `${worst.length === 1 ? "Pior vídeo" : worst.length + " piores vídeos"} (por ${by})\n${worst.map(line).join("\n")}` : "Piores vídeos: ainda não há vídeos suficientes com dados.",
    `Como ler: engajamento = curtidas + comentários + compartilhamentos; taxa = engajamento / visualizações. Os números têm idades diferentes, então compare com cuidado.${t.all.measured < 8 ? " Ainda há poucos posts com dados: trate como pista, não como padrão." : ""}`,
  ].join("\n\n");
}
