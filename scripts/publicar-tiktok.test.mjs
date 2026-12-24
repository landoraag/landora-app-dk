// Sem segredos e sem rede: Firestore e Buffer simulados.
import test from "node:test";
import assert from "node:assert/strict";
import { conferir, criarBuffer, impedimento, msDeBrasilia, rodar } from "./publicar-tiktok.mjs";

const AGORA = Date.parse("2026-12-24T12:00:00-03:00");
const V = "https://res.cloudinary.com/x/video/upload/v1/a.mp4";
const FV = { serverTimestamp: () => ({ toMillis: () => AGORA }) };
const ha = (h) => ({ toMillis: () => AGORA - h * 3600e3 });
const post = (tiktok = {}, raiz = {}) => ({
  title: "Titulo secreto",
  plataformas: ["tiktok"],
  media: [{ type: "video", url: V }],
  tiktok: { status: "agendado", legenda: "Legenda secreta", hashtags: ["site"], agendadoPara: "2026-12-24T18:30", videoAprovado: V, capaMs: 1500, ...tiktok },
  ...raiz,
});

function fakeDb(posts) {
  const ref = (id) => ({ id });
  const snap = (id) => ({ id, exists: !!posts[id], data: () => structuredClone2(posts[id]) });
  const structuredClone2 = (p) => p && { ...p, tiktok: p.tiktok && { ...p.tiktok } };
  return {
    collection: () => ({
      doc: ref,
      where: (f, op, v) => ({ get: async () => ({ docs: Object.keys(posts).filter((id) => v.includes(posts[id].tiktok?.status)).map(snap) }) }),
    }),
    runTransaction: (fn) =>
      fn({
        get: async (r) => snap(r.id),
        update: (r, u) => {
          for (const [k, x] of Object.entries(u)) {
            if (k.startsWith("tiktok.")) posts[r.id].tiktok[k.slice(7)] = x;
            else if (k === "updatedAt") posts[r.id].updatedAt = x;
            else throw new Error("mexeu fora do tiktok: " + k);
          }
        },
      }),
  };
}

function fakeBuffer({ upload, criar, ver, apagar, canais, orgs } = {}) {
  const pedidos = [];
  const resp = (status, j) => ({ status, json: async () => j });
  const fetchFn = async (url, init) => {
    const b = JSON.parse(init.body);
    pedidos.push({ url, b, init });
    if (url.includes("uploads")) return upload ? upload(b) : resp(200, { id: "as1", status: "ready" });
    const q = b.query;
    if (q.includes("organizations")) return orgs ? orgs() : resp(200, { data: { account: { organizations: [{ id: "o1" }] } } });
    if (q.includes("channels(")) return resp(200, { data: { channels: canais || [{ id: "ig", service: "instagram" }, { id: "tk", service: "tiktok" }] } });
    if (q.includes("createPost(")) return criar ? criar(b.variables.i) : resp(200, { data: { createPost: { __typename: "PostActionSuccess", post: { id: "b1", status: "scheduled" } } } });
    if (q.includes("deletePost(")) return apagar ? apagar() : resp(200, { data: { deletePost: { __typename: "DeletePostSuccess", id: "b1" } } });
    if (q.includes("post(input")) return ver ? ver() : resp(200, { data: { post: { id: "b1", status: "scheduled" } } });
    if (q.includes("assets(")) return resp(200, { data: { assets: { edges: [{ node: { id: "as1", status: "ready" } }] } } });
    throw new Error("consulta inesperada");
  };
  return { pedidos, resp, fetchFn, criou: () => pedidos.filter((p) => p.b.query?.includes("createPost(")) };
}

async function roda(posts, opcoes = {}, extra = {}) {
  const f = fakeBuffer(opcoes);
  const linhas = [];
  const avisos = [];
  const enviar = extra.enviar ?? true;
  const buffer = criarBuffer({ chave: "CHAVESECRETA", somenteLeitura: !enviar, fetchFn: f.fetchFn, esperar: async () => {}, canalId: extra.canalId });
  let r, erro;
  try {
    r = await rodar({ db: fakeDb(posts), buffer, enviar, postId: extra.postId, agora: () => AGORA, FV, avisar: async (tipo, m) => avisos.push([tipo, m]), log: (l) => linhas.push(l) });
  } catch (e) {
    erro = e;
  }
  return { r, erro, f, avisos, log: linhas.join("\n") };
}
const r = (status, j) => ({ status, json: async () => j });

test("horário de Brasília vira UTC", () => {
  assert.equal(new Date(msDeBrasilia("2026-12-24T18:30")).toISOString(), "2026-12-24T21:30:00.000Z");
  assert.ok(Number.isNaN(msDeBrasilia("")));
});

test("envia vídeo, legenda, hashtags, capa e hora certas", async () => {
  const posts = { a: post() };
  const x = await roda(posts);
  const i = x.f.criou()[0].b.variables.i;
  assert.deepEqual(i, { channelId: "tk", text: "Legenda secreta\n\n#site", schedulingType: "automatic", mode: "customScheduled", dueAt: "2026-12-24T21:30:00.000Z", needsApproval: false, assets: [{ video: { id: "as1", metadata: { thumbnailOffset: 1500 } } }] });
  assert.equal(x.f.pedidos.find((p) => p.url.includes("uploads")).b.url, V);
  assert.equal(posts.a.tiktok.status, "enviado_buffer");
  assert.equal(posts.a.tiktok.bufferPostId, "b1");
  assert.ok(!/secret/i.test(x.log), "log sem conteúdo nem chave");
});

test("rodar de novo não duplica", async () => {
  const posts = { a: post() };
  await roda(posts);
  assert.equal((await roda(posts)).f.criou().length, 0);
});

test("modo teste não altera nada e não chama nenhuma mutation nem upload", async () => {
  const posts = { a: post(), b: post({ status: "cancelar", bufferPostId: "b1" }), c: post({ agendadoPara: "2026-12-20T10:00" }), d: post({ status: "enviado_buffer", bufferPostId: "b1", agendadoPara: "2026-12-24T10:00" }) };
  const antes = JSON.stringify(posts);
  const x = await roda(posts, {}, { enviar: false });
  assert.equal(JSON.stringify(posts), antes);
  assert.ok(x.f.pedidos.every((p) => !p.url.includes("uploads") && !p.b.query.startsWith("mutation")));
  assert.equal(x.avisos.length, 0);
});

test("não envia: Instagram, aprovado sem data, pendente e fora da janela", async () => {
  const posts = { ig: { status: "aprovado", media: [{ type: "video", url: V }], scheduledAt: "2026-12-24T10:00" }, semTk: post({}, { plataformas: ["instagram"] }), ap: post({ status: "aprovado" }), pe: post({ status: "pendente" }), longe: post({ agendadoPara: "2026-12-27T10:00" }) };
  const antes = JSON.stringify(posts);
  const x = await roda(posts);
  assert.equal(x.f.pedidos.length, 0, "sem trabalho, nenhuma chamada ao Buffer");
  assert.equal(JSON.stringify(posts), antes);
});

test("compartilhado: só o campo tiktok muda", async () => {
  const posts = { s: post({}, { plataformas: ["instagram", "tiktok"], status: "aprovado", scheduledAt: "2026-12-25T10:00", caption: "ig" }) };
  await roda(posts);
  assert.equal(posts.s.status, "aprovado");
  assert.equal(posts.s.scheduledAt, "2026-12-25T10:00");
  assert.equal(posts.s.tiktok.status, "enviado_buffer");
});

test("post_id envia só aquele, mesmo fora da janela de 24 h", async () => {
  const posts = { a: post(), longe: post({ agendadoPara: "2026-12-27T10:00" }) };
  await roda(posts, {}, { postId: "longe" });
  assert.equal(posts.longe.tiktok.status, "enviado_buffer");
  assert.equal(posts.a.tiktok.status, "agendado");
  assert.ok((await roda({}, {}, { postId: "nada" })).erro);
});

test("vídeo trocado, sem aprovação, legenda longa e atraso grande são barrados", () => {
  assert.equal(impedimento(post(), AGORA), "");
  assert.match(impedimento(post({ videoAprovado: V + "2" }), AGORA), /mudou/);
  assert.match(impedimento(post({ videoAprovado: null }), AGORA), /mudou/);
  assert.match(impedimento(post({ legenda: "x".repeat(2200) }), AGORA), /longa/);
  assert.match(impedimento(post({ agendadoPara: "2026-12-24T09:00" }), AGORA), /Passou/);
  assert.equal(impedimento(post({ agendadoPara: "2026-12-24T11:00" }), AGORA), "");
});

test("atraso pequeno: agenda para daqui a 5 min", async () => {
  const x = await roda({ a: post({ agendadoPara: "2026-12-24T11:30" }) });
  assert.equal(x.f.criou()[0].b.variables.i.dueAt, new Date(AGORA + 5 * 60e3).toISOString());
});

test("resposta perdida ao criar: vira erro e NÃO reenvia", async () => {
  for (const criar of [() => { throw new Error("rede"); }, () => r(502, null), () => r(200, { errors: [{ extensions: { code: "UNEXPECTED" } }] })]) {
    const posts = { a: post() };
    const x = await roda(posts, { criar });
    assert.equal(posts.a.tiktok.status, "erro");
    assert.match(posts.a.tiktok.erroMsg, /Confira a fila do Buffer/);
    assert.equal(x.avisos[0][0], "erro");
    assert.equal((await roda(posts)).f.criou().length, 0);
  }
});

test("conteúdo recusado vira erro com o motivo no app, fora do log", async () => {
  const posts = { a: post() };
  const x = await roda(posts, { criar: () => r(200, { data: { createPost: { __typename: "InvalidInputError", message: "motivo do buffer" } } }) });
  assert.match(posts.a.tiktok.erroMsg, /motivo do buffer/);
  assert.ok(!x.log.includes("motivo do buffer"));
});

test("falha passageira no upload volta para a fila; na 3ª vira erro", async () => {
  const posts = { a: post() };
  const upload = () => r(503, null);
  await roda(posts, { upload });
  assert.equal(posts.a.tiktok.status, "agendado");
  await roda(posts, { upload });
  await roda(posts, { upload });
  assert.equal(posts.a.tiktok.status, "erro");
});

test("chave recusada ou sem permissão: post volta para a fila e a rodada para", async () => {
  const p1 = { a: post() };
  const x = await roda(p1, { orgs: () => r(401, null) });
  assert.equal(x.erro.tipo, "config");
  assert.equal(p1.a.tiktok.status, "agendado");
  const p2 = { a: post() };
  assert.equal((await roda(p2, { upload: () => r(403, null) })).erro.tipo, "config");
  assert.equal(p2.a.tiktok.status, "agendado");
});

test("canal: ausente, desconectado e mais de um", async () => {
  for (const [canais, codigo] of [[[], "sem-canal"], [[{ id: "t", service: "tiktok", isDisconnected: true }], "desconectado"], [[{ id: "t", service: "tiktok" }, { id: "u", service: "tiktok" }], "varios-canais"]]) {
    assert.equal((await roda({ a: post() }, { canais })).erro.codigo, codigo);
  }
  const x = await roda({ a: post() }, { canais: [{ id: "t", service: "tiktok" }, { id: "u", service: "tiktok" }] }, { canalId: "u" });
  assert.equal(x.f.criou()[0].b.variables.i.channelId, "u");
});

test("depois do horário: publicado com link, erro ou apagado no Buffer", async () => {
  const env = () => post({ status: "enviado_buffer", bufferPostId: "b1", agendadoPara: "2026-12-24T11:00" });
  const a = { a: env() };
  await roda(a, { ver: () => r(200, { data: { post: { id: "b1", status: "sent", sentAt: "2026-12-24T14:00:10Z", externalLink: "https://www.tiktok.com/@landora.ag/video/1" } } }) });
  assert.equal(a.a.tiktok.status, "publicado");
  assert.equal(a.a.tiktok.url, "https://www.tiktok.com/@landora.ag/video/1");
  const b = { a: env() };
  await roda(b, { ver: () => r(200, { data: { post: { id: "b1", status: "error", error: { message: "falhou lá" } } } }) });
  assert.match(b.a.tiktok.erroMsg, /falhou lá/);
  const c = { a: env() };
  await roda(c, { ver: () => r(200, { data: null, errors: [{ extensions: { code: "NOT_FOUND" } }] }) });
  assert.equal(c.a.tiktok.status, "erro");
  const d = { a: post({ status: "enviado_buffer", bufferPostId: "b1" }) };
  assert.equal((await roda(d)).f.pedidos.length, 0, "antes do horário não gasta chamada");
});

test("cancelar apaga no Buffer; se já estava saindo, avisa", async () => {
  const a = { a: post({ status: "cancelar", bufferPostId: "b1" }) };
  const x = await roda(a);
  assert.ok(x.f.pedidos.some((p) => p.b.query?.includes("deletePost(")));
  assert.equal(a.a.tiktok.status, "rascunho");
  assert.equal(a.a.tiktok.bufferPostId, null);
  const b = { a: post({ status: "cancelar", bufferPostId: "b1" }) };
  const y = await roda(b, { ver: () => r(200, { data: { post: { id: "b1", status: "sending" } } }) });
  assert.equal(b.a.tiktok.status, "enviado_buffer");
  assert.equal(y.avisos[0][0], "aviso");
});

test("preso em enviando: vira erro, sem reenviar", async () => {
  const a = { a: post({ status: "enviando", enviandoDesde: ha(2) }), b: post({ status: "enviando", enviandoDesde: ha(0.1) }) };
  const x = await roda(a);
  assert.equal(a.a.tiktok.status, "erro");
  assert.equal(a.b.tiktok.status, "enviando");
  assert.equal(x.f.criou().length, 0);
});

test("conferência do modo teste aponta mudança na API", async () => {
  const f = async (url, init) => {
    const q = JSON.parse(init.body).query;
    if (q.includes("organizations")) return r(200, { data: { account: { organizations: [{ id: "o" }] } } });
    if (q.includes("channels(")) return r(200, { data: { channels: [{ id: "t", service: "tiktok" }] } });
    if (q.includes("assets(")) return r(200, { data: { assets: { edges: [] } } });
    return r(200, { data: { entrada: { inputFields: [] } } });
  };
  const l = [];
  assert.equal(await conferir(criarBuffer({ chave: "k", fetchFn: f }), (x) => l.push(x)), false);
  assert.match(l.join("\n"), /formato da API: FALHOU \(mudou/);
});
