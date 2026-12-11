// Função da Vercel que recebe o que acontece no site da Landora (landora-page) e leva para a aba
// "Site" do app: pedidos do Studio, pedidos de projeto exclusivo e as mensagens do chat do site.
// Também devolve ao cliente as respostas que a equipe escreve no app.
//
// Segurança (o site é público, então tudo que chega aqui é tratado como suspeito):
//   - só aceita chamadas dos endereços do site (SITE_ORIGINS);
//   - cada conversa é identificada por um código secreto aleatório que fica só no navegador do
//     cliente; no banco vai apenas o "resumo" (hash) dele, então nem quem lê o banco consegue
//     se passar pelo cliente;
//   - todo campo é conferido (tipo, tamanho, formato) e o que não está na lista é descartado;
//   - limites por conversa, por endereço de internet (guardado só como hash) e por dia,
//     para robô nenhum lotar o banco (o plano gratuito do Firebase tem cota diária);
//   - campo-isca invisível (honeypot) e tempo mínimo de preenchimento contra robôs;
//   - o site nunca lê o banco direto: as regras do Firestore bloqueiam site_* para quem não é da
//     equipe, e esta função usa a conta de serviço, que fica só na Vercel.
//
// Variáveis de ambiente (painel da Vercel):
//   FIREBASE_SERVICE_ACCOUNT  (já existe, a mesma das notificações)
//   SITE_ORIGINS              (opcional) endereços do site, separados por vírgula.
//                             Padrão: https://landora-page.web.app,https://landora-page.firebaseapp.com

import crypto from "node:crypto";
import { accessToken, deleteDevice, fsBase, listDevices, sendOne, serviceAccount } from "./_lib/google.js";

const ORIGINS = (process.env.SITE_ORIGINS || "https://landora-page.web.app,https://landora-page.firebaseapp.com")
  .split(",")
  .map((s) => s.trim().replace(/\/$/, ""))
  .filter(Boolean);

const COL = "site_threads";
const META = "site_meta";
const MAX_BODY = 1_200_000; // ~1,2 MB (fotos do Studio já chegam reduzidas)
const LIMITS = {
  day: 400, // eventos novos (contato, Studio, mensagem) por dia, somando todo mundo
  ipHour: 40, // eventos por endereço de internet por hora
  syncHour: 900, // consultas de resposta por endereço por hora (o chat consulta a cada ~10 s)
  threadHour: 30, // mensagens por conversa por hora
  msgs: 250, // mensagens guardadas por conversa
};
const NICHOS = ["barbearia", "academia", "pizzaria", "hamburgueria", "clinica", "loja", "restaurante", "estetica", "odonto", "petshop", "agencia"];
const FONTS = ["mod", "ele", "for"];
const MENUS = ["barra", "pilula", "gaveta", "dock"];
const PLANOS = ["Mensal", "Anual"];
const PAGAMENTOS = ["Pix", "Cartão", "Boleto"];

/* ---------------- utilidades ---------------- */
const str = (v, max) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const today = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // dia em Brasília
const hourKey = () => Math.floor(Date.now() / 3600e3);

class HttpError extends Error {
  constructor(status, msg) {
    super(msg);
    this.status = status;
  }
}

// Firestore REST: valor JS -> formato do Firestore e de volta.
function enc(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(enc) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
}
function dec(v) {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(dec);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]));
  return null;
}
const fieldsOf = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, enc(v)]));

async function getDoc(projectId, token, path) {
  const res = await fetch(`${fsBase(projectId)}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  const data = await res.json();
  if (!res.ok) throw new Error(`Firestore: ${data.error?.message || res.status}`);
  return Object.fromEntries(Object.entries(data.fields || {}).map(([k, v]) => [k, dec(v)]));
}

// Grava várias mudanças de uma vez (tudo ou nada).
async function commit(projectId, token, writes) {
  const res = await fetch(`${fsBase(projectId)}:commit`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ writes }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`Firestore: ${data.error?.message || res.status}`);
    e.code = data.error?.status;
    throw e;
  }
  return data;
}
const docName = (projectId, path) => `projects/${projectId}/databases/(default)/documents/${path}`;

/* ---------------- limites ---------------- */
async function checkLimits(projectId, token, ipHash, kind) {
  const h = hourKey();
  const ipPath = `${META}/ip_${ipHash}`;
  const dayPath = `${META}/dia`;
  const [ipDoc, dayDoc] = await Promise.all([getDoc(projectId, token, ipPath), kind === "sync" ? null : getDoc(projectId, token, dayPath)]);
  const field = kind === "sync" ? "s" : "n";
  const ipCount = ipDoc && ipDoc.h === h ? ipDoc[field] || 0 : 0;
  if (ipCount >= (kind === "sync" ? LIMITS.syncHour : LIMITS.ipHour)) throw new HttpError(429, "Muitas tentativas. Tente de novo daqui a pouco.");
  const dayCount = dayDoc && dayDoc.d === today() ? dayDoc.n || 0 : 0;
  if (kind !== "sync" && dayCount >= LIMITS.day) throw new HttpError(429, "Recebemos muitos pedidos hoje. Fale com a gente pelo WhatsApp.");

  const writes = [];
  if (!ipDoc || ipDoc.h !== h) {
    writes.push({ update: { name: docName(projectId, ipPath), fields: fieldsOf({ h, n: field === "n" ? 1 : 0, s: field === "s" ? 1 : 0, exp: Date.now() + 2 * 3600e3 }) } });
  } else {
    writes.push({ transform: { document: docName(projectId, ipPath), fieldTransforms: [{ fieldPath: field, increment: { integerValue: "1" } }] } });
  }
  if (kind !== "sync") {
    if (!dayDoc || dayDoc.d !== today()) writes.push({ update: { name: docName(projectId, dayPath), fields: fieldsOf({ d: today(), n: 1 }) } });
    else writes.push({ transform: { document: docName(projectId, dayPath), fieldTransforms: [{ fieldPath: "n", increment: { integerValue: "1" } }] } });
  }
  await commit(projectId, token, writes);
}

/* ---------------- validação ---------------- */
function profileOf(p) {
  p = p && typeof p === "object" ? p : {};
  const out = {
    name: str(p.n, 80),
    email: str(p.e, 120).toLowerCase(),
    wa: str(p.w, 30).replace(/\D/g, "").slice(0, 15),
    biz: str(p.b, 80),
    niche: str(p.k, 40),
  };
  if (out.name.length < 2) throw new HttpError(400, "Nome inválido.");
  if (!/^[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[a-z]{2,}$/i.test(out.email)) throw new HttpError(400, "E-mail inválido.");
  if (out.wa.length < 10) throw new HttpError(400, "WhatsApp inválido.");
  if (out.biz.length < 2) throw new HttpError(400, "Nome do negócio inválido.");
  return out;
}

const okImg = (u) =>
  typeof u === "string" && u.length < 200_000 && /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(u);

// Mesmas regras do Studio (builder.html → sane()): só passa o que o Studio realmente gera.
function studioStateOf(s) {
  s = s && typeof s === "object" ? s : {};
  const kind = NICHOS.includes(s.kind) ? s.kind : "barbearia";
  const items = (Array.isArray(s.items) ? s.items : [])
    .filter(Array.isArray)
    .slice(0, 12)
    .map((i) => [str(i[0], 80), str(i[1], 40)])
    .filter((i) => i[0]);
  const show = {};
  for (const k of ["items", "prices", "gallery", "reviews", "place"]) show[k] = s.show && s.show[k] ? 1 : 0;
  return {
    state: {
      kind,
      name: str(s.name, 80),
      head: str(s.head, 160),
      sub: str(s.sub, 400),
      addr: str(s.addr, 160),
      hours: str(s.hours, 120),
      wa: str(s.wa, 20).replace(/\D/g, "").slice(0, 15),
      ac: /^#[0-9a-f]{6}$/i.test(s.ac || "") ? s.ac.toLowerCase() : "#2f6bff",
      font: FONTS.includes(s.font) ? s.font : "mod",
      menu: MENUS.includes(s.menu) ? s.menu : "barra",
      dark: !!s.dark,
      items,
      show,
      fx: { d3: s.fx && s.fx.d3 ? 1 : 0, anim: s.fx && s.fx.anim ? 1 : 0 },
    },
    photos: (Array.isArray(s.photos) ? s.photos : []).filter(okImg).slice(0, 6),
  };
}

function orderOf(o) {
  o = o && typeof o === "object" ? o : {};
  return {
    site: str(o.site, 80),
    url: str(o.url, 120).replace(/[^a-z0-9.\-/]/gi, ""),
    kind: NICHOS.includes(o.kind) ? o.kind : "",
    plan: PLANOS.includes(o.plan) ? o.plan : "Mensal",
    pay: PAGAMENTOS.includes(o.pay) ? o.pay : "Pix",
  };
}

/* ---------------- avisos no celular ---------------- */
async function pushTeam(projectId, token, title, body, tag) {
  try {
    const devices = (await listDevices(projectId, token)).filter((d) => d.uid && d.prefs.site !== false);
    const msg = { kind: "site", title: title.slice(0, 120), body: body.slice(0, 240), url: "/site", tag };
    const results = await Promise.all(devices.map((d) => sendOne(projectId, token, d, msg).then((r) => [d, r])));
    await Promise.all(results.filter(([, r]) => r === "gone").map(([d]) => deleteDevice(d.name, token)));
  } catch (e) {
    console.warn("Aviso do site não enviado:", e.message);
  }
}

/* ---------------- função ---------------- */
export default async function handler(req, res) {
  const origin = String(req.headers.origin || "").replace(/\/$/, "");
  const allowed = ORIGINS.includes(origin);
  if (allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "OPTIONS") return res.status(allowed ? 204 : 403).end();
  if (req.method === "GET") return res.status(200).json({ ok: true, servico: "site da Landora → app" });
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  if (!allowed) return res.status(403).json({ error: "Origem não permitida." });
  if (Number(req.headers["content-length"] || 0) > MAX_BODY) return res.status(413).json({ error: "Envio grande demais." });

  try {
    let body = req.body;
    if (typeof body === "string") body = JSON.parse(body || "{}");
    if (!body || typeof body !== "object") throw new HttpError(400, "Pedido inválido.");
    const kind = String(body.k || "");
    if (!["contato", "studio", "msg", "sync"].includes(kind)) throw new HttpError(400, "Tipo inválido.");
    // Campo-isca: gente de verdade nunca vê nem preenche.
    if (body.hp) return res.status(200).json({ ok: true });
    const tok = String(body.tok || "");
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(tok)) throw new HttpError(400, "Sessão inválida.");

    const sa = serviceAccount();
    const projectId = sa.project_id;
    const token = await accessToken(sa);
    const id = sha(`landora-site:${tok}`).slice(0, 40);
    const path = `${COL}/${id}`;
    const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
    const ipHash = sha(`${ip}|${sa.private_key_id || projectId}`).slice(0, 32);

    await checkLimits(projectId, token, ipHash, kind);
    const thread = await getDoc(projectId, token, path);

    if (kind === "sync") {
      if (!thread) return res.status(200).json({ msgs: [] });
      const msgs = (thread.msgs || []).slice(-120).map((m) => ({ f: m.f, t: m.t, at: m.at, ...(m.auto ? { auto: 1 } : {}) }));
      return res.status(200).json({ msgs, status: thread.status || "Novo" });
    }

    const now = Date.now();
    const h = hourKey();
    const writes = [];

    if (kind === "msg") {
      if (!thread) throw new HttpError(404, "Conversa não encontrada. Preencha o formulário primeiro.");
      const t = str(body.t, 2000);
      if (!t) throw new HttpError(400, "Mensagem vazia.");
      if ((thread.msgs || []).length >= LIMITS.msgs) throw new HttpError(429, "Conversa muito longa. Fale com a gente pelo WhatsApp.");
      const rl = thread.rl && thread.rl.h === h ? thread.rl.n || 0 : 0;
      if (rl >= LIMITS.threadHour) throw new HttpError(429, "Muitas mensagens seguidas. Aguarde um pouco.");
      writes.push({
        update: { name: docName(projectId, path), fields: fieldsOf({ upd: now, rl: { h, n: rl + 1 } }) },
        updateMask: { fieldPaths: ["upd", "rl"] },
        updateTransforms: [
          { fieldPath: "msgs", appendMissingElements: { values: [enc({ f: "c", t, at: now })] } },
          { fieldPath: "novas", increment: { integerValue: "1" } },
        ],
        currentDocument: { exists: true },
      });
      await commit(projectId, token, writes);
      await pushTeam(projectId, token, `Site · mensagem de ${thread.name || "cliente"}`, t, `site-${id}`);
      return res.status(200).json({ ok: true });
    }

    // contato (projeto exclusivo) ou pedido do Studio: precisa dos dados de contato.
    if (Number(body.dt) > 0 && Number(body.dt) < 2500) throw new HttpError(400, "Envio rápido demais. Tente de novo.");
    const prof = profileOf(body.p);
    const first = prof.name.split(" ")[0];
    const fields = { ...prof, upd: now };
    const newMsgs = [];
    let title;
    let resumo;
    let anexo = null;

    if (kind === "contato") {
      const desc = str(body.d, 1500);
      if (desc.length < 10) throw new HttpError(400, "Conte um pouco mais sobre o projeto.");
      fields.desc = desc;
      newMsgs.push({ f: "s", t: `Pedido de projeto exclusivo · ${prof.biz} (${prof.niche || "sem nicho"})`, at: now });
      newMsgs.push({ f: "c", t: `Quero um site exclusivo para ${prof.biz}.\n${desc}`, at: now + 1 });
      title = `Site · novo pedido exclusivo: ${prof.biz}`;
      resumo = `${prof.name} · ${prof.niche || "nicho não informado"}`;
    } else {
      const ord = orderOf(body.o);
      const { state, photos } = studioStateOf(body.s);
      if (!ord.site) ord.site = state.name || prof.biz;
      fields.order = { ...ord, state, fotos: photos.length, at: now };
      newMsgs.push({ f: "s", t: `Pedido pelo Studio · ${ord.site} · plano ${ord.plan} · ${ord.pay}`, at: now });
      newMsgs.push({ f: "c", t: `Montei meu site no Studio e quero publicar.\nSite: ${ord.site} (${ord.url})\nPlano: ${ord.plan} · Pagamento: ${ord.pay}`, at: now + 1 });
      if (photos.length) anexo = { photos, at: now };
      title = `Site · novo pedido do Studio: ${ord.site}`;
      resumo = `${prof.name} · plano ${ord.plan} · ${ord.pay}`;
    }

    if (!thread) {
      newMsgs.push({
        f: "a",
        auto: 1,
        t: `Olá, ${first}! Aqui é a equipe da Landora. Já recebemos o seu pedido e respondemos por este chat. Se preferir, também falamos pelo WhatsApp.`,
        at: now + 2,
      });
      fields.type = kind === "studio" ? "studio" : "exclusivo";
      fields.status = "Novo";
      fields.created = now;
      fields.rl = { h, n: 1 };
      writes.push({
        update: { name: docName(projectId, path), fields: fieldsOf({ ...fields, msgs: newMsgs, novas: 1 }) },
        currentDocument: { exists: false },
      });
    } else {
      if ((thread.msgs || []).length >= LIMITS.msgs) throw new HttpError(429, "Conversa muito longa. Fale com a gente pelo WhatsApp.");
      const rl = thread.rl && thread.rl.h === h ? thread.rl.n || 0 : 0;
      if (rl >= LIMITS.threadHour) throw new HttpError(429, "Muitos envios seguidos. Aguarde um pouco.");
      fields.rl = { h, n: rl + 1 };
      if (kind === "studio") fields.type = "studio";
      if (thread.status === "Arquivado") fields.status = "Novo";
      writes.push({
        update: { name: docName(projectId, path), fields: fieldsOf(fields) },
        updateMask: { fieldPaths: Object.keys(fields) },
        updateTransforms: [
          { fieldPath: "msgs", appendMissingElements: { values: newMsgs.map(enc) } },
          { fieldPath: "novas", increment: { integerValue: "1" } },
        ],
        currentDocument: { exists: true },
      });
    }
    // Fotos do Studio num documento à parte: a lista da aba fica leve e elas só carregam ao abrir.
    if (anexo) writes.push({ update: { name: docName(projectId, `${path}/anexos/studio`), fields: fieldsOf(anexo) } });

    try {
      await commit(projectId, token, writes);
    } catch (e) {
      // Duas abas criando a mesma conversa ao mesmo tempo: peça para tentar de novo.
      if (e.code === "ALREADY_EXISTS" || e.code === "FAILED_PRECONDITION") throw new HttpError(409, "Tente de novo.");
      throw e;
    }
    await pushTeam(projectId, token, title, resumo, `site-${id}`);
    return res.status(200).json({ ok: true });
  } catch (e) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    if (e instanceof SyntaxError) return res.status(400).json({ error: "Pedido inválido." });
    console.error(e);
    return res.status(500).json({ error: "Não foi possível registrar agora." });
  }
}
