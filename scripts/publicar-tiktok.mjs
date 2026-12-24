// Publicador do TikTok da Landora, pelo Buffer. Separado do publicador do Instagram.
//
// Roda no GitHub Actions (.github/workflows/publicar-tiktok.yml). A cada rodada:
//   1. "cancelar"       → apaga o post da fila do Buffer e devolve para rascunho;
//   2. "enviado_buffer" → depois do horário, pergunta ao Buffer se saiu → "publicado" ou "erro";
//   3. "agendado"       → até 24 h antes do horário, manda o vídeo e agenda no Buffer → "enviado_buffer".
// Quem publica na hora marcada é o Buffer, então atraso do GitHub não atrasa o post.
// Só mexe dentro do campo "tiktok" do post: nunca toca em status, data ou mídia do Instagram.
//
// MODO TESTE é o padrão: só leitura no Firestore e no Buffer. Para enviar de verdade é preciso
// ENVIAR=true E TIKTOK_BUFFER_ATIVO=true.
//
// NUNCA DUPLICAR: o post é travado como "enviando" antes do envio. Se a resposta do Buffer se perder
// no meio, vira "erro" pedindo para conferir no Buffer. Não é reenviado sozinho.
//
// O plano grátis do Buffer dá poucas chamadas por mês (cerca de 1.000 por canal), por isso o script só
// chama o Buffer quando há trabalho.
//
// O REPOSITÓRIO É PÚBLICO: o log mostra só ids, contagens e códigos. Nada de chave, legenda, título,
// nome de canal, e-mail ou mensagem vinda do Buffer.
import { pathToFileURL } from "node:url";
import { fullCaption, onTikTok, videoOf } from "../landora-app/src/lib/tiktok.js";

const TZ = "America/Sao_Paulo";
const MIN = 60e3;
const HORA = 60 * MIN;
const JANELA_ENVIO = 24 * HORA; // com quanta antecedência entra na fila do Buffer
const FOLGA = 5 * MIN; // o Buffer precisa de um horário no futuro
const ATRASO_MAX = 2 * HORA; // passou disso, não publica fora de hora: vira erro
const CONFERIR_APOS = 5 * MIN; // depois do horário, espera antes de perguntar se saiu
const DEMORA = 6 * HORA; // ainda não saiu: avisa uma vez e passa a conferir de 6 em 6 h
const TRAVADO = 45 * MIN;
const MAX_POR_RODADA = 5; // o Buffer grátis guarda até 10 posts na fila
const MAX_TENTATIVAS = 3;
const LEGENDA_MAX = 2200;

// "AAAA-MM-DDTHH:mm" de Brasília → milissegundos. O Brasil não tem horário de verão desde 2019.
export function msDeBrasilia(v) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v || "") ? Date.parse(`${v}:00-03:00`) : NaN;
}
const horaSP = (ms) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, dateStyle: "short", timeStyle: "short" }).format(new Date(ms));
const horaCurta = (ms) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
const tituloDe = (p) => String(p.title || p.tiktok?.legenda || "Vídeo sem título").split("\n")[0].slice(0, 80);

// ------------------------------------------------------------------ Buffer
// tipo: "config" (chave, permissão, canal), "temporario" (tentar depois), "recusado" (conteúdo),
//       "incerto" (pode ter sido criado), "sumiu" (não existe mais no Buffer)
export class BufferErro extends Error {
  constructor(tipo, codigo, msg) {
    super(msg);
    this.tipo = tipo;
    this.codigo = codigo;
  }
}
const Q = {
  orgs: "query { account { organizations { id } } }",
  canais: "query($i: ChannelsInput!) { channels(input: $i) { id service isDisconnected isLocked isQueuePaused } }",
  asset: "query($i: AssetsInput!) { assets(input: $i) { edges { node { id status type } } } }",
  post: "query($i: PostInput!) { post(input: $i) { id status dueAt sentAt externalLink channelId error { message } } }",
  criar: "mutation($i: CreatePostInput!) { createPost(input: $i) { __typename ... on PostActionSuccess { post { id status dueAt } } ... on MutationError { message } } }",
  apagar: "mutation($i: DeletePostInput!) { deletePost(input: $i) { __typename ... on DeletePostSuccess { id } ... on MutationError { message } } }",
  esquema: '{ entrada: __type(name: "CreatePostInput") { inputFields { name } } video: __type(name: "VideoAssetInput") { inputFields { name } } status: __type(name: "PostStatus") { enumValues { name } } modo: __type(name: "ShareMode") { enumValues { name } } apagar: __type(name: "DeletePostPayload") { possibleTypes { name } } }',
};

export function criarBuffer({ chave, canalId = "", somenteLeitura = true, fetchFn = fetch, esperar = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let chamadas = 0;
  async function http(url, init, incerto) {
    chamadas++;
    let res;
    try {
      res = await fetchFn(url, { ...init, headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json", ...init.headers }, signal: AbortSignal.timeout(90000) });
    } catch (e) {
      throw new BufferErro(incerto ? "incerto" : "temporario", e.name || "rede", "Sem resposta do Buffer.");
    }
    const j = await res.json().catch(() => null);
    if (res.status === 429) throw new BufferErro("temporario", "429", "Limite de chamadas do Buffer atingido.");
    if (res.status === 401 || res.status === 403) throw new BufferErro("config", String(res.status), "O Buffer recusou a chave ou ela não tem a permissão necessária.");
    if (res.status >= 500) throw new BufferErro(incerto ? "incerto" : "temporario", String(res.status), "O Buffer está com problema no momento.");
    return { status: res.status, j };
  }
  async function gql(query, variables, { mutacao = false } = {}) {
    if (mutacao && somenteLeitura) throw new BufferErro("config", "teste", "Modo teste: nada é alterado no Buffer.");
    const { status, j } = await http("https://api.buffer.com", { method: "POST", body: JSON.stringify({ query, variables }) }, mutacao);
    const e = j?.errors?.[0];
    if (e) {
      const c = e.extensions?.code || "GRAPHQL";
      if (c === "NOT_FOUND") throw new BufferErro("sumiu", c, "O post não existe mais no Buffer.");
      if (c === "UNAUTHORIZED" || c === "FORBIDDEN") throw new BufferErro("config", c, "O Buffer recusou a chave ou ela não tem a permissão necessária.");
      if (c === "RATE_LIMIT_EXCEEDED") throw new BufferErro("temporario", c, "Limite de chamadas do Buffer atingido.");
      if (c === "GRAPHQL_VALIDATION_FAILED" || c === "BAD_USER_INPUT" || c === "GRAPHQL_PARSE_FAILED") throw new BufferErro("config", c, "O formato da API do Buffer mudou.");
      throw new BufferErro(mutacao ? "incerto" : "temporario", c, "O Buffer devolveu um erro interno.");
    }
    if (status >= 400 || !j?.data) throw new BufferErro(mutacao ? "incerto" : "temporario", String(status), "Resposta inesperada do Buffer.");
    return j.data;
  }

  return {
    get chamadas() {
      return chamadas;
    },
    // Acha o canal do TikTok. Com mais de um, exige a variável BUFFER_TIKTOK_CHANNEL_ID.
    async canal() {
      const orgs = (await gql(Q.orgs)).account?.organizations || [];
      const achados = [];
      for (const o of orgs) for (const c of (await gql(Q.canais, { i: { organizationId: o.id } })).channels || []) if (c.service === "tiktok") achados.push({ ...c, organizationId: o.id });
      const c = canalId ? achados.find((x) => x.id === canalId) : achados[0];
      if (!c) throw new BufferErro("config", "sem-canal", "Nenhum canal do TikTok foi encontrado no Buffer.");
      if (!canalId && achados.length > 1) throw new BufferErro("config", "varios-canais", "Há mais de um TikTok no Buffer. Defina BUFFER_TIKTOK_CHANNEL_ID.");
      if (c.isDisconnected) throw new BufferErro("config", "desconectado", "O TikTok está desconectado do Buffer. Reconecte o canal lá.");
      if (c.isLocked) throw new BufferErro("config", "bloqueado", "O canal do TikTok está bloqueado no Buffer.");
      return c;
    },
    esquema: () => gql(Q.esquema),
    // Só confere a permissão assets:read com um id que não existe.
    lerAssets: (organizationId) => gql(Q.asset, { i: { organizationId, ids: ["000000000000000000000000"] } }),
    // O Buffer baixa o vídeo do Cloudinary e guarda. Devolve o id do arquivo.
    async subirVideo(url, nome, organizationId) {
      if (somenteLeitura) throw new BufferErro("config", "teste", "Modo teste: nada é enviado.");
      const { status, j } = await http("https://uploads.buffer.com/uploads/url", {
        method: "POST",
        headers: { Prefer: "wait=60" },
        body: JSON.stringify({ url, metadata: { filename: nome, organizationId } }),
      });
      if (![200, 201, 202].includes(status) || !j?.id) throw new BufferErro("recusado", String(status), `O Buffer não conseguiu baixar o vídeo.${j?.error && typeof j.error === "string" ? " " + j.error : ""}`);
      let st = j.status;
      for (let espera = 5000; st !== "ready"; espera = Math.min(espera * 2, 60000)) {
        if (st === "failed") throw new BufferErro("recusado", "arquivo", "O Buffer não conseguiu ler o vídeo.");
        if (espera >= 60000) throw new BufferErro("temporario", "processando", "O Buffer demorou para processar o vídeo.");
        await esperar(espera);
        st = (await gql(Q.asset, { i: { organizationId, ids: [j.id] } })).assets?.edges?.[0]?.node?.status;
      }
      return j.id;
    },
    async criar({ canal, texto, assetId, capaMs, quando }) {
      const r = (await gql(
        Q.criar,
        {
          i: {
            channelId: canal,
            text: texto,
            schedulingType: "automatic",
            mode: "customScheduled",
            dueAt: new Date(quando).toISOString(),
            needsApproval: false,
            assets: [{ video: { id: assetId, ...(Number.isInteger(capaMs) ? { metadata: { thumbnailOffset: capaMs } } : {}) } }],
          },
        },
        { mutacao: true }
      )).createPost;
      if (r?.post?.id) return r.post;
      if (r?.__typename === "UnexpectedError" || !r?.message) throw new BufferErro("incerto", r?.__typename || "vazio", "O Buffer não confirmou o agendamento.");
      if (r.__typename === "LimitReachedError") throw new BufferErro("recusado", r.__typename, `Limite do plano do Buffer: ${r.message}`);
      throw new BufferErro(r.__typename === "UnauthorizedError" ? "config" : "recusado", r.__typename, `O Buffer recusou: ${r.message}`);
    },
    async ver(id) {
      const p = (await gql(Q.post, { i: { id } })).post;
      if (!p) throw new BufferErro("sumiu", "NOT_FOUND", "O post não existe mais no Buffer.");
      return p;
    },
    async apagar(id) {
      const r = (await gql(Q.apagar, { i: { id } }, { mutacao: true })).deletePost;
      if (r?.__typename !== "DeletePostSuccess") throw new BufferErro("temporario", r?.__typename || "vazio", "O Buffer não confirmou a remoção.");
    },
  };
}

// ------------------------------------------------------------------ fila
const linkOk = (u) => (/^https:\/\/([\w-]+\.)*tiktok\.com\//.test(u || "") ? u : null);
const ms = (t) => t?.toMillis?.() ?? 0;

// O que impede o envio ("" = pode). Refaz as checagens do app: o robô não confia só na tela.
export function impedimento(post, agora) {
  const t = post.tiktok || {};
  const quando = msDeBrasilia(t.agendadoPara);
  const video = videoOf(post);
  if (Number.isNaN(quando)) return "Sem data e hora válidas.";
  if (!/^https:\/\/res\.cloudinary\.com\/\S+\.(mp4|mov|m4v|webm)(\?\S*)?$/i.test(video)) return "O vídeo não tem um link válido do Cloudinary.";
  if (!t.videoAprovado || t.videoAprovado !== video) return "O vídeo mudou depois da aprovação. Aprove de novo.";
  if (fullCaption(t.legenda, t.hashtags).length > LEGENDA_MAX) return "Legenda longa demais.";
  if (agora - quando > ATRASO_MAX) return "Passou da hora marcada antes do envio. Escolha outra data e aprove de novo.";
  return "";
}

export async function rodar({ db, buffer, enviar, postId = "", agora = () => Date.now(), avisar, FV, log = console.log }) {
  const r = { enviados: 0, publicados: 0, cancelados: 0, erros: 0 };
  const col = db.collection("contentPosts");
  const snap = await col.where("tiktok.status", "in", ["agendado", "enviando", "enviado_buffer", "cancelar"]).get();
  const posts = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => onTikTok(p) && (!postId || p.id === postId));
  const de = (s) => posts.filter((p) => p.tiktok.status === s);
  log(`Fila: ${de("agendado").length} agendados · ${de("enviado_buffer").length} no Buffer · ${de("cancelar").length} para cancelar · ${de("enviando").length} em envio`);

  // Muda o post só se ele ainda estiver no status esperado (alguém pode ter mexido no app).
  const mudar = (id, esperado, campos) =>
    db.runTransaction(async (tx) => {
      const s = await tx.get(col.doc(id));
      if (!s.exists || s.data().tiktok?.status !== esperado) return null;
      const novo = typeof campos === "function" ? campos({ id, ...s.data() }) : campos;
      if (!novo) return null;
      tx.update(col.doc(id), { ...Object.fromEntries(Object.entries(novo).map(([k, v]) => ["tiktok." + k, v])), updatedAt: FV.serverTimestamp() });
      return { id, ...s.data() };
    });
  const falhou = async (p, esperado, msg) => {
    r.erros++;
    log(`✗ ${p.id}: erro`);
    if (enviar && (await mudar(p.id, esperado, { status: "erro", erroMsg: msg.slice(0, 400), enviandoDesde: null }))) await avisar("erro", `TikTok: ${msg}`, p);
  };

  // Travado no meio do envio: não dá para saber se entrou na fila do Buffer. Não reenvia.
  for (const p of de("enviando")) {
    const desde = ms(p.tiktok.enviandoDesde);
    if (desde && agora() - desde > TRAVADO) await falhou(p, "enviando", "O envio parou no meio. Confira a fila do Buffer antes de aprovar de novo, para não duplicar.");
  }

  for (const p of de("cancelar")) {
    log(`- ${p.id}: cancelar`);
    if (!enviar) continue;
    const limpo = { status: "rascunho", bufferPostId: null, enviadoEm: null, enviandoDesde: null, aprovadoPor: "", aprovadoEm: null, videoAprovado: null, erroMsg: null };
    try {
      if (p.tiktok.bufferPostId) {
        const b = await buffer.ver(p.tiktok.bufferPostId);
        if (b.status === "sent" || b.status === "sending") {
          await mudar(p.id, "cancelar", { status: "enviado_buffer" });
          await avisar("aviso", "TikTok: não deu tempo de cancelar, o Buffer já estava publicando.", p);
          p.tiktok.status = "enviado_buffer";
          continue;
        }
        await buffer.apagar(p.tiktok.bufferPostId);
      }
      await mudar(p.id, "cancelar", limpo);
      r.cancelados++;
    } catch (e) {
      if (e.tipo === "sumiu") {
        await mudar(p.id, "cancelar", limpo);
        r.cancelados++;
        continue;
      }
      if (e.tipo === "config") throw e;
      r.erros++;
      log(`  não cancelou agora (${e.codigo || e.name}); tenta na próxima rodada`);
    }
  }

  for (const p of de("enviado_buffer")) {
    const quando = ms(p.tiktok.bufferPara) || msDeBrasilia(p.tiktok.agendadoPara);
    const atraso = agora() - quando;
    if (atraso < CONFERIR_APOS) continue;
    if (atraso > DEMORA && agora() - ms(p.tiktok.conferidoEm) < DEMORA) continue; // economiza chamadas
    try {
      const b = await buffer.ver(p.tiktok.bufferPostId);
      log(`- ${p.id}: Buffer diz "${/^[a-z_]+$/.test(b.status) ? b.status : "?"}"`);
      if (!enviar) continue;
      if (b.status === "sent") {
        const url = linkOk(b.externalLink);
        const feito = await mudar(p.id, "enviado_buffer", { status: "publicado", publicadoEm: new Date(b.sentAt || agora()), url, erroMsg: null });
        if (feito) {
          r.publicados++;
          await avisar("sucesso", "Publicado no TikTok.", p, url);
        }
      } else if (b.status === "error") {
        await falhou(p, "enviado_buffer", `O TikTok recusou o vídeo pelo Buffer.${b.error?.message ? " " + b.error.message : ""}`);
      } else {
        await mudar(p.id, "enviado_buffer", { conferidoEm: FV.serverTimestamp(), ...(atraso > DEMORA ? { avisoDemora: true } : {}) });
        if (atraso > DEMORA && !p.tiktok.avisoDemora) await avisar("aviso", "TikTok: passou da hora e o Buffer ainda não publicou. Confira no Buffer.", p);
      }
    } catch (e) {
      if (e.tipo === "sumiu") await falhou(p, "enviado_buffer", "O post foi apagado direto no Buffer e não foi publicado.");
      else if (e.tipo === "config") throw e;
      else log(`  não conferiu agora (${e.codigo || e.name})`);
    }
  }

  // Envio. Com post_id, aceita também o que está marcado para daqui a mais de 24 h (primeiro teste).
  const prontos = [];
  for (const p of de("agendado").sort((a, b) => String(a.tiktok.agendadoPara).localeCompare(String(b.tiktok.agendadoPara)))) {
    const quando = msDeBrasilia(p.tiktok.agendadoPara);
    if (!postId && quando - agora() > JANELA_ENVIO) {
      log(`- ${p.id}: ${horaSP(quando)} · ainda fora da janela de 24 h`);
      continue;
    }
    const motivo = impedimento(p, agora());
    if (motivo) {
      log(`- ${p.id}: não pode ser enviado`);
      await falhou(p, "agendado", motivo);
      continue;
    }
    log(`- ${p.id}: ${horaSP(quando)} · pronto para o Buffer`);
    prontos.push(p);
  }
  if (postId && !posts.length) throw new Error("O post_id informado não está agendado para o TikTok.");
  if (!enviar || !prontos.length) return r;

  const canal = await buffer.canal();
  for (const { id } of prontos.slice(0, MAX_POR_RODADA)) {
    // Confere tudo de novo com o post como está agora e trava.
    const p = await mudar(id, "agendado", (atual) => (onTikTok(atual) && !impedimento(atual, agora()) ? { status: "enviando", enviandoDesde: FV.serverTimestamp(), erroMsg: null } : null));
    if (!p) {
      log(`- ${id}: mudou no app, pulado`);
      continue;
    }
    const t = p.tiktok;
    try {
      const video = videoOf(p);
      const assetId = await buffer.subirVideo(video, `${id}.${video.split("?")[0].split(".").pop().toLowerCase()}`, canal.organizationId);
      const quando = Math.max(msDeBrasilia(t.agendadoPara), agora() + FOLGA);
      const b = await buffer.criar({ canal: canal.id, texto: fullCaption(t.legenda, t.hashtags), assetId, capaMs: t.capaMs, quando });
      // O post já está no Buffer: guarda o id primeiro no log, para dar para achar se a gravação falhar.
      log(`✓ ${id}: na fila do Buffer · bufferPostId=${b.id}`);
      await mudar(id, "enviando", { status: "enviado_buffer", bufferPostId: b.id, bufferPara: new Date(quando), enviadoEm: FV.serverTimestamp(), enviandoDesde: null, tentativasEnvio: 0, conferidoEm: null, avisoDemora: false });
      r.enviados++;
      await avisar("aviso", `TikTok: na fila do Buffer para ${horaCurta(quando)}.`, p);
    } catch (e) {
      const n = (t.tentativasEnvio || 0) + 1;
      if (e.tipo === "config" || (e.tipo === "temporario" && n < MAX_TENTATIVAS)) {
        // Nada foi criado: volta para a fila.
        await mudar(id, "enviando", { status: "agendado", enviandoDesde: null, ...(e.tipo === "config" ? {} : { tentativasEnvio: n }) });
        if (e.tipo === "config") throw e;
        r.erros++;
        log(`  ${id}: não enviado agora (${e.codigo}); tenta na próxima rodada`);
        continue;
      }
      log(`  código: ${e.codigo || e.name}`);
      const incerto = e.tipo === "incerto" || !e.tipo;
      await falhou(p, "enviando", incerto ? "O Buffer não confirmou o agendamento. Confira a fila do Buffer antes de aprovar de novo, para não duplicar." : e.message);
    }
  }
  return r;
}

// Modo teste: confere chave, canal, permissões e formato da API, sem alterar nada.
export async function conferir(buffer, log = console.log) {
  let ok = true;
  const passo = async (nome, fn) => {
    try {
      log(`  ${nome}: ${(await fn()) || "ok"}`);
    } catch (e) {
      ok = false;
      log(`  ${nome}: FALHOU (${e.codigo || e.name})`);
    }
  };
  let canal = null;
  await passo("chave e canal do TikTok", async () => {
    canal = await buffer.canal();
    return canal.isQueuePaused ? "ok, mas a fila está PAUSADA no Buffer" : "ok";
  });
  if (canal) await passo("permissão para ler arquivos (assets:read)", async () => void (await buffer.lerAssets(canal.organizationId)));
  await passo("formato da API", async () => {
    const e = await buffer.esquema();
    const faltam = [
      ...["channelId", "text", "schedulingType", "mode", "dueAt", "needsApproval", "assets"].filter((n) => !e.entrada?.inputFields?.some((f) => f.name === n)),
      ...["id", "metadata"].filter((n) => !e.video?.inputFields?.some((f) => f.name === n)),
      ...["sent", "sending", "error", "scheduled"].filter((n) => !e.status?.enumValues?.some((f) => f.name === n)),
      ...["customScheduled"].filter((n) => !e.modo?.enumValues?.some((f) => f.name === n)),
      ...["DeletePostSuccess"].filter((n) => !e.apagar?.possibleTypes?.some((f) => f.name === n)),
    ];
    if (faltam.length) throw Object.assign(new Error(), { codigo: "mudou: " + faltam.join(", ") });
  });
  log("  permissão de envio (assets:write e posts:write): só dá para confirmar no primeiro envio real");
  return ok;
}

// ------------------------------------------------------------------ principal
async function main() {
  const env = (k) => String(process.env[k] || "").trim();
  const ativo = env("TIKTOK_BUFFER_ATIVO") === "true";
  const enviar = env("ENVIAR") === "true" && ativo;
  const postId = env("POST_ID");
  if (postId && !/^[\w-]{1,128}$/.test(postId)) throw new Error("post_id inválido");
  if (!env("BUFFER_API_KEY")) throw new Error("BUFFER_API_KEY não configurado");
  let sa;
  try {
    sa = JSON.parse(env("FIREBASE_SERVICE_ACCOUNT"));
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT ausente ou inválido"); // nunca mostra o conteúdo
  }
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(sa) });
  const db = getFirestore();

  console.log(`TikTok pelo Buffer · ${enviar ? "ENVIO REAL" : "TESTE (nada é alterado)"} · ${horaSP(Date.now())}`);
  if (env("ENVIAR") === "true" && !ativo) console.log("Envio pedido, mas TIKTOK_BUFFER_ATIVO não é true: seguindo em modo teste.");

  const telegram = async (text) => {
    if (!env("TELEGRAM_BOT_TOKEN") || !env("TELEGRAM_CHAT_ID")) return;
    try {
      const res = await fetch(`https://api.telegram.org/bot${env("TELEGRAM_BOT_TOKEN")}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: env("TELEGRAM_CHAT_ID"), text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) console.warn(`Telegram respondeu HTTP ${res.status}.`);
    } catch (e) {
      console.warn(`Falha ao enviar no Telegram (${e.name}).`);
    }
  };
  // Um aviso que falha não pode atrapalhar o envio.
  const avisar = async (tipo, mensagem, post = null, link = null) => {
    if (!enviar) return;
    try {
      await db.collection("alertas_publicacao").add({ tipo, mensagem: mensagem.slice(0, 500), lido: false, criadoEm: FieldValue.serverTimestamp(), origem: "publicador-tiktok", ...(post ? { postId: post.id, postTitulo: tituloDe(post) } : {}) });
    } catch (e) {
      console.warn(`Falha ao gravar alerta (${e.code || e.name}).`);
    }
    await telegram(`${{ sucesso: "✅", erro: "❌" }[tipo] || "🎵"} ${mensagem}${post ? "\n" + tituloDe(post) : ""}${link ? "\n" + link : ""}`);
  };

  const buffer = criarBuffer({ chave: env("BUFFER_API_KEY"), canalId: env("BUFFER_TIKTOK_CHANNEL_ID"), somenteLeitura: !enviar });
  const estado = db.collection("settings").doc("tiktokBuffer");
  let ok = true;
  try {
    if (!enviar) ok = await conferir(buffer);
    const r = await rodar({ db, buffer, enviar, postId, avisar, FV: FieldValue });
    console.log(`Fim: ${r.enviados} enviados · ${r.publicados} publicados · ${r.cancelados} cancelados · ${r.erros} erros · ${buffer.chamadas} chamadas ao Buffer.`);
    // O app usa isto para saber se o envio automático está rodando.
    if (enviar && !postId) await estado.set({ ultimaRodada: FieldValue.serverTimestamp(), alertaDia: null }, { merge: true });
  } catch (e) {
    if (enviar) {
      const dia = horaSP(Date.now()).slice(0, 10);
      if ((await estado.get()).data()?.alertaDia !== dia) {
        await avisar("erro", `TikTok: ${e instanceof BufferErro ? e.message : "o publicador parou por um erro inesperado."} Nada foi enviado nesta rodada.`);
        await estado.set({ alertaDia: dia }, { merge: true }); // um aviso por dia
      }
    }
    throw e;
  }
  if (!ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Falha do publicador do TikTok (${e.codigo || e.code || (e instanceof BufferErro ? e.tipo : e.message)}).`);
    process.exit(1);
  });
}
