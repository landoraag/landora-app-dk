// TikTok dentro da coleção "contentPosts" (a mesma do Instagram).
//
//   plataformas: ["instagram", "tiktok"]   sem o campo = só Instagram (posts antigos)
//   tiktok: { status, legenda, hashtags[], capaUrl, capaMs, agendadoPara, fixado,
//             aprovadoPor, aprovadoEm, videoAprovado, visualizacoes, publicadoEm, url, erroMsg,
//             e, gravados pelo robô: bufferPostId, bufferPara, enviadoEm, enviandoDesde, tentativasEnvio, conferidoEm }
//
// REGRA IMPORTANTE: um post só do TikTok NUNCA pode ter "status" nem "scheduledAt" na raiz. São esses
// dois campos que o publicador do Instagram, os avisos de atraso e a grade do Instagram usam. Sem
// eles, o vídeo fica invisível para o Instagram e não tem como sair lá por engano.
//
// Quem publica é o Buffer (scripts/publicar-tiktok.mjs, que usa este mesmo arquivo):
//   agendado → enviando → enviado_buffer → publicado | erro        cancelar → rascunho
// "aprovado" é aprovado SEM data futura: não vai para o Buffer.
// "enviando", "enviado_buffer" e "cancelar" travam a edição: o vídeo já está (ou pode estar) no Buffer.

export const TK_CAPTION_MAX = 2200; // legenda + hashtags (limite da Content Posting API)
export const TK_MAX_PINNED = 3;
export const TK_STATES = {
  rascunho: "Rascunho",
  pendente: "Pendente",
  aprovado: "Aprovado",
  agendado: "Agendado",
  enviando: "Enviando",
  enviado_buffer: "No Buffer",
  cancelar: "Cancelando",
  publicado: "Publicado",
  erro: "Erro",
};

export const TK_LOCKED = ["enviando", "enviado_buffer", "cancelar"];

export const onTikTok = (post) => !!post?.tiktok && (post.plataformas || []).includes("tiktok");
export const onInstagram = (post) => !post?.plataformas || post.plataformas.includes("instagram");

export function videoOf(post) {
  const m = (post?.media || []).find((x) => x?.type === "video" && /^https:\/\/\S+$/.test(x.url || ""));
  return m?.url || "";
}

// Status que vale na tela. Se o vídeo foi trocado depois da aprovação (pela aba do Instagram, por
// exemplo), a aprovação não vale mais.
export function tkStatus(post) {
  const t = post?.tiktok || {};
  const s = TK_STATES[t.status] ? t.status : "rascunho";
  if (["aprovado", "agendado"].includes(s) && t.videoAprovado && t.videoAprovado !== videoOf(post)) return "pendente";
  return s;
}

export function parseTags(text) {
  const seen = new Set();
  return String(text || "")
    .split(/[\s,#]+/)
    .map((t) => t.replace(/[^\p{L}\p{N}_]/gu, "").toLowerCase())
    .filter((t) => t && !seen.has(t) && seen.add(t));
}
export const tagsText = (tags) => (tags || []).map((t) => "#" + t).join(" ");
export const fullCaption = (legenda, hashtags) => [String(legenda || "").trim(), tagsText(hashtags)].filter(Boolean).join("\n\n");

// Primeira versão a partir de um post do Instagram: mesma legenda, com as hashtags separadas.
export function fromInstagram(post) {
  const caption = post.caption || "";
  return newTikTok({
    legenda: caption.replace(/#[\p{L}\p{N}_]+/gu, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    hashtags: parseTags((caption.match(/#[\p{L}\p{N}_]+/gu) || []).join(" ")),
    capaUrl: post.coverUrl || null,
  });
}
export function newTikTok(extra = {}) {
  return {
    status: "rascunho",
    legenda: "",
    hashtags: [],
    capaUrl: null,
    capaMs: null,
    agendadoPara: "",
    fixado: false,
    bufferPostId: null,
    aprovadoPor: "",
    aprovadoEm: null,
    videoAprovado: null,
    visualizacoes: null,
    publicadoEm: null,
    url: null,
    erroMsg: null,
    ...extra,
  };
}

// O que impede a aprovação ("" = pode aprovar).
export function blockReason(post, t = post?.tiktok || {}) {
  if (!videoOf(post)) return "Sem vídeo";
  if (fullCaption(t.legenda, t.hashtags).length > TK_CAPTION_MAX) return "Legenda longa demais";
  return "";
}
// Aprovar com data futura já agenda. Sem data (ou com data passada), fica só aprovado.
export const approvedStatus = (agendadoPara, now) => (agendadoPara && agendadoPara > now ? "agendado" : "aprovado");

// Status depois de salvar uma edição. Mudou o conteúdo de algo aprovado → precisa aprovar de novo.
const CONTENT = ["legenda", "capaUrl", "capaMs"];
export function statusAfterEdit(post, next, now) {
  const s = tkStatus(post);
  if (!["aprovado", "agendado"].includes(s)) return s;
  const old = post.tiktok;
  const changed = CONTENT.some((k) => (old[k] ?? null) !== (next[k] ?? null)) || tagsText(old.hashtags) !== tagsText(next.hashtags);
  return changed ? "pendente" : (next.agendadoPara || "") === (old.agendadoPara || "") ? s : approvedStatus(next.agendadoPara, now);
}

// Já passou da hora marcada e ninguém postou.
export const isDue = (post, now) => tkStatus(post) === "agendado" && !!post.tiktok.agendadoPara && post.tiktok.agendadoPara <= now;

const localISO = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
export function tkDate(post) {
  const t = post?.tiktok || {};
  const p = t.publicadoEm?.toDate ? t.publicadoEm.toDate() : null;
  return tkStatus(post) === "publicado" && p ? localISO(p) : t.agendadoPara || "";
}
// Ordem do perfil: fixados, depois do mais novo para o mais antigo. Sem data ainda = no topo, para não sumir.
export function sortTikTok(posts) {
  return [...posts].sort((a, b) => {
    if (!!a.tiktok?.fixado !== !!b.tiktok?.fixado) return a.tiktok?.fixado ? -1 : 1;
    return (tkDate(b) || "9999").localeCompare(tkDate(a) || "9999");
  });
}
// Grade como o público vê: só publicados, ou também o que está para entrar.
export function publicGrid(posts, withNext) {
  const ok = withNext ? ["publicado", "agendado", "aprovado", "enviando", "enviado_buffer"] : ["publicado"];
  return sortTikTok(posts.filter((p) => ok.includes(tkStatus(p))));
}

// 1234 → "1234", 12345 → "12.3K", 1200000 → "1.2M" (como o TikTok mostra). Texto digitado passa direto.
export function countText(v) {
  if (v === null || v === undefined || v === "") return "0";
  const n = Number(v);
  if (Number.isNaN(n)) return String(v);
  const f = (x) => String(Math.floor(x * 10) / 10);
  return n >= 1e6 ? f(n / 1e6) + "M" : n >= 1e4 ? f(n / 1e3) + "K" : String(n);
}
export function safeLink(v) {
  const t = String(v || "").trim();
  if (!t) return "";
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : "https://" + t);
    return ["http:", "https:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}
// Quadro do vídeo no Cloudinary como imagem.
export function frameUrl(url, ms = 0, width = 540) {
  if (!url?.includes("/upload/")) return "";
  return url.replace("/upload/", `/upload/so_${Math.max(0, (ms || 0) / 1000)},w_${width},c_limit,q_auto/`).replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg");
}
export function tkCover(post, width = 540) {
  const c = post?.tiktok?.capaUrl;
  if (c) return c.includes("/upload/") ? c.replace("/upload/", `/upload/w_${width},c_limit,q_auto,f_auto/`) : c;
  return frameUrl(videoOf(post), post?.tiktok?.capaMs, width);
}
