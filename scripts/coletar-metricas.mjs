// Coletor de métricas do Instagram da Landora (@landora.ag). SOMENTE LEITURA na Meta.
//
// Roda no GitHub Actions (.github/workflows/coletar-metricas.yml), separado do publicador.
//   - posts: coleta em D+1, D+7 e D+30 → ig_metricas/{igMediaId}_{d1|d7|d30}
//   - conta: retrato diário → ig_conta_diaria/{AAAA-MM-DD}
// Nunca altera contentPosts, nunca publica e nunca mexe em anúncio: a única função que fala
// com a Meta (igGet) só faz GET, e só nos caminhos da lista abaixo.
//
// MODO TESTE é o padrão: não grava nada. Para gravar é preciso GRAVAR=true E METRICAS_ATIVO=true.
//
// O REPOSITÓRIO É PÚBLICO: o log mostra só ids, idades e quais métricas responderam. Os VALORES
// das métricas nunca vão para o log.
import { pathToFileURL } from "node:url";

const TZ = "America/Sao_Paulo";
const HORA = 3600e3;
const DIA = 24 * HORA;

// Janela de cada coleta, em horas desde a publicação. A Meta pode atrasar dados em até 48 h,
// então D+1 é provisório. Fora da janela não coleta: um número tardio não seria comparável.
export const JANELAS = [
  { chave: "d1", de: 24, ate: 72 },
  { chave: "d7", de: 168, ate: 240 },
  { chave: "d30", de: 720, ate: 840 },
];
const COMUNS = ["reach", "views", "likes", "comments", "saved", "shares", "reposts", "total_interactions"];
export const METRICAS = {
  REELS: [...COMUNS, "ig_reels_avg_watch_time", "ig_reels_video_view_total_time", "reels_skip_rate"],
  FEED: [...COMUNS, "profile_visits", "follows", "profile_activity"],
};
export const METRICAS_CONTA = ["reach", "views", "accounts_engaged", "total_interactions", "profile_links_taps", "follows_and_unfollows"];

export function janelaDe(horas) {
  return JANELAS.find((j) => horas >= j.de && horas < j.ate)?.chave || null;
}
export function diaSP(ms) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
}
// Dado ausente vira null, nunca zero.
export function valorDe(resp) {
  const m = resp?.data?.[0];
  if (!m) return null;
  if (m.total_value) {
    const quebras = m.total_value.breakdowns?.[0]?.results;
    if (quebras?.length) return Object.fromEntries(quebras.map((r) => [r.dimension_values.join("_").toLowerCase(), r.value]));
    return m.total_value.value ?? null;
  }
  return m.values?.[0]?.value ?? null;
}

// ------------------------------------------------------------------ Meta (só GET)
const CAMINHOS = [/^\d+$/, /^\d+\/media$/, /^\d+\/insights$/];
export function criarCliente({ token, versao = "v23.0", host = "graph.facebook.com", fetchFn = fetch }) {
  return async function igGet(caminho, params = {}) {
    if (!CAMINHOS.some((r) => r.test(caminho))) throw new Error("caminho não permitido no coletor");
    const url = new URL(`https://${host}/${versao}/${caminho}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetchFn(url, { method: "GET", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
    } catch (e) {
      throw Object.assign(new Error("sem conexão com a Meta"), { codigo: e.name });
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) {
      // só códigos: a mensagem da Meta pode trazer dados da conta
      const c = j.error?.code ?? res.status;
      throw Object.assign(new Error("a Meta recusou a leitura"), { codigo: j.error?.error_subcode ? `${c}/${j.error.error_subcode}` : String(c) });
    }
    return j;
  };
}

// Uma métrica por vez: se a Meta recusar uma, as outras continuam valendo.
async function lerMetricas(igGet, id, nomes, extra = {}) {
  const valores = {};
  const falhas = {};
  await Promise.all(
    nomes.map(async (metric) => {
      try {
        valores[metric] = valorDe(await igGet(`${id}/insights`, { metric, ...(typeof extra === "function" ? extra(metric) : extra) }));
      } catch (e) {
        valores[metric] = null;
        falhas[metric] = e.codigo || "?";
      }
    })
  );
  return { valores, falhas };
}
function resumoDisponibilidade({ valores, falhas }) {
  const ok = Object.keys(valores).filter((k) => valores[k] !== null);
  const vazias = Object.keys(valores).filter((k) => valores[k] === null && !falhas[k]);
  const erros = Object.entries(falhas).map(([k, c]) => `${k}(${c})`);
  return `ok: ${ok.sort().join(", ") || "-"} | sem dado: ${vazias.sort().join(", ") || "-"} | recusadas: ${erros.sort().join(", ") || "-"}`;
}

// Duração do vídeo (segundos) lida do cabeçalho do MP4 no Cloudinary, sem baixar o arquivo todo.
export async function duracaoMp4(url, fetchFn = fetch) {
  if (!/^https:\/\/res\.cloudinary\.com\//.test(url || "")) return null;
  const trecho = async (a, b) => {
    const r = await fetchFn(url, { headers: { Range: `bytes=${a}-${b}` }, signal: AbortSignal.timeout(20000) });
    if (r.status !== 206) {
      await r.body?.cancel?.();
      return null;
    }
    return Buffer.from(await r.arrayBuffer());
  };
  try {
    let pos = 0;
    for (let i = 0; i < 20; i++) {
      const h = await trecho(pos, pos + 15);
      if (!h || h.length < 8) return null;
      let tam = h.readUInt32BE(0);
      if (tam === 1 && h.length >= 16) tam = Number(h.readBigUInt64BE(8));
      if (h.toString("latin1", 4, 8) === "moov") {
        const b = await trecho(pos, pos + Math.min(tam, 65536) - 1);
        const k = b ? b.indexOf("mvhd") : -1;
        if (k < 0) return null;
        const v1 = b[k + 4] === 1;
        const escala = b.readUInt32BE(k + (v1 ? 24 : 16));
        const dur = v1 ? Number(b.readBigUInt64BE(k + 28)) : b.readUInt32BE(k + 20);
        return escala ? Math.round((dur / escala) * 100) / 100 : null;
      }
      if (tam < 8) return null;
      pos += tam;
    }
  } catch {
    /* sem duração: a retenção média fica indisponível */
  }
  return null;
}

// ------------------------------------------------------------------ coleta
export async function coletar({ db, igGet, igUserId, gravar, agora = Date.now(), log = console.log, carimbo = () => new Date(), fetchFn = fetch }) {
  const r = { posts: 0, coletados: 0, jaColetados: 0, erros: 0 };

  // Todos os posts da conta, inclusive os feitos à mão. 35 dias cobrem a janela do D+30.
  const lista = await igGet(`${igUserId}/media`, { fields: "id,timestamp,media_type,media_product_type", limit: 100 });
  const recentes = (lista.data || []).filter((m) => agora - Date.parse(m.timestamp) < 35 * DIA);
  r.posts = recentes.length;

  // Liga cada mídia ao post planejado no app (só leitura em contentPosts).
  const snap = await db.collection("contentPosts").where("status", "==", "postado").get();
  const porMidia = new Map(snap.docs.filter((d) => d.get("igMediaId")).map((d) => [String(d.get("igMediaId")), { id: d.id, ...d.data() }]));
  log(`Posts recentes na conta: ${recentes.length} · ligados ao app: ${recentes.filter((m) => porMidia.has(m.id)).length}`);

  for (const m of recentes) {
    const horas = (agora - Date.parse(m.timestamp)) / HORA;
    const janela = janelaDe(horas);
    const produto = m.media_product_type === "REELS" ? "REELS" : "FEED";
    // No teste, lê mesmo fora da janela, só para conferir quais métricas respondem.
    if (!janela && gravar) continue;
    try {
      const ref = janela ? db.collection("ig_metricas").doc(`${m.id}_${janela}`) : null;
      if (ref && gravar && (await ref.get()).exists) {
        r.jaColetados++;
        continue;
      }
      const lidas = await lerMetricas(igGet, m.id, METRICAS[produto]);
      const post = porMidia.get(m.id);
      const video = produto === "REELS" ? (post?.media || []).find((x) => x?.type === "video") : null;
      const duracaoS = video ? await duracaoMp4(video.url, fetchFn) : null;
      log(`- ${m.id} · ${produto}${m.media_type === "CAROUSEL_ALBUM" ? " (carrossel)" : ""} · ${Math.floor(horas)} h · janela: ${janela || "nenhuma"} · duração: ${produto === "REELS" ? (duracaoS ? "ok" : "sem dado") : "não se aplica"}`);
      log(`    ${resumoDisponibilidade(lidas)}`);
      // Sem alcance não há como calcular taxa: não grava e tenta de novo na próxima rodada.
      if (lidas.valores.reach === null) {
        log("    alcance ainda indisponível; tenta de novo na próxima rodada");
        if (lidas.falhas.reach) r.erros++;
        continue;
      }
      if (!gravar) continue;
      await ref.create({
        igMediaId: m.id,
        postId: post?.id || null,
        titulo: post?.title || null,
        origem: post ? "app" : "manual",
        formato: m.media_type === "CAROUSEL_ALBUM" ? "carrossel" : produto === "REELS" ? "reels" : "post",
        publicadoEm: new Date(m.timestamp),
        janela,
        idadeHoras: Math.round(horas),
        provisorio: janela === "d1",
        duracaoS,
        metricas: lidas.valores,
        recusadas: lidas.falhas,
        coletadoEm: carimbo(),
      });
      r.coletados++;
    } catch (e) {
      r.erros++;
      log(`    erro ao coletar (${e.codigo || e.code || e.name})`);
    }
  }

  // Conta: seguidores de hoje + insights de anteontem (já fora do atraso de 48 h da Meta).
  try {
    const conta = await igGet(igUserId, { fields: "followers_count,media_count" });
    const alvo = diaSP(agora - 3 * DIA);
    const inicio = Date.parse(`${alvo}T00:00:00-03:00`) / 1000;
    const lidas = await lerMetricas(igGet, igUserId, METRICAS_CONTA, (metric) => ({
      period: "day",
      metric_type: "total_value",
      since: inicio,
      until: inicio + 86400,
      ...(["reach", "follows_and_unfollows"].includes(metric) ? { breakdown: "follow_type" } : {}),
    }));
    log(`Conta · seguidores: ${conta.followers_count === undefined ? "sem dado" : "ok"} · insights do dia ${alvo}`);
    log(`    ${resumoDisponibilidade(lidas)}`);
    if (gravar) {
      await db.collection("ig_conta_diaria").doc(diaSP(agora)).set({ data: diaSP(agora), seguidores: conta.followers_count ?? null, publicacoes: conta.media_count ?? null, coletadoEm: carimbo() }, { merge: true });
      await db.collection("ig_conta_diaria").doc(alvo).set({ data: alvo, metricas: lidas.valores, recusadas: lidas.falhas, insightsColetadosEm: carimbo() }, { merge: true });
    }
  } catch (e) {
    r.erros++;
    log(`Conta · erro ao coletar (${e.codigo || e.code || e.name})`);
  }
  return r;
}

async function main() {
  const sim = (v) => String(v || "").trim() === "true";
  const gravar = sim(process.env.GRAVAR) && sim(process.env.METRICAS_ATIVO);
  const token = (process.env.IG_ACCESS_TOKEN || "").trim();
  const igUserId = (process.env.IG_USER_ID || "").trim();
  if (!token || !igUserId) throw new Error("IG_ACCESS_TOKEN ou IG_USER_ID não configurado");
  let sa;
  try {
    sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "");
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT ausente ou inválido"); // nunca mostra o conteúdo
  }
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(sa) });

  console.log(`Coletor de métricas · ${gravar ? "GRAVANDO no Firestore" : "TESTE (nada é gravado)"} · ${diaSP(Date.now())}`);
  if (sim(process.env.GRAVAR) && !gravar) console.log("Gravação pedida, mas METRICAS_ATIVO não é true: seguindo em modo teste.");
  const host = token.startsWith("EAA") ? "graph.facebook.com" : "graph.instagram.com";
  const igGet = criarCliente({ token, host, versao: (process.env.IG_API_VERSION || "v23.0").trim() });
  const r = await coletar({ db: getFirestore(), igGet, igUserId, gravar, carimbo: () => FieldValue.serverTimestamp() });
  console.log(`Fim: ${r.posts} posts recentes · ${r.coletados} gravados · ${r.jaColetados} já coletados · ${r.erros} erros.`);
  if (r.erros) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Falha geral do coletor (${e.codigo || e.code || e.message}).`);
    process.exit(1);
  });
}
