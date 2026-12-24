// Mostra os vídeos do planejamento do Instagram que ainda não estão no TikTok. SÓ LEITURA.
// Repositório público: o log mostra só ids, datas, status e um código curto da legenda (para comparar
// com o cronograma guardado fora daqui). Nada de título, legenda ou link.
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { onTikTok, videoOf } from "../landora-app/src/lib/tiktok.js";

export const codigo = (t) => createHash("sha256").update(String(t || "").trim()).digest("hex").slice(0, 10);

async function main() {
  let sa;
  try {
    sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "");
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT ausente ou inválido");
  }
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(sa) });
  const posts = (await getFirestore().collection("contentPosts").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  posts.sort((a, b) => String(a.scheduledAt).localeCompare(String(b.scheduledAt)));
  for (const p of posts)
    console.log(`POST ${p.id} · ${p.scheduledAt || "sem data"} · ${p.status || (p.posted ? "postado" : "pendente")} · ${(p.media || []).length} midia(s) · ${videoOf(p) ? "video" : "sem video"} · legenda ${codigo(p.caption)} · titulo ${codigo(p.title)} · tiktok ${onTikTok(p) ? p.tiktok.status + " " + (p.tiktok.agendadoPara || "") : "-"}`);
  console.log(`Fim: ${posts.length} posts.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(`Falha (${e.code || e.message}).`);
    process.exit(1);
  });
}
