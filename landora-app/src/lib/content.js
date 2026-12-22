// Aba Conteúdos: planejamento de posts no estilo do feed do Instagram.
// Cada post fica na coleção "contentPosts":
//   { caption, format: "post"|"carrossel"|"reels", media: [{ url, type: "image"|"video", publicId }],
//     coverUrl (capa própria, opcional), coverIndex (qual mídia é a capa), scheduledAt: "AAAA-MM-DDTHH:mm",
//     posted (já foi postado no Instagram), pinned (fixado no topo), likes: [uid], comments: [{...}],
//     createdBy, createdByNickname, createdAt }
// Curtidas e comentários ficam dentro do próprio post (um documento só), para gastar poucas leituras
// do Firestore no plano gratuito.

export const FORMATS = [
  { key: "post", label: "Post" },
  { key: "carrossel", label: "Carrossel" },
  { key: "reels", label: "Reels" },
];

export const CAPTION_MAX = 2200;
export const MAX_MEDIA = 20; // limite do carrossel do Instagram
export const MAX_PINNED = 3;

export function nowLocalISO() {
  const d = new Date();
  const tz = d.getTimezoneOffset() * 60000;
  return new Date(d - tz).toISOString().slice(0, 16);
}

export function toDate(iso) {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? iso + "T12:00" : iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dayKey(iso) {
  return (iso || "").slice(0, 10);
}

// Situação do post: postado, agendado (futuro), hoje, ou pendente (data passou e não foi marcado).
export function postStatus(post, now = new Date()) {
  if (post.posted || post.status === "postado") return { key: "postado", label: "Postado" };
  const d = toDate(post.scheduledAt);
  if (!d) return { key: "rascunho", label: "Sem data" };
  if (d > now) {
    const sameDay = dayKey(post.scheduledAt) === dayKey(localISO(now));
    return sameDay ? { key: "hoje", label: "Hoje" } : { key: "agendado", label: "Agendado" };
  }
  return { key: "pendente", label: "Atrasado" };
}

// ---------------------------------------------------------------- fila de publicação
// Estado do post na fila de publicação (campo "status" no Firestore). É diferente do
// postStatus acima, que só olha a data. Posts antigos sem "status" contam como "pendente"
// (ou "postado", se já estavam marcados como postados).
//   pendente → aprovado (botão "Aprovar semana") → publicando → postado | erro
export const QUEUE_STATES = {
  pendente: { label: "Pendente", hint: "Aguardando aprovação" },
  aprovado: { label: "Aprovado", hint: "Na fila para publicar no horário" },
  publicando: { label: "Publicando", hint: "Sendo enviado ao Instagram agora" },
  postado: { label: "Postado", hint: "Publicado no Instagram" },
  erro: { label: "Erro", hint: "A publicação falhou" },
};

export function queueStatus(post) {
  if (post && QUEUE_STATES[post.status]) return post.status;
  return post?.posted ? "postado" : "pendente";
}

// Só dá para desfazer a aprovação enquanto o publicador ainda não pegou o post.
export function canUnapprove(post) {
  const s = queueStatus(post);
  return s === "aprovado" || s === "erro";
}

// O publicador precisa de um link https para a Meta baixar cada arquivo.
export function hasValidMedia(post) {
  const media = post?.media || [];
  return media.length > 0 && media.every((m) => typeof m?.url === "string" && /^https:\/\/\S+$/.test(m.url));
}

// Posts pendentes de hoje (inclusive os que já passaram do horário) até 7 dias à frente,
// do mais cedo para o mais tarde. Aprovar um atrasado faz ele sair na próxima rodada do publicador.
export function weekPending(posts, now = new Date(), days = 7) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getTime() + days * 86400000);
  return posts
    .filter((p) => queueStatus(p) === "pendente" && !p.posted)
    .filter((p) => {
      const d = toDate(p.scheduledAt);
      return d && d >= start && d <= end;
    })
    .sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
}

// Minutos que o post já passou do horário (negativo = ainda vai acontecer).
export function minutesLate(post, now = new Date()) {
  const d = toDate(post?.scheduledAt);
  return d ? Math.round((now - d) / 60000) : null;
}
export const LATE_MIN = 20;

function localISO(d) {
  const tz = d.getTimezoneOffset() * 60000;
  return new Date(d - tz).toISOString().slice(0, 16);
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const WEEKDAYS_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function monthName(m) {
  return MONTHS[m];
}

// "20 de dezembro às 18:00" (com o ano só quando não é o ano atual)
export function longDate(iso) {
  const d = toDate(iso);
  if (!d) return "Sem data";
  const year = d.getFullYear() !== new Date().getFullYear() ? ` de ${d.getFullYear()}` : "";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} de ${MONTHS[d.getMonth()]}${year} às ${hh}:${mm}`;
}

export function shortDate(iso) {
  const d = toDate(iso);
  if (!d) return "—";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} · ${hh}:${mm}`;
}

// "há 3 h", "em 2 dias" — como o Instagram mostra o tempo do post.
export function relativeTime(iso, now = new Date()) {
  const d = toDate(iso);
  if (!d) return "";
  const diff = d - now;
  const abs = Math.abs(diff);
  const min = 60000, hour = 60 * min, day = 24 * hour;
  let txt;
  if (abs < min) txt = "agora";
  else if (abs < hour) txt = `${Math.round(abs / min)} min`;
  else if (abs < day) txt = `${Math.round(abs / hour)} h`;
  else if (abs < 7 * day) txt = `${Math.round(abs / day)} ${Math.round(abs / day) === 1 ? "dia" : "dias"}`;
  else if (abs < 30 * day) txt = `${Math.round(abs / (7 * day))} sem`;
  else return shortDate(iso);
  if (txt === "agora") return txt;
  return diff > 0 ? `em ${txt}` : `há ${txt}`;
}

// ---------- Cloudinary: miniaturas ----------
// Insere uma transformação logo depois de /upload/ (ex.: "w_600,c_fill").
function withTransform(url, t) {
  if (!url || !url.includes("/upload/")) return url;
  return url.replace("/upload/", `/upload/${t}/`);
}

// Miniatura de um vídeo do Cloudinary: um quadro do vídeo como JPG.
export function videoThumb(url, width = 600) {
  if (!url || !url.includes("/upload/")) return "";
  const t = withTransform(url, `so_0,w_${width},c_limit,q_auto`);
  return t.replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg");
}

export function imageThumb(url, width = 600) {
  return withTransform(url, `w_${width},c_limit,q_auto,f_auto`);
}

export function mediaThumb(m, width = 600) {
  if (!m) return "";
  return m.type === "video" ? videoThumb(m.url, width) : imageThumb(m.url, width);
}

// A capa que aparece na grade: a capa própria, ou a mídia escolhida como capa, ou a primeira.
export function coverOf(post, width = 600) {
  if (post.coverUrl) return imageThumb(post.coverUrl, width);
  const media = post.media || [];
  const m = media[post.coverIndex || 0] || media[0];
  return mediaThumb(m, width);
}

export function formatOf(post) {
  if (post.format) return post.format;
  const media = post.media || [];
  if (media.length > 1) return "carrossel";
  if (media[0]?.type === "video") return "reels";
  return "post";
}

// Ordem da grade: fixados primeiro, depois do mais novo para o mais antigo (igual ao perfil).
export function sortForGrid(posts) {
  return [...posts].sort((a, b) => {
    if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
    return (b.scheduledAt || "").localeCompare(a.scheduledAt || "");
  });
}

// Hashtags e @menções ficam em azul na legenda.
export function captionParts(text) {
  const out = [];
  const re = /([#@][\p{L}\p{N}_.]+)/gu;
  let last = 0;
  let m;
  while ((m = re.exec(text || ""))) {
    if (m.index > last) out.push({ t: text.slice(last, m.index) });
    out.push({ t: m[0], tag: true });
    last = m.index + m[0].length;
  }
  if (last < (text || "").length) out.push({ t: text.slice(last) });
  return out;
}

export function newId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

// ---------- Importar planejamento (arquivo .json) ----------
// Aceita uma lista de posts ou { posts: [...] }. Cada post:
//   { title, caption, format: "post"|"carrossel"|"reels", scheduledAt: "AAAA-MM-DDTHH:mm",
//     pinned, posted, notes, coverUrl, media: [{ url, type: "image"|"video" }] }
// Tudo é conferido e limpo antes de ir para o banco.
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const httpsUrl = (v) => (typeof v === "string" && /^https:\/\/[^\s"'<>]+$/i.test(v) ? v.slice(0, 1000) : "");

export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("O arquivo não é um JSON válido.");
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.posts) ? data.posts : null;
  if (!list) throw new Error('O JSON precisa ser uma lista de posts ou ter um campo "posts".');
  if (list.length > 300) throw new Error("No máximo 300 posts por arquivo.");
  const posts = [];
  const skipped = [];
  list.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return skipped.push(`#${i + 1}: não é um post`);
    let when = str(raw.scheduledAt, 16);
    if (/^\d{4}-\d{2}-\d{2}$/.test(when)) when += "T18:30";
    if (!ISO_RE.test(when) || !toDate(when)) return skipped.push(`#${i + 1}: data inválida (use AAAA-MM-DDTHH:mm)`);
    // cada mídia pode vir como link (url) ou o próprio arquivo dentro do JSON (data: "data:video/mp4;base64,...")
    const media = (Array.isArray(raw.media) ? raw.media : [])
      .slice(0, MAX_MEDIA)
      .map((m) => {
        const data = typeof m?.data === "string" && /^data:(image|video)\/[a-z0-9.+-]+;base64,/i.test(m.data) ? m.data : "";
        const type = m?.type === "video" || data.startsWith("data:video") ? "video" : "image";
        return { url: httpsUrl(m?.url), data, name: str(m?.name, 200), type, publicId: null };
      })
      .filter((m) => m.url || m.data);
    const format = FORMATS.some((f) => f.key === raw.format) ? raw.format : media.length > 1 ? "carrossel" : "post";
    posts.push({
      title: str(raw.title, 120).trim(),
      caption: str(raw.caption, CAPTION_MAX),
      notes: str(raw.notes, 5000),
      format,
      media,
      coverIndex: 0,
      coverUrl: httpsUrl(raw.coverUrl) || null,
      coverData: typeof raw.coverData === "string" && /^data:image\/[a-z0-9.+-]+;base64,/i.test(raw.coverData) ? raw.coverData : "",
      scheduledAt: when,
      posted: raw.posted === true,
      pinned: raw.pinned === true,
    });
  });
  return { posts, skipped };
}

// mesmo post já existe? (mesmo dia/horário e mesmo título ou mesma legenda)
export function sameKey(p) {
  // com código no nome (P1, #5…), vale o dia/horário + código, mesmo que o resto do nome mude
  const code = (p.title || "").match(/^\s*(p\d+|#\d+)/i)?.[1]?.toLowerCase();
  return `${p.scheduledAt}|${code || (p.title || "").trim().toLowerCase() || (p.caption || "").slice(0, 60).toLowerCase()}`;
}

// ---------- Subir mídias em lote: descobre o post pelo nome do arquivo ----------
// Exemplos que funcionam: "P1.mp4", "p2 final.mp4", "04.mp4", "#4 academia.mp4", "reel-10.mp4",
// "03_slide1.png" (todas as imagens com 03 vão para o carrossel #3), ou palavras do nome do post.
const norm = (t) =>
  (t || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function postCode(post) {
  const m = (post.title || "").match(/^\s*(p\d+|#\d+)/i);
  return m ? m[1].toLowerCase() : "";
}

export function matchFileToPost(fileName, posts) {
  const base = norm(fileName.replace(/\.[a-z0-9]+$/i, ""));
  const byCode = (code) => posts.find((p) => postCode(p) === code);
  let m = base.match(/(?:^|[^a-z0-9])p\s?0?(\d{1,2})(?!\d)/);
  if (m && byCode("p" + Number(m[1]))) return byCode("p" + Number(m[1]));
  m = base.match(/^\s*#?\s*0?(\d{1,2})(?!\d)/) || base.match(/(?:#|reel|reels|post|carrossel|n)[\s_-]*0?(\d{1,2})(?!\d)/);
  if (m && byCode("#" + Number(m[1]))) return byCode("#" + Number(m[1]));
  // pelas palavras do nome do post
  const words = new Set(base.split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
  const scored = posts
    .map((p) => {
      const tw = norm(p.title || p.caption?.split("\n")[0]).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
      return { p, score: tw.filter((w) => words.has(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  // uma palavra só vale quando nenhum outro post tem a mesma pontuação
  if (scored[0].score >= 2 || scored.length === 1 || scored[1].score < scored[0].score) return scored[0].p;
  return null;
}

export function naturalCompare(a, b) {
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}

// transforma "data:...;base64,..." em arquivo para subir
export function dataUrlToFile(dataUrl, name = "arquivo") {
  const [head, b64] = dataUrl.split(",");
  const mime = head.match(/^data:([^;]+)/)[1];
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ext = mime.split("/")[1].replace("quicktime", "mov").replace("jpeg", "jpg");
  return new File([bytes], /\.[a-z0-9]+$/i.test(name) ? name : `${name}.${ext}`, { type: mime });
}
