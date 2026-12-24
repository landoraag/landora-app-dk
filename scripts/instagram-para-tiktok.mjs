// Uso único (24/12/2026): leva 13 vídeos do Instagram para a aba TikTok, com data, hashtags e capa próprias.
// Só grava "plataformas" e "tiktok". Post que já está no TikTok não é tocado: rodar de novo não duplica.
import { pathToFileURL } from "node:url";
import { approvedStatus, blockReason, frameUrl, fromInstagram, onTikTok, videoOf } from "../landora-app/src/lib/tiktok.js";

// id, data, hashtags, quadro da capa em ms (0 = escolher pelo mais cheio), aprovado, troca na legenda
export const PLANO = [
  ["rkxDQZJKYC1GzXWN0XYi", "2026-12-24T19:30", "natal pequenosnegocios empreendedorismo donodenegocio", 3400, true, ["Chama a Landora no direct.", "Manda mensagem pra gente."]],
  ["qighAMnDlep5CWqx4QPE", "2026-12-24T21:00", "landingpage criacaodesites marketingdigital pequenosnegocios", 0, true],
  ["iRm2KMdV7WpR0bRAMiWR", "2026-12-26T17:00", "donodeacademia academia marketingparaacademia gestaodeacademia", 3600],
  ["z7iLzqW0D7hQ5u5Jvrae", "2026-12-27T13:00", "hamburgueria delivery cardapiodigital pequenosnegocios", 7600],
  ["oQeMFtaU0j0RD4GRT4X1", "2026-12-28T13:00", "criacaodesites vendasonline dicasdemarketing pequenosnegocios", 0],
  ["N6Bm6bXiHwWCcwejkNnV", "2026-12-29T22:00", "atendimentoaocliente whatsappbusiness vendas pequenosnegocios", 2800],
  ["5srV1X2v2pwXjrdpxeGA", "2026-12-30T20:00", "trafegopago gestordetrafego anunciosonline marketingdigital", 2000],
  ["Gq1JoK43yRU2d8SmDbeS", "2026-12-31T13:00", "linknabio landingpage vendasonline pequenosnegocios", 3000],
  ["NW1ZfTE7QNWjthPECwPw", "2027-01-01T18:00", "metas2027 empreendedorismo vendas pequenosnegocios", 2600],
  ["H1eyOHQnSZFRkl2zVAFj", "2027-01-02T17:00", "criacaodesites webdesign landingpage bastidores", 1900],
  ["8PdKS0JblnnZTTm0ml58", "2027-01-03T13:00", "antesedepois academia webdesign criacaodesites", 2300],
  ["ltNAN1pXizlDas7WQnCL", "2027-01-05T20:00", "criacaodesites vendasonline marketingdigital pequenosnegocios", 5000, false, ["te manda o checklist completo.", "te responde com o checklist."]],
  ["P2AkY2hKR8Td24b42Awy", "2027-01-06T20:00", "landingpage criacaodesites trafegopago empreendedorismo", 2000, false, ["Chama no direct com", "Manda mensagem pra gente com"]],
];

export function montar(post, [, quando, tags, capaMs, aprovado, troca], agora) {
  const base = fromInstagram(post);
  let legenda = base.legenda;
  if (troca) {
    if (!legenda.includes(troca[0])) throw new Error("a legenda mudou no app");
    legenda = legenda.replace(troca[0], troca[1]);
  }
  const t = { ...base, legenda, hashtags: tags.split(" "), agendadoPara: quando, capaMs, status: "pendente" };
  if (blockReason(post, t)) throw new Error("bloqueado");
  if (aprovado) {
    t.status = approvedStatus(quando, agora);
    if (t.status !== "agendado") throw new Error("horário já passou");
    Object.assign(t, { aprovadoPor: "Davi (pelo Claude)", aprovadoEm: new Date(), videoAprovado: videoOf(post) });
  }
  return t;
}
const horaSP = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(" ", "T");
// Tamanho do quadro em JPEG: quadro preto é minúsculo, quadro com texto e imagem é maior.
async function tamanho(url, ms) {
  const r = await fetch(frameUrl(url, ms, 360), { signal: AbortSignal.timeout(60000) });
  return r.ok ? (await r.arrayBuffer()).byteLength : 0;
}

async function main() {
  const gravar = process.env.GRAVAR === "true";
  let sa;
  try {
    sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "");
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT inválido");
  }
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore, FieldValue } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(sa) });
  const db = getFirestore();
  const linhas = [];
  let feitos = 0;
  let erros = 0;
  console.log(gravar ? "GRAVANDO" : "SIMULAÇÃO (nada é gravado)");
  for (const item of PLANO) {
    const ref = db.collection("contentPosts").doc(item[0]);
    try {
      const s = await ref.get();
      if (!s.exists) throw new Error("não existe");
      if (onTikTok(s.data())) {
        console.log(`= ${item[0]}: já está no TikTok`);
        continue;
      }
      const url = videoOf(s.data());
      const preto = await tamanho(url, 0);
      if (!item[3]) {
        let maior = 0;
        for (const ms of [1500, 2000, 2500, 3000, 3500, 4000, 5000]) {
          const n = await tamanho(url, ms);
          if (n > maior) [maior, item[3]] = [n, ms];
        }
      }
      const capa = await tamanho(url, item[3]);
      if (!capa || capa < 4000) throw new Error(`capa vazia (${capa})`);
      const t = montar(s.data(), item, horaSP());
      console.log(`✓ ${item[0]}: ${t.agendadoPara} · ${t.status} · ${t.hashtags.length} hashtags · capa ${item[3]} ms (${capa} bytes; início ${preto})`);
      linhas.push(`${t.agendadoPara.slice(8, 10)}/${t.agendadoPara.slice(5, 7)} ${t.agendadoPara.slice(11)} · ${s.data().title || "Vídeo"}${t.status === "agendado" ? " ✅ aprovado" : ""}`);
      if (!gravar) continue;
      await db.runTransaction(async (tx) => {
        const a = await tx.get(ref);
        if (onTikTok(a.data()) || videoOf(a.data()) !== url) throw new Error("mudou agora");
        tx.update(ref, { plataformas: ["instagram", "tiktok"], tiktok: montar(a.data(), item, horaSP()), updatedAt: FieldValue.serverTimestamp() });
      });
      feitos++;
    } catch (e) {
      erros++;
      console.log(`✗ ${item[0]}: ${e.message}`);
    }
  }
  console.log(`Fim: ${linhas.length} prontos · ${feitos} gravados · ${erros} erros.`);
  if (gravar && feitos) {
    const text = `🎵 TikTok: ${feitos} vídeos na aba TikTok do app.\n\n${linhas.join("\n")}\n\nOs marcados com ✅ saem sozinhos. Os outros esperam aprovação no app: aprovem até a véspera.${erros ? `\n\n⚠️ ${erros} não entraram.` : ""}`;
    const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text }) }).catch(() => null);
    console.log(`Telegram: ${r?.ok ? "enviado" : "falhou"}`);
  }
  if (erros) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Falha (${e.code || e.message}).`);
    process.exit(1);
  });
}
