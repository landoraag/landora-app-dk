// Publicador do Instagram da Landora (@landora.ag).
//
// Roda no GitHub Actions (.github/workflows/publicar-instagram.yml). A cada rodada:
//   1. lê em contentPosts os posts com status "aprovado" cujo horário (America/Sao_Paulo) já passou;
//   2. para cada um: trava como "publicando" (transação), publica pela Instagram Graph API
//      usando as URLs https do Cloudinary salvas no post, e marca "postado" ou "erro";
//   3. avisa no app (alertas_publicacao) e no Telegram.
//
// DRY_RUN=true: só lê a fila e testa as conexões (Firestore, Instagram em modo leitura, Telegram).
// Não altera nenhum post e não publica nada; grava um alerta "aviso" de teste.
//
// Variáveis de ambiente (segredos do GitHub Actions):
//   FIREBASE_SERVICE_ACCOUNT  JSON da conta de serviço do Firebase
//   IG_ACCESS_TOKEN           token da conta do Instagram (Instagram Login "IGAA…" ou Facebook Login "EAA…")
//   IG_USER_ID                id da conta profissional do Instagram
//   TELEGRAM_BOT_TOKEN        token do bot
//   TELEGRAM_CHAT_ID          id do grupo
// Opcionais: DRY_RUN, IG_GRAPH_HOST (graph.instagram.com | graph.facebook.com), IG_API_VERSION.
//
// O REPOSITÓRIO É PÚBLICO: os logs do Actions podem ser lidos por qualquer pessoa. Este script
// só imprime ids de documentos e contagens. Nada de token, legenda, título ou URL nos logs.

import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

const TZ = "America/Sao_Paulo";
const DRY_RUN = /^(1|true|yes|sim)$/i.test(String(process.env.DRY_RUN || "").trim());
const IG_TOKEN = (process.env.IG_ACCESS_TOKEN || "").trim();
const IG_USER_ID = (process.env.IG_USER_ID || "").trim();
const TG_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
const TG_CHAT = (process.env.TELEGRAM_CHAT_ID || "").trim();
// Publicar agora um post específico (input "post_id" do workflow, rodado à mão por quem pode publicar).
const POST_ID = (process.env.POST_ID || "").trim();
// Token do Instagram Login (IGAA…) usa graph.instagram.com; token do Facebook Login (EAA…) usa graph.facebook.com.
const IG_HOST = (process.env.IG_GRAPH_HOST || (IG_TOKEN.startsWith("EAA") ? "graph.facebook.com" : "graph.instagram.com")).trim();
// Conferir a versão atual em developers.facebook.com/docs/graph-api/changelog; dá para trocar pelo secret/variável IG_API_VERSION.
const IG_VERSION = (process.env.IG_API_VERSION || "v23.0").trim();
const GRAPH = `https://${IG_HOST}/${IG_VERSION}`;

const MAX_POR_RODADA = 10; // evita estourar o limite diário de publicação da API numa rodada só
const TRAVADO_MIN = 45; // "publicando" há mais tempo que isso = rodada anterior caiu no meio
const ESPERA_VIDEO_MS = 10 * 60 * 1000; // o Instagram processa o vídeo antes de publicar

// ------------------------------------------------------------------ segurança dos logs
const SECRETS = [IG_TOKEN, TG_TOKEN, IG_USER_ID, process.env.FIREBASE_SERVICE_ACCOUNT || ""].filter((s) => s && s.length >= 6);
function redact(text) {
  let t = String(text ?? "");
  for (const s of SECRETS) t = t.split(s).join("***");
  // tokens soltos que a Meta às vezes devolve nas mensagens
  return t.replace(/\b(EAA|IGAA)[A-Za-z0-9_-]{10,}/g, "***");
}
const log = (...a) => console.log(redact(a.join(" ")));
const warn = (...a) => console.warn(redact(a.join(" ")));

// ------------------------------------------------------------------ Firebase
function initFirebase() {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT não está configurado.");
  let sa;
  try {
    sa = JSON.parse(raw);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT não é um JSON válido."); // nunca mostra o conteúdo
  }
  initializeApp({ credential: cert(sa) });
  return getFirestore();
}

// ------------------------------------------------------------------ datas
// "AAAA-MM-DDTHH:mm" no horário de Brasília (o mesmo formato que o app grava em scheduledAt).
function agoraSP() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function scheduledKey(v) {
  if (!v) return "";
  if (typeof v === "string") return v.slice(0, 16);
  const d = v.toDate ? v.toDate() : v instanceof Date ? v : null;
  if (!d) return "";
  return new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .format(d)
    .replace(" ", "T");
}

// ------------------------------------------------------------------ regras do post (iguais às do app)
function formatOf(post) {
  if (post.format) return post.format;
  const media = post.media || [];
  if (media.length > 1) return "carrossel";
  if (media[0]?.type === "video") return "reels";
  return "post";
}
function isHttps(u) {
  return typeof u === "string" && /^https:\/\/\S+$/.test(u);
}
// A API só aceita JPEG nas imagens. Se a URL é do Cloudinary, pede JPEG (até 1440 px, o máximo do Instagram).
function imageForIG(url) {
  if (!url.includes("res.cloudinary.com") || !url.includes("/image/upload/")) return url;
  return url.replace("/image/upload/", "/image/upload/w_1440,c_limit,f_jpg,q_90/").replace(/\.(png|webp|gif|heic|avif)(\?.*)?$/i, ".jpg$2");
}
function caption(post) {
  return String(post.caption || "").slice(0, 2200);
}
function tituloDe(post) {
  return post.title || String(post.caption || "").split("\n")[0].slice(0, 60) || "Post sem título";
}

// ------------------------------------------------------------------ Instagram Graph API
class IgError extends Error {
  constructor(msg, detalhe = null) {
    super(msg);
    this.detalhe = detalhe; // resposta de erro da Meta + cabeçalhos úteis, já sem token
  }
}
const HEADERS_UTEIS = ["x-fb-trace-id", "x-fb-rev", "x-fb-request-id", "x-fb-debug", "www-authenticate", "x-app-usage", "x-business-use-case-usage", "x-ad-account-usage"];

async function graph(method, path, params = {}) {
  const url = new URL(`${GRAPH}/${path}`);
  const init = { method, headers: {} };
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set("access_token", IG_TOKEN);
  } else {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") body.set(k, String(v));
    body.set("access_token", IG_TOKEN);
    init.body = body;
    init.headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new IgError(`Sem conexão com a API do Instagram (${e.cause?.code || e.name}).`);
  }
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* resposta sem JSON */
  }
  if (!res.ok || data.error) {
    const e = data.error || {};
    const msg = e.error_user_msg || e.message || `HTTP ${res.status}`;
    const headers = {};
    for (const h of HEADERS_UTEIS) if (res.headers.get(h)) headers[h] = res.headers.get(h);
    const detalhe = JSON.parse(redact(JSON.stringify({ endpoint: `${method} ${path.replace(IG_USER_ID, "{ig-user-id}").replace(/^\d{6,}$/, "{id}")}`, http: res.status, error: e, headers })));
    throw new IgError(redact(`Instagram: ${msg}${e.code ? ` (código ${e.code}${e.error_subcode ? "/" + e.error_subcode : ""})` : ""}`), detalhe);
  }
  return data;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Espera o Instagram terminar de processar o container (vídeos demoram).
async function esperarContainer(id, limiteMs) {
  const fim = Date.now() + limiteMs;
  let espera = 3000;
  for (;;) {
    const s = await graph("GET", id, { fields: "status_code,status" });
    if (s.status_code === "FINISHED" || s.status_code === "PUBLISHED") return;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") {
      throw new IgError(`O Instagram recusou a mídia (${s.status_code}${s.status ? ": " + s.status : ""}).`);
    }
    if (Date.now() > fim) throw new IgError("O Instagram demorou demais para processar a mídia. Tente de novo mais tarde.");
    await sleep(espera);
    espera = Math.min(espera * 1.5, 15000);
  }
}

async function criarFilho(m) {
  const params = m.type === "video" ? { media_type: "VIDEO", video_url: m.url, is_carousel_item: "true" } : { image_url: imageForIG(m.url), is_carousel_item: "true" };
  const c = await graph("POST", `${IG_USER_ID}/media`, params);
  await esperarContainer(c.id, m.type === "video" ? ESPERA_VIDEO_MS : 2 * 60 * 1000);
  return c.id;
}

async function publicarNoInstagram(post) {
  const media = (post.media || []).filter((m) => m && isHttps(m.url));
  if (!media.length || media.length !== (post.media || []).length) {
    throw new IgError("O post não tem mídia com link https válido.");
  }
  const fmt = formatOf(post);
  let containerId;

  if (media.length > 1) {
    if (media.length > 20) throw new IgError("Carrossel com mais de 20 itens: o Instagram aceita no máximo 20.");
    const filhos = [];
    for (const m of media) filhos.push(await criarFilho(m)); // em ordem: a ordem do carrossel importa
    const c = await graph("POST", `${IG_USER_ID}/media`, { media_type: "CAROUSEL", children: filhos.join(","), caption: caption(post) });
    containerId = c.id;
    await esperarContainer(containerId, 2 * 60 * 1000);
  } else if (media[0].type === "video") {
    // Todo vídeo único vira Reel (é o único tipo de vídeo no feed hoje).
    const params = { media_type: "REELS", video_url: media[0].url, caption: caption(post), share_to_feed: "true" };
    if (isHttps(post.coverUrl)) params.cover_url = imageForIG(post.coverUrl);
    const c = await graph("POST", `${IG_USER_ID}/media`, params);
    containerId = c.id;
    await esperarContainer(containerId, ESPERA_VIDEO_MS);
  } else {
    if (fmt === "reels") throw new IgError("Post marcado como Reels mas a mídia é imagem. Suba o vídeo ou mude o formato.");
    const c = await graph("POST", `${IG_USER_ID}/media`, { image_url: imageForIG(media[0].url), caption: caption(post) });
    containerId = c.id;
    await esperarContainer(containerId, 2 * 60 * 1000);
  }

  // O passo final às vezes devolve erro interno passageiro da Meta (código -1): tenta de novo com o mesmo container.
  let pub;
  for (let tentativa = 1; ; tentativa++) {
    try {
      pub = await graph("POST", `${IG_USER_ID}/media_publish`, { creation_id: containerId });
      break;
    } catch (e) {
      if (tentativa >= 3 || !/código -1\b|código 2\b|código 1\b/.test(e.message)) throw e;
      log(`  passo final recusado (tentativa ${tentativa}); tentando de novo.`);
      await sleep(tentativa * 45000);
    }
  }
  let permalink = "";
  try {
    permalink = (await graph("GET", pub.id, { fields: "permalink" })).permalink || "";
  } catch {
    /* só para o aviso; não é essencial */
  }
  return { igMediaId: pub.id, permalink };
}

// ------------------------------------------------------------------ avisos
async function telegram(texto) {
  if (!TG_TOKEN || !TG_CHAT) return warn("Telegram não configurado; aviso não enviado.");
  try {
    const res = await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TG_CHAT, text: texto, disable_web_page_preview: true }),
    });
    if (!res.ok) warn(`Telegram respondeu HTTP ${res.status}.`);
  } catch (e) {
    warn(`Falha ao enviar no Telegram (${e.cause?.code || e.name}).`);
  }
}

async function alerta(db, tipo, mensagem, post = null) {
  try {
    await db.collection("alertas_publicacao").add({
      tipo,
      mensagem: String(mensagem).slice(0, 500),
      lido: false,
      criadoEm: FieldValue.serverTimestamp(),
      origem: "publicador",
      ...(post ? { postId: post.id, postTitulo: tituloDe(post).slice(0, 80) } : {}),
    });
  } catch (e) {
    warn(`Falha ao gravar alerta (${e.code || e.name}).`);
  }
}

// ------------------------------------------------------------------ fila
// Trava o post para esta rodada. Se outra rodada já pegou (ou alguém desfez a aprovação), pula.
async function travar(db, ref) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get("status") !== "aprovado") return null;
    tx.update(ref, {
      status: "publicando",
      publicandoDesde: FieldValue.serverTimestamp(),
      tentativas: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { id: snap.id, ...snap.data(), tentativas: (snap.get("tentativas") || 0) + 1 };
  });
}

async function processar(db, post) {
  const ref = db.collection("contentPosts").doc(post.id);
  const travado = await travar(db, ref);
  if (!travado) {
    log(`- ${post.id}: já não está aprovado, pulado.`);
    return "pulado";
  }
  try {
    const { igMediaId, permalink } = await publicarNoInstagram(travado);
    await ref.update({
      status: "postado",
      posted: true,
      igMediaId,
      ...(permalink ? { igPermalink: permalink } : {}),
      publicadoEm: FieldValue.serverTimestamp(),
      erroMsg: FieldValue.delete(),
      publicandoDesde: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    log(`✓ ${post.id}: publicado · igMediaId=${igMediaId}${permalink ? " · " + permalink : ""}`);
    await alerta(db, "sucesso", "Publicado no Instagram.", travado);
    await telegram(`✅ Publicado no Instagram: ${tituloDe(travado)}${permalink ? "\n" + permalink : ""}`);
    return "postado";
  } catch (e) {
    const motivo = redact(e instanceof IgError ? e.message : `Erro inesperado: ${e.message || e}`).slice(0, 480);
    log(`✗ ${post.id}: falhou.`);
    if (e instanceof IgError && e.detalhe) log(`  erroDetalhe: ${redact(JSON.stringify(e.detalhe))}`);
    try {
      await ref.update({
        status: "erro",
        erroMsg: motivo,
        erroDetalhe: e instanceof IgError && e.detalhe ? e.detalhe : FieldValue.delete(),
        publicandoDesde: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (e2) {
      warn(`  não deu para gravar o erro no post (${e2.code || e2.name}).`);
    }
    await alerta(db, "erro", motivo, travado);
    await telegram(`❌ Falha ao publicar: ${tituloDe(travado)}\nMotivo: ${motivo}\nAbra o post no app para corrigir e aprovar de novo.`);
    return "erro";
  }
}

// Post que ficou em "publicando" porque uma rodada caiu no meio: não dá para saber se saiu no
// Instagram, então NÃO republica (evita post duplicado). Só avisa uma vez para alguém conferir.
async function avisarTravados(db) {
  const snap = await db.collection("contentPosts").where("status", "==", "publicando").get();
  const limite = Date.now() - TRAVADO_MIN * 60000;
  for (const d of snap.docs) {
    const desde = d.get("publicandoDesde")?.toMillis?.() || 0;
    if (!desde || desde > limite || d.get("alertaTravado")) continue;
    const post = { id: d.id, ...d.data() };
    log(`! ${d.id}: preso em "publicando".`);
    if (DRY_RUN) continue;
    await d.ref.update({ alertaTravado: true });
    const msg = `Ficou em "publicando" por mais de ${TRAVADO_MIN} min e não vai ser republicado sozinho (para não duplicar). Confira no perfil e, no console do Firebase (contentPosts/${d.id}), mude status para "postado" se saiu ou "aprovado" para tentar de novo.`;
    await alerta(db, "aviso", msg, post);
    await telegram(`⚠️ ${tituloDe(post)}: ${msg}`);
  }
}

// ------------------------------------------------------------------ atraso (nada fica em silêncio)
const ATRASO_MIN = 20;
function minutosDesde(chave, agoraChave) {
  // as duas chaves estão no horário de Brasília: a diferença em minutos não depende do fuso
  return Math.round((Date.parse(agoraChave + ":00Z") - Date.parse(chave + ":00Z")) / 60000);
}
// Aprovado que já passou do horário há mais de 20 min: o publicador não rodou a tempo. Avisa uma vez.
async function avisarAtrasados(db, aprovados, agora) {
  for (const p of aprovados) {
    const min = minutosDesde(scheduledKey(p.scheduledAt), agora);
    if (min <= ATRASO_MIN || p.alertaAtraso === scheduledKey(p.scheduledAt)) continue;
    log(`! ${p.id}: aprovado com ${min} min de atraso.`);
    if (DRY_RUN) continue; // no modo teste só mostra no log
    await db.collection("contentPosts").doc(p.id).update({ alertaAtraso: scheduledKey(p.scheduledAt) });
    const msg = `Estava marcado para ${scheduledKey(p.scheduledAt).slice(11)} e o publicador só rodou agora (${min} min depois). Publicando em seguida.`;
    await alerta(db, "aviso", msg, p);
    await telegram(`⏰ ${tituloDe(p)}: ${msg}`);
  }
}
// Post de hoje que passou do horário sem ser aprovado: não vai sair. Avisa uma vez.
async function avisarNaoAprovados(db, agora) {
  const inicio = agora.slice(0, 10) + "T00:00";
  const snap = await db.collection("contentPosts").where("scheduledAt", ">=", inicio).where("scheduledAt", "<=", agora).get();
  for (const d of snap.docs) {
    const p = { id: d.id, ...d.data() };
    const st = p.status || (p.posted ? "postado" : "pendente");
    if (st !== "pendente" || p.posted || p.alertaNaoAprovado === scheduledKey(p.scheduledAt)) continue;
    const min = minutosDesde(scheduledKey(p.scheduledAt), agora);
    if (min <= ATRASO_MIN) continue;
    log(`! ${p.id}: pendente e passou do horário.`);
    if (DRY_RUN) continue;
    await d.ref.update({ alertaNaoAprovado: scheduledKey(p.scheduledAt) });
    const msg = `Passou do horário (${scheduledKey(p.scheduledAt).slice(11)}) e não foi aprovado, então não vai ser publicado. Para sair agora: abra "Aprovar semana" no app e aprove.`;
    await alerta(db, "aviso", msg, p);
    await telegram(`⚠️ ${tituloDe(p)}: ${msg}`);
  }
}

// ------------------------------------------------------------------ diagnóstico (só no modo teste)
// Só leitura. Mostra no log o que a Meta responde sobre a conta, sem token (o repositório é público).
async function diagnosticoInstagram() {
  const out = (rotulo, obj) => log(`  [diag] ${rotulo}: ${redact(JSON.stringify(obj))}`);
  log(`  [diag] host: ${IG_HOST} ${IG_VERSION} · login: ${IG_TOKEN.startsWith("EAA") ? "Facebook (token EAA…)" : "Instagram (token IGAA…)"}`);
  const tenta = async (rotulo, path, params) => {
    try {
      out(rotulo, await graph("GET", path, params));
    } catch (e) {
      out(rotulo + " (ERRO)", e.detalhe || { message: e.message });
    }
  };
  await tenta("conta", IG_USER_ID, { fields: "id,username,name,media_count,followers_count" });
  await tenta("mídias (últimas 5)", `${IG_USER_ID}/media`, { fields: "id,timestamp,media_type,media_product_type", limit: "5" });
  await tenta("cota de publicação", `${IG_USER_ID}/content_publishing_limit`, { fields: "quota_usage,config" });
  if (IG_TOKEN.startsWith("EAA")) {
    // Login pelo Facebook: o Instagram chega por uma Página. Mostra qual e se ela está publicada.
    await tenta("páginas do token", "me/accounts", { fields: "id,name,is_published,instagram_business_account{id,username},connected_instagram_account{id,username}", limit: "25" });
    const pagina = (process.env.FB_PAGE_ID || "1469233526280597").trim();
    await tenta(`página ${pagina}`, pagina, { fields: "id,name,instagram_business_account,connected_instagram_account" });
    await tenta("permissões (me/permissions)", "me/permissions", {});
    // debug_token devolve tipo, app, validade e escopos do token (nunca o token em si)
    await tenta("debug_token", "debug_token", { input_token: IG_TOKEN });
  }
}

// Confere se as regras publicadas do Firestore barram leitura sem login (o repositório é público).
async function diagnosticoRegras() {
  let projeto = "";
  try {
    projeto = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT).project_id || "";
  } catch {
    /* já validado no início */
  }
  for (const col of ["contentPosts", "alertas_publicacao"]) {
    try {
      const r = await fetch(`https://firestore.googleapis.com/v1/projects/${projeto}/databases/(default)/documents/${col}?pageSize=1`);
      const j = await r.json().catch(() => ({}));
      const ok = r.status === 403 || r.status === 401;
      log(`  [diag] regras · leitura sem login em ${col}: HTTP ${r.status} ${j.error?.status || ""} → ${ok ? "BLOQUEADA (certo)" : "LIBERADA (ERRADO!)"}`);
    } catch (e) {
      log(`  [diag] regras · ${col}: não deu para testar (${e.cause?.code || e.name})`);
    }
  }
}

// ------------------------------------------------------------------ principal
async function main() {
  const db = initFirebase();
  const agora = agoraSP();
  log(`Publicador do Instagram · ${DRY_RUN ? "TESTE (dry run)" : "execução real"} · agora em ${TZ}: ${agora}`);

  const snap = await db.collection("contentPosts").where("status", "==", "aprovado").get();
  const aprovados = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const vencidos = aprovados
    .filter((p) => {
      const k = scheduledKey(p.scheduledAt);
      return k && k <= agora;
    })
    .sort((a, b) => scheduledKey(a.scheduledAt).localeCompare(scheduledKey(b.scheduledAt)));
  log(`Aprovados: ${snap.size} · com horário vencido: ${vencidos.length}`);

  await avisarTravados(db);
  await avisarAtrasados(db, vencidos, agora);
  await avisarNaoAprovados(db, agora);

  if (DRY_RUN) {
    for (const p of aprovados) log(`  · ${p.id}: ${scheduledKey(p.scheduledAt) || "(sem data)"}`);
    const partes = [`Teste do publicador OK: Firestore conectado (${snap.size} aprovados, ${vencidos.length} prontos para sair agora).`];
    if (IG_TOKEN && IG_USER_ID) {
      try {
        const conta = await graph("GET", IG_USER_ID, { fields: "username" });
        partes.push(`Instagram conectado como @${conta.username || "?"}.`);
      } catch (e) {
        partes.push(`Instagram NÃO respondeu: ${redact(e.message)}`);
      }
      await diagnosticoInstagram();
      await diagnosticoRegras();
    } else partes.push("IG_ACCESS_TOKEN ou IG_USER_ID não configurado.");
    partes.push("Nenhum post foi alterado ou publicado.");
    const msg = partes.join(" ");
    log("Resultado do teste registrado no app e no Telegram.");
    await alerta(db, "aviso", msg);
    await telegram(`🧪 ${msg}`);
    return;
  }

  if (!IG_TOKEN || !IG_USER_ID) throw new Error("IG_ACCESS_TOKEN ou IG_USER_ID não está configurado.");

  if (POST_ID) {
    // Aprova e publica só esse post, mesmo fora do horário (pendente, aprovado ou com erro).
    const ref = db.collection("contentPosts").doc(POST_ID);
    const ok = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) return "não existe";
      const st = s.get("status") || "pendente";
      if (!["pendente", "aprovado", "erro"].includes(st)) return `está em "${st}"`;
      tx.update(ref, { status: "aprovado", aprovadoEm: FieldValue.serverTimestamp(), aprovadoPor: "publicação manual (GitHub)", updatedAt: FieldValue.serverTimestamp() });
      return "ok";
    });
    if (ok !== "ok") throw new Error(`Post ${POST_ID} ${ok}; nada publicado.`);
    log(`Publicação manual do post ${POST_ID}.`);
    const r = await processar(db, { id: POST_ID });
    log(`Fim: ${r}.`);
    return;
  }
  const fila = vencidos.slice(0, MAX_POR_RODADA);
  if (vencidos.length > fila.length) log(`Limite por rodada: ${fila.length} agora, o resto na próxima.`);
  const r = { postado: 0, erro: 0, pulado: 0 };
  for (const p of fila) {
    try {
      r[await processar(db, p)]++;
    } catch (e) {
      // Falha antes de travar (ex.: transação): não para a fila.
      r.erro++;
      warn(`✗ ${p.id}: erro ao processar (${redact(e.code || e.name || "erro")}).`);
    }
  }
  log(`Fim: ${r.postado} publicados · ${r.erro} com erro · ${r.pulado} pulados.`);
}

main().catch(async (e) => {
  console.error(redact(`Falha geral do publicador: ${e.message || e}`));
  await telegram(`🚨 O publicador do Instagram falhou antes de terminar: ${redact(e.message || e).slice(0, 300)}`);
  process.exit(1);
});
