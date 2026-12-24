import test from "node:test";
import assert from "node:assert/strict";
import { coletar, criarLeitor, lerValores } from "./coletar-metricas-tiktok.mjs";

const r = (status, j) => ({ ok: status < 400, status, json: async () => j });
const m = (o) => Object.entries(o).map(([type, value]) => ({ type, value }));
const no = (h, metrics) => ({ id: "b1", sentAt: "2026-12-24T00:00:00Z", metricsUpdatedAt: new Date(Date.parse("2026-12-24T00:00:00Z") + h * 3600e3).toISOString(), externalLink: "https://www.tiktok.com/@x/video/1", metrics: m(metrics) });
function leitor(nos) {
  return criarLeitor({
    chave: "SEGREDO",
    fetchFn: async (_, init) => {
      const q = JSON.parse(init.body).query;
      assert.ok(q.startsWith("query"), "só leitura");
      if (q.includes("organizations")) return r(200, { data: { account: { organizations: [{ id: "o" }] } } });
      if (q.includes("channels(")) return r(200, { data: { channels: [{ id: "i", service: "instagram" }, { id: "t", service: "tiktok" }] } });
      return r(200, { data: { posts: { edges: nos.map((node) => ({ node })) } } });
    },
  });
}
function fakeDb(guardado = {}) {
  return {
    guardado,
    collection: (c) => ({
      where: () => ({ get: async () => ({ docs: [{ id: "p1", data: () => ({ title: "Titulo", tiktok: { status: "publicado", bufferPostId: "b1" } }) }] }) }),
      doc: (id) => ({
        get: async () => ({ data: () => guardado[id] }),
        set: async (d) => {
          assert.equal(c, "tk_metricas");
          guardado[id] = d;
        },
      }),
    }),
  };
}

test("sem atualização é sem dado, não zero; alcance 0 vira ausente", () => {
  assert.equal(lerValores({ metricsUpdatedAt: null, metrics: m({ views: 0 }) }), null);
  assert.equal(lerValores(no(0.2, { views: 0, reactions: 0 })), null);
  assert.deepEqual(lerValores(no(30, { views: 50, reactions: 3, comments: 0, shares: 1, reach: 0, xyz: 9 })), { views: 50, likes: 3, comments: 0, shares: 1, reach: null });
});
test("grava o último número e congela o retrato da janela", async () => {
  const db = fakeDb();
  await coletar({ db, leitor: leitor([no(30, { views: 50, reactions: 3 })]), gravar: true, log: () => {} });
  await coletar({ db, leitor: leitor([no(54, { views: 90, reactions: 5 })]), gravar: true, log: () => {} });
  assert.equal(db.guardado.p1.metricas.views, 90);
  assert.equal(db.guardado.p1.janelas.d1.views, 50);
});
test("teste não grava e o log não mostra valores nem título", async () => {
  const db = fakeDb();
  const l = [];
  await coletar({ db, leitor: leitor([no(30, { views: 98765 })]), gravar: false, log: (x) => l.push(x) });
  assert.deepEqual(db.guardado, {});
  assert.ok(!/98765|Titulo|SEGREDO/.test(l.join()));
});
test("chave sem permissão falha só com o código", async () => {
  const x = criarLeitor({ chave: "k", fetchFn: async () => r(200, { errors: [{ message: "conta fulano", extensions: { code: "FORBIDDEN" } }] }) });
  await assert.rejects(x.posts(), (e) => e.codigo === "orgs/FORBIDDEN" && !e.message.includes("fulano"));
});
