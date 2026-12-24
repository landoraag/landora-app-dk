import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addDoc, collection, deleteField, doc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useCollection } from "../../lib/useCollection";
import { useAuth } from "../../context/AuthContext";
import { downloadUrl, uploadFile, uploadImage } from "../../lib/cloudinary";
import { shrinkImage } from "../../lib/image";
import { longDate, nowLocalISO, shortDate } from "../../lib/content";
import {
  TK_CAPTION_MAX,
  TK_LOCKED,
  TK_MAX_PINNED,
  TK_STATES,
  approvedStatus,
  blockReason,
  countText,
  frameUrl,
  fromInstagram,
  fullCaption,
  isDue,
  newTikTok,
  onInstagram,
  onTikTok,
  parseTags,
  publicGrid,
  safeLink,
  sortTikTok,
  statusAfterEdit,
  tagsText,
  tkCover,
  tkStatus,
  videoOf,
} from "../../lib/tiktok";
import "../../tiktok.css";

const FOLDER = "landora/conteudos";
const VIDEO_MAX_MB = 100; // limite do plano grátis do Cloudinary
const ref = (id) => doc(db, "contentPosts", id);
const titleOf = (p) => p.title || (p.tiktok?.legenda || p.caption || "").split("\n")[0].slice(0, 60) || "Sem título";

const PATHS = {
  play: <path d="M6 4.5v15l13-7.5z" fill="currentColor" stroke="none" />,
  grid: <path d="M5 4v16M12 4v16M19 4v16" />,
  pin: <path d="M9 3h6l-1 6 3.5 3.5h-11L10 9zM12 12.5V21" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  draft: <><path d="M6 3h8l4 4v14H6z" /><path d="M9 12h6M9 16h4" /></>,
  check: <path d="M4.5 12.5l5 5 10-11" />,
  heart: <path d="M12 20.5S3 15 3 8.8A4.8 4.8 0 0112 6.500a4.800 4.800 0 019 2.300C21 15 12 20.500 12 20.500z" fill="currentColor" stroke="none" />,
  comment: <path d="M12 3.500c5 0 9 3.200 9 7.500 0 4.200-3.600 7.300-8.500 7.500L9 21.500v-3.300C5.500 17.300 3 14.500 3 11c0-4.300 4-7.500 9-7.500z" fill="currentColor" stroke="none" />,
  save: <path d="M6 3h12v18l-6-4.500L6 21z" fill="currentColor" stroke="none" />,
  share: <path d="M13 4l8 7.500-8 7.500v-4.500C8 14.500 5 16 3 19c.5-6 4-10 10-10.500z" fill="currentColor" stroke="none" />,
  sound: <><path d="M4 9.500v5h3.500L13 19V5L7.500 9.500z" fill="currentColor" stroke="none" /><path d="M16.500 8.500a5 5 0 010 7M19 6a8.500 8.500 0 010 12" /></>,
  mute: <><path d="M4 9.500v5h3.500L13 19V5L7.500 9.500z" fill="currentColor" stroke="none" /><path d="M16.500 9.500l5 5M21.500 9.500l-5 5" /></>,
  x: <path d="M5 5l14 14M19 5L5 19" />,
  plus: <path d="M12 5v14M5 12h14" />,
  note: <><circle cx="8" cy="18" r="2.500" /><path d="M10.500 18V5l8-1.500v3.500l-8 1.500" /></>,
  link: <path d="M10 14l4-4M8.500 11L6 13.500a3.500 3.500 0 005 5L13.500 16M15.500 13l2.500-2.500a3.500 3.500 0 00-5-5L10.500 8" />,
};
function T({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

// Só os posts que vão para o TikTok. Os antigos, sem o campo, nem são lidos aqui.
function useTikTokPosts() {
  const [state, setState] = useState({ posts: [], loading: true, error: false });
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, "contentPosts"), where("plataformas", "array-contains", "tiktok")),
        (snap) => setState({ posts: snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter(onTikTok), loading: false, error: false }),
        (err) => {
          console.error("Erro lendo os posts do TikTok:", err);
          setState({ posts: [], loading: false, error: true });
        }
      ),
    []
  );
  return state;
}

function Badge({ post, now }) {
  const s = tkStatus(post);
  const due = isDue(post, now);
  return <span className={"tk-badge " + (due ? "due" : s)}>{due ? "Hora de postar" : TK_STATES[s]}</span>;
}

function Tile({ post, now, clean, onOpen }) {
  const t = post.tiktok;
  const cover = tkCover(post);
  const live = tkStatus(post) === "publicado";
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [cover]);
  return (
    <button type="button" className="tk-tile" onClick={() => onOpen(post.id)} aria-label={titleOf(post)}>
      {cover && !broken ? <img src={cover} alt="" loading="lazy" onError={() => setBroken(true)} /> : <span className="tk-tile-empty">{titleOf(post)}</span>}
      <span className="tk-tile-top">
        {t.fixado && <span className="tk-pinned">Fixado</span>}
        {!clean && <Badge post={post} now={now} />}
      </span>
      <span className="tk-tile-bottom">
        {live || clean ? (
          <>
            <T name="play" size={14} /> {countText(live ? t.visualizacoes : 0)}
          </>
        ) : (
          <>
            <T name="clock" size={13} /> {t.agendadoPara ? shortDate(t.agendadoPara) : "Sem data"}
          </>
        )}
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- player com a interface simulada
function Player({ post, form, brand }) {
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [overlay, setOverlay] = useState(true);
  const [more, setMore] = useState(false);
  const url = videoOf(post);
  const caption = fullCaption(form.legenda, parseTags(form.tags));
  function toggle() {
    const v = video.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }
  return (
    <div className="tk-player-col">
      <div className="tk-player">
        {url ? (
          <video
            ref={video}
            src={url}
            poster={tkCover({ ...post, tiktok: { ...post.tiktok, capaUrl: form.capaUrl, capaMs: form.capaMs } }, 720) || undefined}
            autoPlay
            loop
            muted={muted}
            playsInline
            onClick={toggle}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        ) : (
          <div className="tk-player-empty">Este post está sem vídeo</div>
        )}
        {url && !playing && (
          <button type="button" className="tk-bigplay" onClick={toggle} aria-label="Reproduzir">
            <T name="play" size={44} />
          </button>
        )}
        {overlay && (
          <div className="tk-ui">
            <div className="tk-ui-tabs">
              <span>Seguindo</span>
              <b>Para você</b>
            </div>
            <div className="tk-ui-safe" />
            <div className="tk-ui-side">
              <span className="tk-ui-avatar">
                <img src={brand.avatar} alt="" />
                <i>+</i>
              </span>
              <span><T name="heart" size={30} />{countText(0)}</span>
              <span><T name="comment" size={30} />0</span>
              <span><T name="save" size={28} />0</span>
              <span><T name="share" size={30} />0</span>
              <span className={"tk-ui-disc" + (playing ? " spin" : "")}><img src={brand.avatar} alt="" /></span>
            </div>
            <div className="tk-ui-bottom">
              <b>@{brand.handle}</b>
              <p className={more ? "open" : ""}>{caption || "Sem legenda"}</p>
              {caption.length > 70 && (
                <button type="button" onClick={() => setMore((v) => !v)}>
                  {more ? "menos" : "mais"}
                </button>
              )}
              <span className="tk-ui-audio"><T name="note" size={13} /> som original - {brand.name}</span>
            </div>
            <div className="tk-ui-nav"><span>Início</span><span>Amigos</span><i>+</i><span>Mensagens</span><span>Perfil</span></div>
          </div>
        )}
      </div>
      <div className="tk-player-tools">
        <button type="button" onClick={toggle} disabled={!url}>{playing ? "Pausar" : "Reproduzir"}</button>
        <button type="button" onClick={() => setMuted((v) => !v)} disabled={!url} aria-pressed={!muted}>
          <T name={muted ? "mute" : "sound"} size={16} /> {muted ? "Ligar som" : "Sem som"}
        </button>
        <button type="button" className={overlay ? "on" : ""} onClick={() => setOverlay((v) => !v)} aria-pressed={overlay}>
          Área segura
        </button>
      </div>
      {overlay && <p className="tk-note">A linha tracejada é a área livre aproximada. Ela varia um pouco conforme o celular e o tamanho da legenda.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- post aberto: player + edição + aprovação
function Viewer({ post, brand, auto, pinnedCount, onClose, onToast }) {
  const { user, profile } = useAuth();
  const t = post.tiktok;
  const toForm = () => ({
    legenda: t.legenda || "",
    tags: tagsText(t.hashtags),
    capaUrl: t.capaUrl || null,
    capaMs: t.capaMs ?? null,
    agendadoPara: t.agendadoPara || "",
    fixado: !!t.fixado,
    visualizacoes: t.visualizacoes ?? "",
    url: t.url || "",
  });
  const [form, setForm] = useState(toForm);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(0);
  const coverInput = useRef(null);
  const videoInput = useRef(null);
  const status = tkStatus(post);
  const shared = onInstagram(post);
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm());
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const content = () => ({
    legenda: form.legenda.trim(),
    hashtags: parseTags(form.tags),
    capaUrl: form.capaUrl,
    capaMs: form.capaMs,
    agendadoPara: form.agendadoPara,
    fixado: form.fixado,
    visualizacoes: form.visualizacoes === "" ? null : Number(form.visualizacoes),
    url: safeLink(form.url) || null,
  });
  const total = fullCaption(form.legenda, parseTags(form.tags)).length;
  const url = videoOf(post);

  const tryClose = useCallback(() => {
    if (busy || (dirty && !confirm("Fechar sem salvar as mudanças?"))) return;
    onClose();
  }, [busy, dirty, onClose]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && tryClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [tryClose]);

  // Muda o post só se o status do TikTok ainda for o que está na tela: o robô pode ter acabado de enviar.
  const guarded = (change) =>
    runTransaction(db, async (tx) => {
      const snap = await tx.get(ref(post.id));
      if (!snap.exists() || (snap.data().tiktok?.status || "") !== (t.status || "")) throw new Error("mudou");
      change(tx);
    });
  const failText = (e, text) => (e.message === "mudou" ? "O status deste vídeo acabou de mudar. Confira e tente de novo." : text);

  // Grava só dentro de "tiktok": o status e a data do Instagram nunca mudam por aqui.
  async function write(fields, msg, kind = "") {
    if (busy) return;
    setError("");
    setBusy(kind || "salvar");
    try {
      await guarded((tx) => tx.update(ref(post.id), { ...Object.fromEntries(Object.entries(fields).map(([k, v]) => ["tiktok." + k, v])), updatedAt: serverTimestamp() }));
      onToast(msg);
    } catch (e) {
      console.error(e);
      setError(failText(e, "Não deu para salvar. Confira a conexão e tente de novo."));
    }
    setBusy("");
  }
  const clearApproval = { aprovadoPor: "", aprovadoEm: null, videoAprovado: null };

  function check(c) {
    if (form.fixado && !t.fixado && pinnedCount >= TK_MAX_PINNED) return `Dá para fixar no máximo ${TK_MAX_PINNED} vídeos.`;
    if (form.url && !c.url) return "O link do vídeo não é válido.";
    if (c.visualizacoes !== null && !(Number.isInteger(c.visualizacoes) && c.visualizacoes >= 0)) return "Visualizações precisa ser um número inteiro.";
    return "";
  }
  function save(extra = {}, msg = "Salvo") {
    const c = content();
    const bad = check(c);
    if (bad) return setError(bad);
    const s = extra.status || statusAfterEdit(post, c, nowLocalISO());
    const lost = !extra.status && ["aprovado", "agendado"].includes(status) && s === "pendente";
    write({ ...c, status: s, ...(["rascunho", "pendente"].includes(s) ? clearApproval : {}), ...extra }, lost ? "Salvo. Como o conteúdo mudou, precisa aprovar de novo." : msg);
  }
  function approve(mustDate = false) {
    const c = content();
    const reason = blockReason(post, c);
    if (reason) return setError(reason + ".");
    const now = nowLocalISO();
    if (mustDate && !(c.agendadoPara > now)) return setError("Escolha uma data e hora no futuro para agendar.");
    const s = approvedStatus(c.agendadoPara, now);
    save(
      { status: s, aprovadoPor: profile?.nickname || user?.email || "", aprovadoEm: serverTimestamp(), videoAprovado: url, erroMsg: null, bufferPostId: null, tentativasEnvio: 0 },
      s === "agendado" ? `Aprovado e agendado para ${shortDate(c.agendadoPara)}` : "Aprovado. Falta a data para entrar na fila do Buffer."
    );
  }
  async function remove() {
    if (busy || !confirm(shared ? "Tirar este vídeo do TikTok? O post do Instagram continua igual." : "Excluir este vídeo? Ele só existe no TikTok.")) return;
    setBusy("excluir");
    try {
      await guarded((tx) =>
        shared ? tx.update(ref(post.id), { tiktok: deleteField(), plataformas: ["instagram"], updatedAt: serverTimestamp() }) : tx.delete(ref(post.id))
      );
      onToast(shared ? "Tirado do TikTok. O Instagram não mudou." : "Vídeo excluído");
      onClose();
    } catch (e) {
      console.error(e);
      setError(failText(e, "Não deu para excluir. Tente de novo."));
      setBusy("");
    }
  }
  async function pickCover(file) {
    if (!file) return;
    setBusy("capa");
    try {
      const r = await uploadImage(await shrinkImage(file, 1080), FOLDER);
      set("capaUrl", r.url);
    } catch (e) {
      setError(e.message);
    }
    setBusy("");
  }
  async function swapVideo(file) {
    if (!file) return;
    const bad = videoProblem(file);
    if (bad) return setError(bad);
    setBusy("video");
    setError("");
    try {
      const r = await uploadFile(file, FOLDER);
      await updateDoc(ref(post.id), { media: [{ url: r.url, publicId: r.publicId, type: "video" }], "tiktok.capaMs": null, updatedAt: serverTimestamp() });
      set("capaMs", null);
      onToast("Vídeo trocado");
    } catch (e) {
      setError(e.message);
    }
    setBusy("");
  }
  async function toInstagram() {
    const now = nowLocalISO();
    let when = form.agendadoPara;
    if (!(when > now)) {
      const d = new Date(Date.now() + 864e5);
      when = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) + "T18:30";
    }
    if (!confirm(`Criar também no Instagram, como pendente, para ${longDate(when)}?`)) return;
    setBusy("instagram");
    try {
      await updateDoc(ref(post.id), {
        plataformas: ["instagram", "tiktok"],
        scheduledAt: when,
        status: "pendente",
        posted: false,
        pinned: false,
        format: "reels",
        caption: fullCaption(form.legenda, parseTags(form.tags)),
        updatedAt: serverTimestamp(),
      });
      onToast("Criado no Instagram como pendente");
    } catch (e) {
      console.error(e);
      setError("Não deu para levar ao Instagram. Tente de novo.");
    }
    setBusy("");
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(fullCaption(form.legenda, parseTags(form.tags)));
      onToast("Legenda copiada");
    } catch {
      setError("O navegador não deixou copiar. Selecione a legenda e copie à mão.");
    }
  }
  const approved = ["aprovado", "agendado"].includes(status);
  const locked = TK_LOCKED.includes(status);
  const open = ["rascunho", "pendente", "erro"].includes(status);

  return createPortal(
    <div className="tk-backdrop" onClick={tryClose}>
      <div className="tk-viewer" role="dialog" aria-modal="true" aria-label={titleOf(post)} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="tk-close" onClick={tryClose} aria-label="Fechar"><T name="x" size={20} /></button>
        <Player post={post} form={form} brand={brand} />
        <div className="tk-panel">
          <div className="tk-panel-head">
            <h3>{titleOf(post)}</h3>
            <div className="tk-row">
              <Badge post={post} now={nowLocalISO()} />
              <span className="tk-muted">{shared ? "Também no Instagram" : "Só no TikTok"}</span>
            </div>
            {(approved || locked) && t.aprovadoPor && <p className="tk-muted">Aprovado por {t.aprovadoPor}</p>}
            {status === "erro" && t.erroMsg && <p className="tk-error">{t.erroMsg}</p>}
          </div>

          {approved && (
            <div className="tk-manual">
              {status === "agendado" && auto ? (
                <p><b>Vai para o Buffer até 24 h antes.</b> O Buffer publica em {longDate(t.agendadoPara)}.</p>
              ) : status === "aprovado" && auto ? (
                <p><b>Falta uma data futura.</b> Sem ela, o vídeo não vai para o Buffer.</p>
              ) : (
                <p><b>O envio automático não está ligado.</b> {status === "agendado" ? `Em ${longDate(t.agendadoPara)}, poste` : "Poste"} pelo celular e marque aqui.</p>
              )}
              <div className="tk-row">
                <button type="button" className="tk-btn" onClick={copy}>Copiar legenda</button>
                {url && <a className="tk-btn" href={downloadUrl(url)} target="_blank" rel="noreferrer">Baixar vídeo</a>}
                <button type="button" className="tk-btn primary" disabled={!!busy || dirty} title={dirty ? "Salve as mudanças antes" : ""} onClick={() => write({ status: "publicado", publicadoEm: serverTimestamp() }, "Marcado como publicado")}>
                  Marcar como publicado
                </button>
              </div>
              {status === "agendado" && (
                <p>
                  Código do post: <button type="button" className="tk-code" title="Copiar" onClick={() => navigator.clipboard?.writeText(post.id).then(() => onToast("Código copiado"), () => {})}>{post.id}</button>
                </p>
              )}
            </div>
          )}
          {locked && (
            <div className="tk-manual">
              {status === "enviado_buffer" && <p><b>Na fila do Buffer.</b> Ele publica em {longDate(t.agendadoPara)}. Para mudar algo, cancele o envio primeiro.</p>}
              {status === "enviando" && <p><b>Enviando para o Buffer.</b> Aguarde alguns minutos.</p>}
              {status === "cancelar" && <p><b>Cancelamento pedido.</b> Ele acontece na próxima rodada do robô. Se faltar pouco para o horário, apague também direto no Buffer.</p>}
              {status === "enviado_buffer" && (
                <div className="tk-row">
                  <button type="button" className="tk-btn" disabled={!!busy} onClick={() => confirm("Tirar da fila do Buffer? O vídeo volta para rascunho.") && write({ status: "cancelar" }, "Cancelamento pedido")}>Cancelar envio</button>
                  <a className="tk-btn" href="https://publish.buffer.com" target="_blank" rel="noreferrer">Abrir o Buffer</a>
                </div>
              )}
            </div>
          )}

          <fieldset className="tk-lock" disabled={locked}>
          <label className="tk-field">
            <span>Legenda do TikTok <em className={total > TK_CAPTION_MAX ? "over" : ""}>{total}/{TK_CAPTION_MAX}</em></span>
            <textarea rows={5} value={form.legenda} onChange={(e) => set("legenda", e.target.value)} placeholder="Separada da legenda do Instagram" />
          </label>
          <label className="tk-field">
            <span>Hashtags</span>
            <input value={form.tags} onChange={(e) => set("tags", e.target.value)} onBlur={() => set("tags", tagsText(parseTags(form.tags)))} placeholder="#academia #site" />
          </label>

          <div className="tk-field">
            <span>Capa</span>
            <div className="tk-cover">
              {(form.capaUrl || url) && <img src={form.capaUrl || frameUrl(url, form.capaMs, 160)} alt="Capa atual" />}
              <div>
                <button type="button" className="tk-btn" onClick={() => coverInput.current?.click()} disabled={!!busy}>{busy === "capa" ? "Enviando…" : "Escolher imagem"}</button>
                {form.capaUrl && <button type="button" className="tk-btn" onClick={() => set("capaUrl", null)}>Usar quadro do vídeo</button>}
                {duration > 0 && (
                    <label className="tk-frame">
                      Quadro: {((form.capaMs || 0) / 1000).toFixed(1).replace(".", ",")} s
                      <input type="range" min="0" max={Math.max(0, Math.floor(duration * 1000) - 100)} step="100" value={form.capaMs || 0} onChange={(e) => set("capaMs", Number(e.target.value))} />
                    </label>
                )}
                {form.capaUrl && <small className="tk-muted">A imagem aparece só aqui na grade. No TikTok, a capa será o quadro escolhido acima.</small>}
              </div>
              <input ref={coverInput} type="file" accept="image/*" hidden onChange={(e) => { pickCover(e.target.files?.[0]); e.target.value = ""; }} />
              {url && <video src={url} preload="metadata" muted hidden onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)} />}
            </div>
          </div>

          <div className="tk-two">
            <label className="tk-field">
              <span>Data e hora (Brasília)</span>
              <input type="datetime-local" value={form.agendadoPara} onChange={(e) => set("agendadoPara", e.target.value)} />
            </label>
            <p className="tk-muted tk-hint">Para sair pelo Buffer, o vídeo precisa estar aprovado e ter data futura.</p>
          </div>
          <label className="tk-checkline">
            <input type="checkbox" className="ig-check" checked={form.fixado} onChange={(e) => set("fixado", e.target.checked)} /> Fixado no perfil
          </label>
          {status === "publicado" && (
            <div className="tk-two">
              <label className="tk-field"><span>Visualizações</span><input type="number" min="0" inputMode="numeric" value={form.visualizacoes} onChange={(e) => set("visualizacoes", e.target.value)} /></label>
              <label className="tk-field"><span>Link do vídeo</span><input value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="tiktok.com/@…" /></label>
            </div>
          )}
          </fieldset>

          {error && <p className="tk-error" role="alert">{error}</p>}
          <div className="tk-actions">
            {open && <button type="button" className="tk-btn primary" disabled={!!busy} onClick={() => approve()}>Aprovar TikTok</button>}
            {status !== "publicado" && !locked && <button type="button" className="tk-btn" disabled={!!busy} onClick={() => approve(true)}>Agendar</button>}
            {status === "rascunho" && <button type="button" className="tk-btn" disabled={!!busy} onClick={() => save({ status: "pendente" }, "Enviado para aprovação")}>Pedir aprovação</button>}
            {status !== "rascunho" && status !== "publicado" && !locked && (
              <button type="button" className="tk-btn" disabled={!!busy} onClick={() => save({ status: "rascunho", ...clearApproval }, "Voltou para rascunho")}>Pedir ajuste</button>
            )}
            {status === "publicado" && (
              <button type="button" className="tk-btn" disabled={!!busy || dirty} onClick={() => write({ status: "aprovado", publicadoEm: null, videoAprovado: url }, "Voltou para aprovado")}>Não foi publicado</button>
            )}
            <button type="button" className={"tk-btn" + (dirty ? " primary" : "")} disabled={!!busy || !dirty} onClick={() => save()}>{busy === "salvar" ? "Salvando…" : "Salvar"}</button>
          </div>
          <div className="tk-more">
            {!shared && url && <button type="button" onClick={toInstagram} disabled={!!busy}>Usar também no Instagram</button>}
            {!shared && !locked && <button type="button" onClick={() => videoInput.current?.click()} disabled={!!busy}>{busy === "video" ? "Enviando vídeo…" : "Trocar vídeo"}</button>}
            <button type="button" className="danger" onClick={remove} disabled={!!busy || locked} title={locked ? "Cancele o envio antes de excluir" : ""}>Excluir do TikTok</button>
            <input ref={videoInput} type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={(e) => { swapVideo(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

const videoProblem = (file) =>
  !file.type.startsWith("video/") ? "Escolha um arquivo de vídeo." : file.size > VIDEO_MAX_MB * 1024 * 1024 ? `O vídeo passa de ${VIDEO_MAX_MB} MB, o limite do plano atual.` : "";

// ---------------------------------------------------------------- janelas: reaproveitar, fila e perfil
function Sheet({ title, onClose, children, footer }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div className="tk-backdrop" onClick={onClose}>
      <div className="tk-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="tk-sheet-head">
          <h3>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Fechar"><T name="x" size={18} /></button>
        </div>
        <div className="tk-sheet-body">{children}</div>
        {footer && <div className="tk-sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

function ReuseSheet({ onClose, onPicked }) {
  const { data: posts, loading } = useCollection("contentPosts", "scheduledAt", "desc");
  const list = posts.filter((p) => videoOf(p) && !onTikTok(p));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function pick(p) {
    if (busy) return;
    setBusy(p.id);
    try {
      await updateDoc(ref(p.id), { plataformas: ["instagram", "tiktok"], tiktok: fromInstagram(p), updatedAt: serverTimestamp() });
      onPicked(p.id);
    } catch (e) {
      console.error(e);
      setError("Não deu para enviar. Tente de novo.");
      setBusy("");
    }
  }
  return (
    <Sheet title="Reaproveitar do Instagram" onClose={onClose}>
      <p className="tk-muted">Usa o mesmo vídeo, sem enviar de novo. Entra como rascunho e o Instagram não muda.</p>
      {error && <p className="tk-error">{error}</p>}
      {!loading && !list.length && <p className="tk-none">Todos os vídeos do Instagram já estão no TikTok.</p>}
      <div className="tk-list">
        {list.map((p) => (
          <button type="button" key={p.id} className="tk-item" onClick={() => pick(p)} disabled={!!busy}>
            <img src={p.coverUrl || frameUrl(videoOf(p), 0, 120)} alt="" loading="lazy" />
            <span><b>{titleOf(p)}</b><small>Instagram: {shortDate(p.scheduledAt)}</small></span>
            <em>{busy === p.id ? "Enviando…" : "Usar"}</em>
          </button>
        ))}
      </div>
    </Sheet>
  );
}

function QueueSheet({ posts, onClose, onOpen, onToast }) {
  const { user, profile } = useAuth();
  const list = sortTikTok(posts.filter((p) => tkStatus(p) === "pendente")).reverse();
  const [off, setOff] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = list.filter((p) => !blockReason(p) && !off.has(p.id));
  async function approve(items) {
    if (!items.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const now = nowLocalISO();
      for (let i = 0; i < items.length; i += 400) {
        const batch = writeBatch(db);
        for (const p of items.slice(i, i + 400))
          batch.update(ref(p.id), {
            "tiktok.status": approvedStatus(p.tiktok.agendadoPara, now),
            "tiktok.aprovadoPor": profile?.nickname || user?.email || "",
            "tiktok.aprovadoEm": serverTimestamp(),
            "tiktok.videoAprovado": videoOf(p),
            "tiktok.erroMsg": null,
            "tiktok.bufferPostId": null,
            "tiktok.tentativasEnvio": 0,
            updatedAt: serverTimestamp(),
          });
        await batch.commit();
      }
      onToast(items.length === 1 ? "1 vídeo aprovado" : `${items.length} vídeos aprovados`);
      if (items.length === list.length) onClose();
    } catch (e) {
      console.error(e);
      setError("Não deu para aprovar. Confira a conexão e tente de novo.");
    }
    setBusy(false);
  }
  return (
    <Sheet
      title="Aprovar para o TikTok"
      onClose={onClose}
      footer={list.length > 0 && <button type="button" className="tk-btn primary" disabled={busy || !chosen.length} onClick={() => approve(chosen)}>{busy ? "Aprovando…" : `Aprovar ${chosen.length} de ${list.length}`}</button>}
    >
      <p className="tk-muted">Vale só para o TikTok. A aprovação do Instagram continua separada.</p>
      {error && <p className="tk-error">{error}</p>}
      {!list.length && <p className="tk-none">Nenhum vídeo esperando aprovação.</p>}
      <div className="tk-list">
        {list.map((p) => {
          const reason = blockReason(p);
          return (
            <div key={p.id} className="tk-item">
              <input
                type="checkbox"
                className="ig-check"
                aria-label={"Selecionar " + titleOf(p)}
                checked={!reason && !off.has(p.id)}
                disabled={!!reason || busy}
                onChange={() => setOff((s) => { const n = new Set(s); n.has(p.id) ? n.delete(p.id) : n.add(p.id); return n; })}
              />
              <button type="button" className="tk-item-open" onClick={() => onOpen(p.id)}>
                {tkCover(p, 120) ? <img src={tkCover(p, 120)} alt="" loading="lazy" /> : <i />}
                <span><b>{titleOf(p)}</b><small className={reason ? "bad" : ""}>{reason || (p.tiktok.agendadoPara ? shortDate(p.tiktok.agendadoPara) : "Sem data")}</small></span>
              </button>
              <button type="button" className="tk-btn" disabled={!!reason || busy} onClick={() => approve([p])}>Aprovar</button>
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

function ProfileSheet({ brand, onClose, onToast }) {
  const [form, setForm] = useState({ avatar: brand.avatar, name: brand.name, handle: brand.handle, bio: brand.bio, link: brand.link, following: brand.following, followers: brand.followers, likes: brand.likes });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  async function pick(f) {
    if (!f) return;
    setBusy(true);
    try {
      const r = await uploadImage(await shrinkImage(f, 600), FOLDER + "/perfil");
      setForm((x) => ({ ...x, avatar: r.url }));
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  async function save(e) {
    e.preventDefault();
    if (form.link && !safeLink(form.link)) return setError("O link não é válido.");
    setBusy(true);
    try {
      await setDoc(doc(db, "settings", "tiktokProfile"), { ...form, name: form.name.trim() || "Landora", handle: form.handle.trim().replace(/^@/, "") || "landora.ag" }, { merge: true });
      onToast("Perfil do TikTok salvo");
      onClose();
    } catch (err) {
      console.error(err);
      setError("Não deu para salvar. Tente de novo.");
      setBusy(false);
    }
  }
  return (
    <Sheet title="Editar perfil do TikTok" onClose={onClose}>
      <form onSubmit={save} className="tk-form">
        <div className="tk-row">
          <img className="tk-form-avatar" src={form.avatar} alt="" />
          <button type="button" className="tk-btn" onClick={() => file.current?.click()} disabled={busy}>Trocar foto</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
        </div>
        <div className="tk-two">
          <label className="tk-field"><span>Nome</span><input value={form.name} onChange={set("name")} maxLength={30} /></label>
          <label className="tk-field"><span>Usuário</span><input value={form.handle} onChange={set("handle")} /></label>
        </div>
        <label className="tk-field"><span>Bio <em>{form.bio.length}/80</em></span><textarea rows={3} maxLength={80} value={form.bio} onChange={set("bio")} /></label>
        <label className="tk-field"><span>Link</span><input value={form.link} onChange={set("link")} placeholder="landora.com.br" /></label>
        <div className="tk-three">
          <label className="tk-field"><span>Seguindo</span><input inputMode="numeric" value={form.following} onChange={set("following")} placeholder="0" /></label>
          <label className="tk-field"><span>Seguidores</span><input inputMode="numeric" value={form.followers} onChange={set("followers")} placeholder="0" /></label>
          <label className="tk-field"><span>Curtidas</span><input inputMode="numeric" value={form.likes} onChange={set("likes")} placeholder="0" /></label>
        </div>
        <p className="tk-muted">Os números são digitados à mão até conectarmos a API.</p>
        {error && <p className="tk-error">{error}</p>}
        <button className="tk-btn primary" disabled={busy}>Salvar</button>
      </form>
    </Sheet>
  );
}

// ---------------------------------------------------------------- aba
const VIEWS = [
  { key: "grade", label: "Todos os vídeos", icon: "grid", match: () => true },
  { key: "fixados", label: "Fixados", icon: "pin", match: (p) => p.tiktok.fixado },
  { key: "agendados", label: "Aprovados e agendados", icon: "clock", match: (p) => ["aprovado", "agendado", ...TK_LOCKED].includes(tkStatus(p)) },
  { key: "rascunhos", label: "Rascunhos e pendentes", icon: "draft", match: (p) => ["rascunho", "pendente", "erro"].includes(tkStatus(p)) },
  { key: "publicados", label: "Publicados", icon: "check", match: (p) => tkStatus(p) === "publicado" },
];

export default function Tiktok({ initialOpen = null }) {
  const { user, profile } = useAuth();
  const { posts, loading, error: loadError } = useTikTokPosts();
  const { data: settings } = useCollection("settings");
  const [view, setView] = useState("grade");
  const [clean, setClean] = useState(false);
  const [withNext, setWithNext] = useState(true);
  const [openId, setOpenId] = useState(initialOpen);
  const [sheet, setSheet] = useState(""); // "" | reuse | queue | profile
  const [uploading, setUploading] = useState(false);
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(nowLocalISO);
  const timer = useRef(null);
  const fileRef = useRef(null);
  const closeSheet = useCallback(() => setSheet(""), []);
  const closeViewer = useCallback(() => setOpenId(null), []);

  useEffect(() => {
    const i = setInterval(() => setNow(nowLocalISO()), 30000);
    return () => clearInterval(i);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  const showToast = useCallback((text) => {
    setToast(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 3200);
  }, []);

  const s = settings.find((x) => x.id === "tiktokProfile") || {};
  const brand = {
    avatar: s.avatar || "/icone.png",
    name: s.name || "Landora",
    handle: s.handle || "landora.ag",
    bio: s.bio ?? "Landing pages e sistemas\nque vendem por você.",
    link: s.link || "",
    following: s.following || "",
    followers: s.followers || "",
    likes: s.likes || "",
  };
  const link = safeLink(brand.link);
  // O robô grava a última rodada real. Sem rodada recente, o app avisa para postar à mão.
  const lastRun = settings.find((x) => x.id === "tiktokBuffer")?.ultimaRodada?.toMillis?.() || 0;
  const auto = Date.now() - lastRun < 8 * 36e5;
  const shown = useMemo(() => (clean ? publicGrid(posts, withNext) : sortTikTok(posts.filter(VIEWS.find((v) => v.key === view).match))), [posts, clean, withNext, view]);
  const pending = posts.filter((p) => tkStatus(p) === "pendente").length;
  const due = posts.filter((p) => isDue(p, now)).length;
  const opened = posts.find((p) => p.id === openId);

  async function create(file) {
    if (!file) return;
    const bad = videoProblem(file);
    if (bad) return showToast(bad);
    setUploading(true);
    try {
      const r = await uploadFile(file, FOLDER);
      // Sem "status" e sem "scheduledAt" de propósito: ver lib/tiktok.js.
      const d = await addDoc(collection(db, "contentPosts"), {
        title: file.name.replace(/\.[^.]+$/, "").slice(0, 120),
        media: [{ url: r.url, publicId: r.publicId, type: "video" }],
        format: "reels",
        plataformas: ["tiktok"],
        tiktok: newTikTok(),
        likes: [],
        comments: [],
        createdBy: user.uid,
        createdByNickname: profile?.nickname || "",
        createdAt: serverTimestamp(),
      });
      setOpenId(d.id);
    } catch (e) {
      console.error(e);
      showToast(e.message || "Não deu para enviar o vídeo.");
    }
    setUploading(false);
  }

  return (
    <div className="tk-page">
      <div className="tk-toolbar">
        {!clean ? (
          <>
            <button type="button" className="tk-btn primary" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? "Enviando vídeo…" : "Novo vídeo"}</button>
            <button type="button" className="tk-btn" onClick={() => setSheet("reuse")}>Reaproveitar do Instagram</button>
            <button type="button" className="tk-btn" onClick={() => setSheet("queue")}>Aprovar pendentes{pending > 0 && <b className="tk-count">{pending}</b>}</button>
            <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,video/webm" hidden onChange={(e) => { create(e.target.files?.[0]); e.target.value = ""; }} />
          </>
        ) : (
          <div className="tk-seg">
            <button type="button" className={!withNext ? "on" : ""} onClick={() => setWithNext(false)}>Hoje</button>
            <button type="button" className={withNext ? "on" : ""} onClick={() => setWithNext(true)}>Com os próximos</button>
          </div>
        )}
        <button type="button" className={"tk-btn end" + (clean ? " on" : "")} aria-pressed={clean} onClick={() => setClean((v) => !v)}>{clean ? "Voltar ao painel" : "Ver como o público"}</button>
      </div>
      {!clean && due > 0 && (
        <button type="button" className="tk-due" onClick={() => setView("agendados")}>
          {due === 1 ? "1 vídeo já passou" : `${due} vídeos já passaram`} da hora. {auto ? "O robô confere na próxima rodada e avisa se algo falhar." : "O envio automático não está ligado: poste pelo celular e marque como publicado."}
        </button>
      )}

      <header className="tk-profile">
        <img className="tk-avatar" src={brand.avatar} alt="Foto do perfil" />
        <h2>{brand.name}</h2>
        <p className="tk-handle">@{brand.handle}</p>
        <div className="tk-stats">
          <span><b>{countText(brand.following)}</b>Seguindo</span>
          <span><b>{countText(brand.followers)}</b>Seguidores</span>
          <span><b>{countText(brand.likes)}</b>Curtidas</span>
        </div>
        <button type="button" className="tk-edit" onClick={() => setSheet("profile")}>Editar perfil</button>
        {brand.bio && <p className="tk-bio">{brand.bio}</p>}
        {link && <a className="tk-link" href={link} target="_blank" rel="noreferrer"><T name="link" size={14} /> {brand.link.replace(/^https?:\/\//, "")}</a>}
      </header>

      <nav className="tk-tabs" aria-label="Filtro dos vídeos">
        {(clean ? VIEWS.slice(0, 1) : VIEWS).map((v) => (
          <button key={v.key} type="button" className={clean || view === v.key ? "on" : ""} onClick={() => setView(v.key)} title={v.label} aria-label={v.label} aria-pressed={clean || view === v.key}>
            <T name={v.icon} size={21} />
          </button>
        ))}
      </nav>

      {loading && <div className="tab-loading"><div className="spinner" /></div>}
      {loadError && <p className="tk-none">Não deu para carregar os vídeos. Confira a conexão e recarregue a página.</p>}
      {!loading && !loadError && !shown.length && (
        <div className="tk-none">
          <h3>{posts.length ? "Nenhum vídeo aqui" : "Monte a grade do TikTok"}</h3>
          <p>{posts.length ? "Escolha outra aba para ver os demais." : "Envie um vídeo novo ou reaproveite um Reel do Instagram."}</p>
        </div>
      )}
      <div className="tk-grid">
        {shown.map((p) => <Tile key={p.id} post={p} now={now} clean={clean} onOpen={setOpenId} />)}
      </div>

      {opened && <Viewer key={opened.id} post={opened} brand={brand} auto={auto} pinnedCount={posts.filter((p) => p.tiktok.fixado).length} onClose={closeViewer} onToast={showToast} />}
      {sheet === "reuse" && <ReuseSheet onClose={closeSheet} onPicked={(id) => { setSheet(""); setOpenId(id); }} />}
      {sheet === "queue" && <QueueSheet posts={posts} onClose={closeSheet} onOpen={(id) => { setSheet(""); setOpenId(id); }} onToast={showToast} />}
      {sheet === "profile" && <ProfileSheet brand={brand} onClose={closeSheet} onToast={showToast} />}
      {toast && createPortal(<div className="ig-toast" role="status">{toast}</div>, document.body)}
    </div>
  );
}
