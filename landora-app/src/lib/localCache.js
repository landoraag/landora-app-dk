import { Timestamp } from "firebase/firestore";

// Cópia das listas principais guardada NESTE aparelho (IndexedDB), para as telas abrirem
// preenchidas na hora enquanto o Firestore busca a versão nova.
// - Só leitura: nada é gravado no banco a partir daqui.
// - Vale só para a conta que está aberta e é apagada ao sair (ou se a conta perder o acesso).
// - Chat, calls, jogos e carteiras ficam de fora de propósito: dependem de dados ao vivo.
const ALLOWED = new Set([
  "landingPages", "sales", "financeEntries", "clients", "tasks", "events", "goals", "goalLogs",
  "subscriptions", "settings", "leads", "channels", "channelCategories", "contentPosts", "users",
]);
const DB_NAME = "landora-local";
const STORE = "listas";
const PROFILE_KEY = "__perfil";

let dbPromise = null;
let owner = null; // uid dono do que está guardado
let memory = new Map(); // chave da lista -> itens
const timers = new Map();

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error("IndexedDB ocupado"));
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}
async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

// Datas do Firestore viram { __t: [segundos, nanos] } e voltam a ser datas na leitura.
const pack = (v) => {
  if (v && typeof v === "object") {
    if (typeof v.toMillis === "function") return { __t: [v.seconds, v.nanoseconds || 0] };
    if (Array.isArray(v)) return v.map(pack);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, pack(x)]));
  }
  return typeof v === "function" ? undefined : v;
};
const unpack = (v) => {
  if (v && typeof v === "object") {
    if (Array.isArray(v)) return v.map(unpack);
    if (Array.isArray(v.__t)) return new Timestamp(v.__t[0], v.__t[1]);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  }
  return v;
};

// Carrega o que está guardado para esta conta. Devolve o perfil salvo (ou null). Nunca trava a abertura.
export async function openLocalCache(uid) {
  if (typeof indexedDB === "undefined") return null;
  owner = uid;
  const load = (async () => {
    let keys;
    let values;
    await run("readonly", (s) => {
      keys = s.getAllKeys();
      values = s.getAll();
    });
    const all = new Map(keys.result.map((k, i) => [k, values.result[i]]));
    const saved = all.get(PROFILE_KEY);
    if (!saved || saved.uid !== uid) {
      if (all.size) await run("readwrite", (s) => s.clear());
      return null;
    }
    if (owner !== uid) return null;
    all.delete(PROFILE_KEY);
    memory = new Map([...all].map(([k, v]) => [k, unpack(v)]));
    return unpack(saved.profile);
  })();
  try {
    return await Promise.race([load, new Promise((r) => setTimeout(() => r(null), 800))]);
  } catch (e) {
    console.warn("Sem dados guardados neste aparelho:", e);
    return null;
  }
}

export const cachedList = (key) => memory.get(key) || null;

export function saveList(name, key, data) {
  if (!owner || !ALLOWED.has(name) || typeof indexedDB === "undefined") return;
  const uid = owner;
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      if (owner !== uid) return;
      run("readwrite", (s) => s.put(pack(data), key)).catch((e) => console.warn("Não guardei a lista:", key, e));
    }, 1200)
  );
}

export function saveProfile(uid, profile) {
  if (owner !== uid || typeof indexedDB === "undefined") return;
  run("readwrite", (s) => s.put({ uid, profile: pack(profile) }, PROFILE_KEY)).catch(() => {});
}

// Ao sair da conta (ou sem acesso): apaga tudo deste aparelho.
export async function clearLocalCache() {
  owner = null;
  memory = new Map();
  timers.forEach(clearTimeout);
  timers.clear();
  if (typeof indexedDB === "undefined") return;
  try {
    await run("readwrite", (s) => s.clear());
  } catch (e) {
    console.warn("Não consegui apagar os dados guardados:", e);
  }
}
