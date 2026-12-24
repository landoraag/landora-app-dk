// Coletor de métricas do TikTok da Landora, pelo Buffer. SOMENTE LEITURA no Buffer.
// Separado do publicador (publicar-tiktok) e do coletor do Instagram: não altera nenhum dos dois.
//   - grava em tk_metricas/{id do post no app}: último número e os retratos de 1, 7 e 30 dias;
//   - nunca altera contentPosts.
// São 2 ou 3 chamadas por rodada (uma busca traz todos os posts), para caber no limite do plano grátis.
//
// MODO TESTE é o padrão: não grava nada. Para gravar é preciso GRAVAR=true E METRICAS_ATIVO=true.
// REPOSITÓRIO PÚBLICO: o log mostra só ids, idades e quais métricas vieram. Nunca os valores.
import { pathToFileURL } from "node:url";

const HORA = 3600e3;
// Mesmas janelas do coletor do Instagram, para comparar as redes na mesma idade.
export const JANELAS = [
  { chave: "d1", de: 24, ate: 72 },
  { chave: "d7", de: 168, ate: 240 },
  { chave: "d30", de: 720, ate: 840 },
];
const NOMES = { views: "views", reactions: "likes", comments: "comments", shares: "shares", reach: "reach", averageTimeWatched: "tempoMedioS" };
const CONSULTAS = {
  orgs: "query { account { organizations { id } } }",
  canais: "query($i: ChannelsInput!) { channels(input: $i) { id service } }",
  posts: "query($i: PostsInput!) { posts(first: 50, input: $i) { edges { node { id sentAt externalLink metricsUpdatedAt metrics { type value } } } } }",
};

export function criarLeitor({ chave, fetchFn = fetch }) {
  let chamadas = 0;
  const ler = async (nome, variables) => {
    chamadas++;
    let res;
    try {
      res = await fetchFn("https://api.buffer.com", { method: "POST", headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" }, body: JSON.stringify({ query: CONSULTAS[nome], variables }), signal: AbortSignal.timeout(60000) });
    } catch (e) {
      throw Object.assign(new Error("sem resposta do Buffer"), { codigo: e.name });
    }
    const j = await res.json().catch(() => null);
    const erro = j?.errors?.[0];
    if (!res.ok || erro || !j?.data) {
      // só o código: a mensagem do Buffer pode trazer dados da conta
      const c = String(erro?.extensions?.code || res.status);
      throw Object.assign(new Error("o Buffer recusou a leitura"), { codigo: `${nome}/${/^[A-Z0-9_]{2,40}$/.test(c) ? c : "?"}` });
    }
    return j.data;
  };
  return {
    get chamadas() {
      return chamadas;
    },
    async posts(canalId) {
      const achados = [];
      for (const o of (await ler("orgs")).account?.organizations || []) for (const c of (await ler("canais", { i: { organizationId: o.id } })).channels || []) if (c.service === "tiktok" && (!canalId || c.id === canalId)) achados.push({ org: o.id, id: c.id });
      if (achados.length !== 1) throw Object.assign(new Error("canal do TikTok não identificado"), { codigo: `canais/${achados.length}` });
      const d = await ler("posts", { i: { organizationId: achados[0].org, sort: [{ field: "dueAt", direction: "desc" }], filter: { status: ["sent"], channelIds: [achados[0].id] } } });
      return (d.posts?.edges || []).map((e) => e.node);
    },
  };
}

// O Buffer devolve 0 quando a rede não informou o dado, e atualiza uma vez por dia. Um número tirado na
// hora do envio ainda não diz nada. Nesses casos é "sem dado" (null), nunca zero.
export function lerValores(no) {
  if (!no.metricsUpdatedAt || Date.parse(no.metricsUpdatedAt) - Date.parse(no.sentAt) < HORA) return null;
  const v = {};
  for (const m of no.metrics || []) if (NOMES[m.type] && Number.isFinite(m.value)) v[NOMES[m.type]] = m.value;
  if (!Object.keys(v).length) return null;
  for (const k of ["reach", "tempoMedioS"]) if (v[k] === 0) v[k] = null; // zero aqui só pode ser ausência
  if (v.views === 0 && ["likes", "comments", "shares", "reach"].some((k) => v[k] > 0)) v.views = null;
  return v;
}

export async function coletar({ db, leitor, canalId = "", gravar, carimbo = () => new Date(), log = console.log }) {
  const r = { posts: 0, comDado: 0, gravados: 0 };
  const snap = await db.collection("contentPosts").where("tiktok.status", "==", "publicado").get();
  const doApp = new Map(snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((p) => p.tiktok?.bufferPostId).map((p) => [p.tiktok.bufferPostId, p]));
  if (!doApp.size && gravar) {
    log("Nenhum post publicado pelo Buffer ainda.");
    return r;
  }
  for (const no of await leitor.posts(canalId)) {
    const post = doApp.get(no.id);
    r.posts++;
    const metricas = lerValores(no);
    const publicado = Date.parse(no.sentAt);
    const horas = no.metricsUpdatedAt ? (Date.parse(no.metricsUpdatedAt) - publicado) / HORA : null;
    log(`- ${post ? post.id : "fora do app"} · ${metricas ? `dados com ${Math.floor(horas)} h · veio: ${Object.keys(metricas).filter((k) => metricas[k] !== null).sort().join(", ")}` : "o Buffer ainda não tem métricas"}`);
    if (!metricas) continue;
    r.comDado++;
    if (!post || !gravar) continue;
    const ref = db.collection("tk_metricas").doc(post.id);
    const antes = (await ref.get()).data() || {};
    const janela = JANELAS.find((j) => horas >= j.de && horas < j.ate)?.chave;
    const janelas = { ...(antes.janelas || {}) };
    if (janela && !janelas[janela]) janelas[janela] = { ...metricas, idadeHoras: Math.round(horas) };
    await ref.set({ postId: post.id, bufferPostId: no.id, titulo: post.title || null, publicadoEm: new Date(publicado), url: /^https:\/\/([\w-]+\.)*tiktok\.com\//.test(no.externalLink || "") ? no.externalLink : null, metricas, idadeHoras: Math.round(horas), atualizadoEm: new Date(no.metricsUpdatedAt), janelas, coletadoEm: carimbo() });
    r.gravados++;
  }
  return r;
}

async function main() {
  const env = (k) => String(process.env[k] || "").trim();
  const gravar = env("GRAVAR") === "true" && env("METRICAS_ATIVO") === "true";
  if (!env("BUFFER_API_KEY")) throw new Error("BUFFER_API_KEY não configurado");
  let sa;
  try {
    sa = JSON.parse(env("FIREBASE_SERVICE_ACCOUNT"));
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT ausente ou inválido");
  }
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(sa) });
  console.log(`Métricas do TikTok · ${gravar ? "GRAVANDO" : "TESTE (nada é gravado)"}`);
  const leitor = criarLeitor({ chave: env("BUFFER_API_KEY") });
  const r = await coletar({ db: getFirestore(), leitor, canalId: env("BUFFER_TIKTOK_CHANNEL_ID"), gravar, carimbo: () => FieldValue.serverTimestamp() });
  console.log(`Fim: ${r.posts} posts · ${r.comDado} com métricas · ${r.gravados} gravados · ${leitor.chamadas} chamadas ao Buffer.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Falha do coletor do TikTok (${e.codigo || e.code || e.message}).`);
    process.exit(1);
  });
}
