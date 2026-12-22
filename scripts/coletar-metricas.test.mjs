import test from "node:test";
import assert from "node:assert/strict";
import { coletar, criarCliente, duracaoMp4, janelaDe, valorDe } from "./coletar-metricas.mjs";

const AGORA = Date.parse("2027-01-10T15:00:00Z");
const ha = (h) => new Date(AGORA - h * 3600e3).toISOString();

function banco(iniciais = {}) {
  const dados = { contentPosts: { P: { status: "postado", igMediaId: "1", title: "#1 teste", media: [] } }, ig_metricas: {}, ig_conta_diaria: {}, ...iniciais };
  const escritas = [];
  const snap = (id, d) => ({ id, exists: !!d, data: () => d, get: (k) => d?.[k] });
  return {
    dados,
    escritas,
    collection: (c) => ({
      where: (f, _o, v) => ({ get: async () => ({ docs: Object.entries(dados[c]).filter(([, d]) => d[f] === v).map(([i, d]) => snap(i, d)) }) }),
      doc: (id) => ({
        get: async () => snap(id, dados[c][id]),
        create: async (d) => (escritas.push(`${c}/${id}`), (dados[c][id] = d)),
        set: async (d) => (escritas.push(`${c}/${id}`), (dados[c][id] = { ...dados[c][id], ...d })),
      }),
    }),
  };
}
function meta(chamadas = []) {
  return async (url, init) => {
    chamadas.push({ metodo: init.method, url: String(url) });
    const u = new URL(url);
    const j = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (u.pathname.endsWith("/media"))
      return j({ data: [
        { id: "1", timestamp: ha(30), media_type: "VIDEO", media_product_type: "REELS" },
        { id: "2", timestamp: ha(170), media_type: "CAROUSEL_ALBUM", media_product_type: "FEED" },
        { id: "3", timestamp: ha(100), media_type: "IMAGE", media_product_type: "FEED" },
      ] });
    if (u.pathname.endsWith("/insights")) {
      const m = u.searchParams.get("metric");
      if (m === "reposts") return j({ error: { code: 100, message: "SEGREDO" } }, 400);
      if (m === "saved") return j({ data: [] });
      return j({ data: [{ name: m, values: [{ value: 987654 }] }] });
    }
    return j({ followers_count: 987654, media_count: 3 });
  };
}
const rodar = async (gravar, db = banco()) => {
  const chamadas = [];
  const linhas = [];
  const fetchFn = meta(chamadas);
  const r = await coletar({ db, igGet: criarCliente({ token: "TOKENSECRETO", fetchFn }), igUserId: "99", gravar, agora: AGORA, log: (l) => linhas.push(l), fetchFn });
  return { r, db, chamadas, log: linhas.join("\n") };
};

test("janelas D+1, D+7 e D+30", () => {
  assert.deepEqual([23, 24, 71, 72, 168, 240, 720, 840].map(janelaDe), [null, "d1", "d1", null, "d7", null, "d30", null]);
});
test("dado ausente é null, não zero; zero continua zero", () => {
  assert.equal(valorDe({ data: [] }), null);
  assert.equal(valorDe({ data: [{ values: [{ value: 0 }] }] }), 0);
  assert.deepEqual(valorDe({ data: [{ total_value: { breakdowns: [{ results: [{ dimension_values: ["NON_FOLLOWER"], value: 7 }] }] } }] }), { non_follower: 7 });
});
test("modo teste não grava nada", async () => {
  const { r, db } = await rodar(false);
  assert.equal(db.escritas.length, 0);
  assert.equal(r.coletados, 0);
});
test("só faz GET, e o token não vai na URL", async () => {
  const { chamadas } = await rodar(true);
  assert.ok(chamadas.length > 10);
  assert.ok(chamadas.every((c) => c.metodo === "GET" && !c.url.includes("TOKENSECRETO")));
});
test("recusa caminho fora da lista (publicação e anúncios)", async () => {
  const igGet = criarCliente({ token: "x", fetchFn: () => assert.fail("não devia chamar a Meta") });
  for (const c of ["99/media_publish", "act_1/campaigns", "me/accounts", "99/insights/../media_publish"]) await assert.rejects(igGet(c));
});
test("grava só nas janelas, sem tocar em contentPosts, e não repete", async () => {
  const { r, db } = await rodar(true);
  assert.deepEqual(db.escritas.filter((e) => e.startsWith("ig_metricas")).sort(), ["ig_metricas/1_d1", "ig_metricas/2_d7"]);
  assert.ok(!db.escritas.some((e) => e.startsWith("contentPosts")));
  assert.equal(r.coletados, 2);
  const d = db.dados.ig_metricas["1_d1"];
  assert.equal(d.postId, "P");
  assert.equal(d.provisorio, true);
  assert.equal(d.metricas.saved, null);
  assert.deepEqual(d.recusadas, { reposts: "100" });
  assert.equal(db.dados.ig_metricas["2_d7"].formato, "carrossel");
  assert.equal(db.dados.ig_metricas["2_d7"].origem, "manual");
  const de2 = await rodar(true, db);
  assert.equal(de2.r.coletados, 0);
  assert.equal(de2.r.jaColetados, 2);
});
test("log público não mostra valores, títulos, mensagens da Meta nem token", async () => {
  for (const g of [true, false]) {
    const { log } = await rodar(g);
    for (const s of ["987654", "#1 teste", "SEGREDO", "TOKENSECRETO"]) assert.ok(!log.includes(s), s);
  }
});
test("duração do MP4 com o moov no fim do arquivo", async () => {
  const box = (t, corpo) => { const h = Buffer.alloc(8); h.writeUInt32BE(corpo.length + 8); h.write(t, 4, "latin1"); return Buffer.concat([h, corpo]); };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(22500, 16);
  const arq = Buffer.concat([box("ftyp", Buffer.alloc(16)), box("mdat", Buffer.alloc(5000)), box("moov", box("mvhd", mvhd))]);
  const f = async (_u, i) => { const [a, b] = i.headers.Range.match(/\d+/g).map(Number); return new Response(arq.subarray(a, b + 1), { status: 206 }); };
  assert.equal(await duracaoMp4("https://res.cloudinary.com/x/video/upload/a.mp4", f), 22.5);
  assert.equal(await duracaoMp4("https://outro.com/a.mp4", f), null);
});
