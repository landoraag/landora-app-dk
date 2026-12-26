import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { db } from "../../lib/firebase";
import { useCollection } from "../../lib/useCollection";
import { useUrlAction } from "../Mobile";
import { useAuth } from "../../context/AuthContext";
import { uploadFile, uploadImage } from "../../lib/cloudinary";
import { shrinkImage } from "../../lib/image";
import Avatar from "../Avatar";
import {
  CAPTION_MAX,
  FORMATS,
  MAX_MEDIA,
  MAX_PINNED,
  WEEKDAYS_SHORT,
  captionParts,
  coverOf,
  dayKey,
  formatOf,
  imageThumb,
  longDate,
  monthName,
  newId,
  nowLocalISO,
  parseImport,
  sameKey,
  matchFileToPost,
  naturalCompare,
  dataUrlToFile,
  postStatus,
  QUEUE_STATES,
  queueStatus,
  canUnapprove,
  hasValidMedia,
  weekPending,
  minutesLate,
  LATE_MIN,
  relativeTime,
  shortDate,
  sortForGrid,
  toDate,
  videoThumb,
} from "../../lib/content";

import { fromInstagram, onTikTok, videoOf } from "../../lib/tiktok";
import Tiktok from "./Tiktok";
import Insights from "./Insights";

const FOLDER = "landora/conteudos";

// ---------------------------------------------------------------- ícones (traço, estilo Instagram)
function I({ name, size = 24, filled = false }) {
  const p = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  };
  switch (name) {
    case "heart":
      return (
        <svg {...p} fill={filled ? "currentColor" : "none"}>
          <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
        </svg>
      );
    case "comment":
      return (
        <svg {...p}>
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
      );
    case "send":
      return (
        <svg {...p}>
          <path d="m22 2-7 20-4-9-9-4Z" />
          <path d="M22 2 11 13" />
        </svg>
      );
    case "check":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="10" fill={filled ? "currentColor" : "none"} />
          <path d="m8 12 3 3 5-6" stroke={filled ? "#000" : "currentColor"} />
        </svg>
      );
    case "grid":
      return (
        <svg {...p}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
        </svg>
      );
    case "reels":
      return (
        <svg {...p}>
          <rect x="2" y="2" width="20" height="20" rx="5" />
          <path d="M2 8h20M8 2l3 6M14 2l3 6" />
          <path d="m10 12 5 3-5 3Z" fill="currentColor" />
        </svg>
      );
    case "feed":
      return (
        <svg {...p}>
          <rect x="3" y="3" width="18" height="7" rx="1.5" />
          <rect x="3" y="14" width="18" height="7" rx="1.5" />
        </svg>
      );
    case "calendar":
      return (
        <svg {...p}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      );
    case "carousel":
      return (
        <svg {...p} fill="currentColor" stroke="none">
          <path d="M8 2h11a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-1V8a3 3 0 0 0-3-3H5a3 3 0 0 1 3-3Z" opacity=".9" />
          <rect x="2" y="7" width="15" height="15" rx="3" />
        </svg>
      );
    case "play":
      return (
        <svg {...p} fill="currentColor" stroke="none">
          <path d="M7 4v16l13-8Z" />
        </svg>
      );
    case "pin":
      return (
        <svg {...p} fill="currentColor" stroke="none">
          <path d="M16 3a1 1 0 0 1 .7 1.7L15.4 6l2.6 5 1.3-1.3a1 1 0 0 1 1.4 1.4l-3.5 3.5 4.1 4.1a1 1 0 0 1-1.4 1.4l-4.1-4.1-3.5 3.5a1 1 0 0 1-1.4-1.4l1.3-1.3-5-2.6-1.3 1.3A1 1 0 0 1 3 13.3L13.3 3A1 1 0 0 1 16 3Z" />
        </svg>
      );
    case "clock":
      return (
        <svg {...p}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "more":
      return (
        <svg {...p} fill="currentColor" stroke="none">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      );
    case "left":
      return (
        <svg {...p}>
          <path d="m15 18-6-6 6-6" />
        </svg>
      );
    case "right":
      return (
        <svg {...p}>
          <path d="m9 18 6-6-6-6" />
        </svg>
      );
    case "x":
      return (
        <svg {...p}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case "plus":
      return (
        <svg {...p}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "image":
      return (
        <svg {...p}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="9" cy="9" r="2" />
          <path d="m21 15-5-5L5 21" />
        </svg>
      );
    case "eye":
      return (
        <svg {...p}>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case "upload":
      return (
        <svg {...p}>
          <path d="M12 15V3M7 8l5-5 5 5" />
          <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
        </svg>
      );
    case "note":
      return (
        <svg {...p}>
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" />
          <path d="M14 3v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case "trash":
      return (
        <svg {...p}>
          <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
          <path d="M10 11v6M14 11v6" />
        </svg>
      );
    case "star":
      return (
        <svg {...p} fill={filled ? "currentColor" : "none"}>
          <path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1Z" />
        </svg>
      );
    default:
      return null;
  }
}

// ---------------------------------------------------------------- ações no banco
async function toggleLike(post, uid) {
  const liked = (post.likes || []).includes(uid);
  await updateDoc(doc(db, "contentPosts", post.id), { likes: liked ? arrayRemove(uid) : arrayUnion(uid) });
}

async function addComment(post, user, profile, text) {
  const clean = text.trim();
  if (!clean) return;
  await updateDoc(doc(db, "contentPosts", post.id), {
    comments: arrayUnion({
      id: newId(),
      uid: user.uid,
      nickname: profile?.nickname || user.email,
      photoURL: profile?.photoURL || null,
      text: clean.slice(0, 1000),
      at: Date.now(),
    }),
  });
}

async function removeComment(post, c) {
  await updateDoc(doc(db, "contentPosts", post.id), { comments: arrayRemove(c) });
}

async function swapDates(a, b) {
  const batch = writeBatch(db);
  batch.update(doc(db, "contentPosts", a.id), { scheduledAt: b.scheduledAt, updatedAt: serverTimestamp() });
  batch.update(doc(db, "contentPosts", b.id), { scheduledAt: a.scheduledAt, updatedAt: serverTimestamp() });
  await batch.commit();
}

// ---------------------------------------------------------------- carrossel de mídia
function MediaCarousel({ post, onDoubleTap, fit = "cover", autoPlay = false, onAddMedia }) {
  const media = post.media || [];
  const [i, setI] = useState(0);
  const [drag, setDrag] = useState(0); // px que o dedo/mouse arrastou
  const [dragging, setDragging] = useState(false);
  const [burst, setBurst] = useState(0);
  const boxRef = useRef(null);
  const g = useRef(null); // gesto em andamento
  const lastTap = useRef(0);
  const isReels = formatOf(post) === "reels";

  useEffect(() => setI(0), [post.id]);
  const idx = Math.min(i, Math.max(0, media.length - 1));
  const go = (n) => setI(Math.max(0, Math.min(media.length - 1, n)));

  // já deixa as imagens do carrossel baixadas (a próxima aparece na hora)
  useEffect(() => {
    media.forEach((m) => {
      if (m.type !== "video" && m.url) {
        const im = new Image();
        im.decoding = "async";
        im.src = imageThumb(m.url, 1080);
      }
    });
  }, [post.id, media.length]); // eslint-disable-line react-hooks/exhaustive-deps

  function like() {
    setBurst((b) => b + 1);
    onDoubleTap?.();
  }

  function onPointerDown(e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest("button, video")) return;
    g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, axis: null, w: boxRef.current?.offsetWidth || 1 };
  }
  function onPointerMove(e) {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (s.axis === "x" && media.length > 1) {
        setDragging(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
    }
    if (s.axis !== "x" || media.length < 2) return;
    // nas pontas, resiste (como no Instagram)
    const edge = (idx === 0 && dx > 0) || (idx === media.length - 1 && dx < 0);
    setDrag(edge ? dx / 3 : dx);
  }
  function onPointerUp(e) {
    const s = g.current;
    g.current = null;
    if (!s) return;
    if (!s.axis) {
      // toque simples: dois toques = curtir
      const now = Date.now();
      if (now - lastTap.current < 300) {
        like();
        lastTap.current = 0;
      } else lastTap.current = now;
      return;
    }
    if (s.axis === "x" && media.length > 1) {
      const dx = e.clientX - s.x;
      if (dx < -s.w * 0.18) go(idx + 1);
      else if (dx > s.w * 0.18) go(idx - 1);
    }
    setDragging(false);
    setDrag(0);
  }

  return (
    <div
      ref={boxRef}
      className={"ig-media" + (isReels ? " reels" : "") + (fit === "contain" ? " contain" : "") + (dragging ? " dragging" : "")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {!media.length && (
        <div className="ig-media-empty">
          <I name={isReels ? "reels" : "image"} size={44} />
          <span>Esse post ainda não tem mídia</span>
          {onAddMedia && (
            <button
              type="button"
              className="ig-btn-blue"
              onClick={(e) => {
                e.stopPropagation();
                onAddMedia();
              }}
            >
              <I name="plus" size={16} /> Adicionar vídeo ou imagens
            </button>
          )}
        </div>
      )}

      {media.length > 0 && (
        <div
          className="ig-track"
          style={{
            transform: `translate3d(calc(${-idx * 100}% + ${drag}px), 0, 0)`,
            transition: dragging ? "none" : "transform .38s cubic-bezier(.22,.8,.24,1)",
          }}
        >
          {media.map((m, k) => (
            <div className="ig-slide" key={m.url + k} aria-hidden={k !== idx}>
              {m.type === "video" ? (
                k === idx ? (
                  <video
                    src={m.url}
                    poster={(post.coverUrl && k === 0 ? imageThumb(post.coverUrl, 1080) : videoThumb(m.url, 1080)) || undefined}
                    controls
                    playsInline
                    loop
                    preload="auto"
                    muted={autoPlay}
                    autoPlay={autoPlay}
                    onDoubleClick={like}
                  />
                ) : (
                  <img src={videoThumb(m.url, 1080) || m.url} alt="" draggable={false} />
                )
              ) : (
                <img src={imageThumb(m.url, 1080)} alt="" draggable={false} decoding="async" loading="eager" />
              )}
            </div>
          ))}
        </div>
      )}

      {burst > 0 && (
        <span key={burst} className="ig-burst">
          <I name="heart" size={96} filled />
        </span>
      )}

      {media.length > 1 && (
        <>
          <span className="ig-counter">
            {idx + 1}/{media.length}
          </span>
          {idx > 0 && (
            <button type="button" className="ig-nav left" onClick={() => go(idx - 1)} aria-label="Anterior">
              <I name="left" size={18} />
            </button>
          )}
          {idx < media.length - 1 && (
            <button type="button" className="ig-nav right" onClick={() => go(idx + 1)} aria-label="Próxima">
              <I name="right" size={18} />
            </button>
          )}
          <div className="ig-dots">
            {media.map((_, k) => (
              <span key={k} className={k === idx ? "on" : ""} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- partes do post
function Caption({ text, nick, clamp = false }) {
  const [open, setOpen] = useState(!clamp);
  if (!text) return null;
  const long = text.length > 125 || text.split("\n").length > 2;
  const shown = open || !long ? text : text.slice(0, 120).split("\n").slice(0, 2).join("\n");
  return (
    <div className="ig-caption">
      <b>{nick}</b>{" "}
      {captionParts(shown).map((p, k) =>
        p.tag ? (
          <span key={k} className="ig-tag">
            {p.t}
          </span>
        ) : (
          <span key={k}>{p.t}</span>
        )
      )}
      {!open && long && (
        <>
          … <button type="button" className="ig-more-btn" onClick={() => setOpen(true)}>mais</button>
        </>
      )}
    </div>
  );
}

function LikesLine({ post, usersById, uid }) {
  const likes = post.likes || [];
  if (!likes.length) return <div className="ig-likes muted">Seja o primeiro a curtir</div>;
  const names = likes.map((id) => (id === uid ? "você" : usersById[id]?.nickname || "alguém"));
  return (
    <div className="ig-likes">
      {likes.length === 1 ? (
        <>
          Curtido por <b>{names[0]}</b>
        </>
      ) : (
        <>
          Curtido por <b>{names[0]}</b> e <b>{likes.length - 1 === 1 ? names[1] : `outras ${likes.length - 1} pessoas`}</b>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- fila de publicação
// Voltar um post aprovado (ou com erro) para pendente. Os campos que o publicador grava
// (igMediaId, publicadoEm, tentativas, erroMsg) ficam como estão: servem de histórico.
async function unapprove(post) {
  await updateDoc(doc(db, "contentPosts", post.id), {
    status: "pendente",
    aprovadoEm: deleteField(),
    aprovadoPor: deleteField(),
    updatedAt: serverTimestamp(),
  });
}

function QueueBadge({ post, compact = false }) {
  const s = queueStatus(post);
  const info = QUEUE_STATES[s];
  const tip = s === "erro" && post.erroMsg ? `${info.hint}: ${post.erroMsg}` : info.hint;
  return (
    <span className={"ig-q ig-q-" + s + (compact ? " compact" : "")} title={tip}>
      <span className="ig-q-dot" aria-hidden="true" />
      {info.label}
    </span>
  );
}

function StatusChip({ post }) {
  const s = postStatus(post);
  return <span className={"ig-status " + s.key}>{s.label}</span>;
}

function ActionsRow({ post, uid, onComment, onToast }) {
  const liked = (post.likes || []).includes(uid);
  async function copyCaption() {
    try {
      await navigator.clipboard.writeText(post.caption || "");
      onToast?.("Legenda copiada");
    } catch {
      onToast?.("Não deu para copiar");
    }
  }
  const isPosted = !!post.posted || queueStatus(post) === "postado";
  async function togglePosted() {
    if (queueStatus(post) === "publicando") {
      onToast?.("Esse post está sendo publicado agora. Espere terminar.");
      return;
    }
    await updateDoc(doc(db, "contentPosts", post.id), {
      posted: !isPosted,
      status: isPosted ? "pendente" : "postado",
      updatedAt: serverTimestamp(),
    });
    onToast?.(isPosted ? "Voltou para não postado" : "Marcado como postado", isPosted ? "info" : "post");
  }
  return (
    <div className="ig-actions">
      <button type="button" className={"ig-act" + (liked ? " liked" : "")} onClick={() => toggleLike(post, uid)} aria-label="Curtir" title="Curtir">
        <I name="heart" filled={liked} />
      </button>
      <button type="button" className="ig-act" onClick={onComment} aria-label="Comentar" title="Comentar">
        <I name="comment" />
      </button>
      <button type="button" className="ig-act" onClick={copyCaption} aria-label="Copiar legenda" title="Copiar legenda">
        <I name="send" />
      </button>
      <span className="ig-act-spacer" />
      <button
        type="button"
        className={"ig-act" + (isPosted ? " posted" : "")}
        onClick={togglePosted}
        aria-label={isPosted ? "Postado" : "Marcar como postado"}
        title={isPosted ? "Postado (clique para desfazer)" : "Marcar como postado"}
      >
        <I name="check" filled={isPosted} />
      </button>
    </div>
  );
}

function CommentsList({ post, uid, onReply, limit = 0 }) {
  const all = [...(post.comments || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
  const list = limit ? all.slice(-limit) : all;
  return (
    <div className="ig-comments">
      {list.map((c) => (
        <div key={c.id} className="ig-comment">
          <Avatar src={c.photoURL} name={c.nickname} size={28} />
          <div className="ig-comment-body">
            <div>
              <b>{c.nickname}</b>{" "}
              {captionParts(c.text).map((p, k) =>
                p.tag ? (
                  <span key={k} className="ig-tag">
                    {p.t}
                  </span>
                ) : (
                  <span key={k}>{p.t}</span>
                )
              )}
            </div>
            <div className="ig-comment-meta">
              <span>{relativeTime(new Date(c.at || 0).toISOString())}</span>
              <button type="button" onClick={() => onReply?.(c.nickname)}>
                Responder
              </button>
              {c.uid === uid && (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("Apagar este comentário?")) removeComment(post, c);
                  }}
                >
                  Apagar
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function CommentBox({ post, inputRef }) {
  const { user, profile } = useAuth();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(e) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await addComment(post, user, profile, text);
      setText("");
    } catch (err) {
      console.error(err);
      alert("Não deu para comentar. Tente de novo.");
    }
    setBusy(false);
  }
  return (
    <form className="ig-comment-box" onSubmit={send}>
      <Avatar src={profile?.photoURL} name={profile?.nickname} size={28} />
      <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} placeholder="Adicione um comentário…" maxLength={1000} />
      <button type="submit" disabled={!text.trim() || busy}>
        Publicar
      </button>
    </form>
  );
}

function PostMenu({ post, neighbors, onEdit, onDelete, onToast, onOpenTikTok, pinnedCount }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  async function run(fn) {
    setOpen(false);
    try {
      await fn();
    } catch (e) {
      console.error(e);
      alert("Não deu certo. Tente de novo.");
    }
  }

  return (
    <div className="ig-menu-wrap" ref={ref}>
      <button type="button" className="ig-icon-btn" onClick={() => setOpen((v) => !v)} aria-label="Mais opções">
        <I name="more" size={20} />
      </button>
      {open && (
        <div className="ig-menu">
          <button type="button" onClick={() => (setOpen(false), onEdit())}>
            Editar
          </button>
          {onTikTok(post) ? (
            <button type="button" onClick={() => (setOpen(false), onOpenTikTok?.(post.id))}>
              Ver no TikTok
            </button>
          ) : (
            videoOf(post) && (
              <button
                type="button"
                onClick={() =>
                  run(async () => {
                    // Mesmo documento e mesmo vídeo; o status e a data do Instagram não mudam.
                    await updateDoc(doc(db, "contentPosts", post.id), { plataformas: ["instagram", "tiktok"], tiktok: fromInstagram(post), updatedAt: serverTimestamp() });
                    onOpenTikTok?.(post.id);
                  })
                }
              >
                Enviar para o TikTok
              </button>
            )
          )}
          {canUnapprove(post) && (
            <button type="button" onClick={() => run(() => unapprove(post).then(() => onToast?.("Voltou para pendente")))}>
              Voltar para pendente
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              run(async () => {
                if (!post.pinned && pinnedCount >= MAX_PINNED) {
                  alert(`Dá para fixar no máximo ${MAX_PINNED} posts (igual ao Instagram).`);
                  return;
                }
                await updateDoc(doc(db, "contentPosts", post.id), { pinned: !post.pinned });
              })
            }
          >
            {post.pinned ? "Desafixar do perfil" : "Fixar no perfil"}
          </button>
          {neighbors.newer && (
            <button type="button" onClick={() => run(() => swapDates(post, neighbors.newer).then(() => onToast?.("Posição trocada")))}>
              ← Trocar com o anterior
            </button>
          )}
          {neighbors.older && (
            <button type="button" onClick={() => run(() => swapDates(post, neighbors.older).then(() => onToast?.("Posição trocada")))}>
              Trocar com o próximo →
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              run(async () => {
                // eslint-disable-next-line no-unused-vars
                const { id, likes, comments, createdAt, updatedAt, status, aprovadoEm, aprovadoPor, publicadoEm, igMediaId, igPermalink, erroMsg, erroDetalhe, tentativas, publicandoDesde, alertaTravado, alertaAtraso, alertaNaoAprovado, tiktok, plataformas, ...rest } = post;
                await addDoc(collection(db, "contentPosts"), { ...rest, status: "pendente", posted: false, pinned: false, likes: [], comments: [], createdAt: serverTimestamp() });
                onToast?.("Post duplicado", "post");
              })
            }
          >
            Duplicar
          </button>
          <button
            type="button"
            className="danger"
            onClick={() =>
              run(async () => {
                if (!confirm(onTikTok(post) ? "Tirar este post do Instagram? Ele continua no TikTok." : "Excluir este post do planejamento?")) return;
                await onDelete(post);
              })
            }
          >
            Excluir
          </button>
        </div>
      )}
    </div>
  );
}

function PostHeader({ post, brand, children }) {
  return (
    <div className="ig-post-head">
      <Avatar src={brand.avatar} name={brand.handle} size={32} />
      <div className="ig-post-head-txt">
        <b>{brand.handle}</b>
        <span className="muted">
          {post.pinned && (
            <span className="ig-pinned-txt">
              <I name="pin" size={11} /> Fixado ·{" "}
            </span>
          )}
          {shortDate(post.scheduledAt)}
        </span>
      </div>
      <QueueBadge post={post} />
      <StatusChip post={post} />
      {children}
    </div>
  );
}

// ---------------------------------------------------------------- post aberto (modal)
function PostViewer({ post, list, brand, usersById, onClose: onCloseNow, onOpen, onEdit, onDelete, onToast, onOpenTikTok, pinnedCount }) {
  const { user } = useAuth();
  const [closing, setClosing] = useState(false);
  const onClose = useCallback(() => {
    setClosing(true);
    setTimeout(onCloseNow, 200);
  }, [onCloseNow]);
  const inputRef = useRef(null);
  const pos = list.findIndex((p) => p.id === post.id);
  const prev = pos > 0 ? list[pos - 1] : null;
  const next = pos >= 0 && pos < list.length - 1 ? list[pos + 1] : null;

  // vizinhos para trocar a posição (sem contar os fixados)
  const free = list.filter((p) => !p.pinned);
  const fpos = free.findIndex((p) => p.id === post.id);
  const neighbors = post.pinned ? {} : { newer: fpos > 0 ? free[fpos - 1] : null, older: fpos >= 0 ? free[fpos + 1] || null : null };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && prev) onOpen(prev);
      if (e.key === "ArrowRight" && next) onOpen(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, onClose, onOpen]);

  function reply(nick) {
    const el = inputRef.current;
    if (!el) return;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, `@${nick.replace(/\s+/g, "")} `);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
  }

  return createPortal(
    <div className={"ig-viewer-backdrop" + (closing ? " closing" : "")} onClick={onClose}>
      <button type="button" className="ig-viewer-close" onClick={onClose} aria-label="Fechar">
        <I name="x" size={28} />
      </button>
      {prev && (
        <button
          type="button"
          className="ig-viewer-step left"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(prev);
          }}
          aria-label="Post anterior"
        >
          <I name="left" size={22} />
        </button>
      )}
      {next && (
        <button
          type="button"
          className="ig-viewer-step right"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(next);
          }}
          aria-label="Próximo post"
        >
          <I name="right" size={22} />
        </button>
      )}
      <div className={"ig-viewer" + (formatOf(post) === "reels" ? " is-reels" : "")} onClick={(e) => e.stopPropagation()}>
        <div className="ig-viewer-media" key={post.id}>
          <MediaCarousel post={post} fit="contain" onAddMedia={onEdit} onDoubleTap={() => !(post.likes || []).includes(user.uid) && toggleLike(post, user.uid)} />
        </div>
        <div className="ig-viewer-side">
          <PostHeader post={post} brand={brand}>
            <PostMenu
              post={post}
              neighbors={neighbors}
              onEdit={onEdit}
              onDelete={async (p) => {
                onClose();
                await new Promise((r) => setTimeout(r, 220));
                await onDelete(p);
              }}
              onToast={onToast}
              onOpenTikTok={onOpenTikTok}
              pinnedCount={pinnedCount}
            />
          </PostHeader>
          <QueueBar post={post} onToast={onToast} />
          <div className="ig-viewer-scroll">
            {post.title && <div className="ig-post-title">{post.title}</div>}
            {post.caption && (
              <div className="ig-comment ig-caption-row">
                <Avatar src={brand.avatar} name={brand.handle} size={28} />
                <div className="ig-comment-body">
                  <Caption text={post.caption} nick={brand.handle} />
                  <div className="ig-comment-meta">
                    <span>{relativeTime(post.scheduledAt)}</span>
                    {post.createdByNickname && <span>planejado por {post.createdByNickname}</span>}
                  </div>
                </div>
              </div>
            )}
            {post.notes && (
              <details className="ig-notes">
                <summary>
                  <I name="note" size={14} /> Notas de produção
                </summary>
                <p>{post.notes}</p>
              </details>
            )}
            <CommentsList post={post} uid={user.uid} onReply={reply} />
            {!(post.comments || []).length && <p className="ig-no-comments muted">Nenhum comentário ainda. Use para dar ideias e pedir ajustes.</p>}
          </div>
          <div className="ig-viewer-foot">
            <ActionsRow post={post} uid={user.uid} onComment={() => inputRef.current?.focus()} onToast={onToast} />
            <LikesLine post={post} usersById={usersById} uid={user.uid} />
            <div className="ig-date">
              <I name="clock" size={12} /> {post.posted ? "Postado em " : "Planejado para "}
              {longDate(post.scheduledAt)}
            </div>
            <CommentBox post={post} inputRef={inputRef} />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// Faixa embaixo do cabeçalho do post aberto: mostra o que está acontecendo na fila e deixa desfazer.
function QueueBar({ post, onToast }) {
  const s = queueStatus(post);
  const [busy, setBusy] = useState(false);
  const late = minutesLate(post);
  const atrasado = late !== null && late > LATE_MIN;
  if (s === "pendente") {
    if (!atrasado || post.posted) return null;
    return (
      <div className="ig-qbar ig-qbar-late">
        <div className="ig-qbar-txt">
          <b>Não aprovado</b>
          <span>Passou do horário e não vai ser publicado sozinho. Para sair agora, aprove em "Aprovar semana".</span>
        </div>
      </div>
    );
  }
  async function back() {
    setBusy(true);
    try {
      await unapprove(post);
      onToast?.("Voltou para pendente");
    } catch (e) {
      console.error(e);
      alert("Não deu para desfazer. Se o post já começou a ser publicado, espere terminar.");
    }
    setBusy(false);
  }
  const when = post.publicadoEm?.toDate ? post.publicadoEm.toDate() : null;
  return (
    <div className={"ig-qbar ig-qbar-" + s + (s === "aprovado" && atrasado ? " ig-qbar-late" : "")}>
      <div className="ig-qbar-txt">
        <b>{QUEUE_STATES[s].label}</b>
        {s === "aprovado" && !atrasado && <span>Vai ser publicado em {longDate(post.scheduledAt)}.</span>}
        {s === "aprovado" && atrasado && (
          <span>
            O publicador ainda não rodou: era para ter saído em {longDate(post.scheduledAt)} ({late >= 60 ? `${Math.floor(late / 60)} h ${late % 60} min` : `${late} min`} de atraso). Ele sai na próxima rodada; se continuar assim, avise quem cuida do publicador.
          </span>
        )}
        {s === "publicando" && <span>Enviando para o Instagram…</span>}
        {s === "postado" && (
          <span>
            {when ? `Publicado em ${when.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.` : "Publicado."}
          </span>
        )}
        {s === "erro" && (
          <span>
            {post.erroMsg || "A publicação falhou e o motivo não foi informado."}
            {post.tentativas > 0 && ` (${post.tentativas} ${post.tentativas === 1 ? "tentativa" : "tentativas"})`}
          </span>
        )}
      </div>
      {canUnapprove(post) && (
        <button type="button" className="ig-qbar-btn" onClick={back} disabled={busy}>
          {busy ? <span className="ig-mini-spin" /> : "Voltar para pendente"}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- miniatura da grade
function GridTile({ post, index = 0, fresh, exiting, onOpen, clean, dragging, onDragStart, onDropOn, onDragEnd }) {
  const fmt = formatOf(post);
  const status = postStatus(post);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button"
      tabIndex={0}
      className={
        "ig-tile" +
        (dragging === post.id ? " dragging" : "") +
        (over ? " over" : "") +
        (clean ? "" : " st-" + status.key) +
        (fresh ? " fresh" : "") +
        (exiting ? " exiting" : "")
      }
      style={{ "--d": Math.min(index, 14) * 35 + "ms" }}
      onClick={() => onOpen(post)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onOpen(post))}
      draggable={!post.pinned}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart(post);
      }}
      onDragOver={(e) => {
        if (!dragging || dragging === post.id || post.pinned) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDropOn(post);
      }}
      onDragEnd={onDragEnd}
    >
      {coverOf(post) ? <img src={coverOf(post, 480)} alt="" loading="lazy" draggable={false} /> : <span className="ig-tile-empty">
          <I name={fmt === "reels" ? "reels" : fmt === "carrossel" ? "carousel" : "image"} size={22} />
          {post.title && <b>{post.title}</b>}
          <small>Falta a mídia</small>
        </span>}
      {!clean && queueStatus(post) !== "pendente" && (
        <span className="ig-tile-q">
          <QueueBadge post={post} compact />
        </span>
      )}
      <span className="ig-tile-icons">
        {post.pinned && <I name="pin" size={16} />}
        {fmt === "carrossel" && <I name="carousel" size={18} />}
        {fmt === "reels" && <I name="reels" size={18} />}
      </span>
      {!clean && (
        <span className={"ig-tile-badge " + status.key}>
          {status.key === "agendado" || status.key === "hoje" ? <I name="clock" size={11} /> : null}
          {status.key === "postado" ? "✓ " : ""}
          {shortDate(post.scheduledAt)}
        </span>
      )}
      <span className="ig-tile-hover">
        <span>
          <I name="heart" size={18} filled /> {(post.likes || []).length}
        </span>
        <span>
          <I name="comment" size={18} /> {(post.comments || []).length}
        </span>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- calendário
function CalendarView({ posts, onOpen, onNew }) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const byDay = useMemo(() => {
    const map = {};
    for (const p of posts) (map[dayKey(p.scheduledAt)] ||= []).push(p);
    for (const k in map) map[k].sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || ""));
    return map;
  }, [posts]);

  const first = new Date(cursor.y, cursor.m, 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const cells = Array.from({ length: 42 }, (_, k) => {
    const d = new Date(start);
    d.setDate(start.getDate() + k);
    return d;
  });
  const today = dayKey(nowLocalISO());
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const move = (n) => setCursor(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));
  const monthCount = posts.filter((p) => (p.scheduledAt || "").startsWith(`${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`)).length;

  return (
    <div className="ig-cal">
      <div className="ig-cal-head">
        <button type="button" className="ig-icon-btn" onClick={() => move(-1)} aria-label="Mês anterior">
          <I name="left" size={20} />
        </button>
        <div className="ig-cal-title">
          {monthName(cursor.m)} {cursor.y}
          <span className="muted"> · {monthCount} {monthCount === 1 ? "post" : "posts"}</span>
        </div>
        <button type="button" className="ig-icon-btn" onClick={() => move(1)} aria-label="Próximo mês">
          <I name="right" size={20} />
        </button>
      </div>
      <div className="ig-cal-grid">
        {WEEKDAYS_SHORT.map((w) => (
          <div key={w} className="ig-cal-wd">
            {w}
          </div>
        ))}
        {cells.map((d) => {
          const key = iso(d);
          const list = byDay[key] || [];
          return (
            <div key={key} className={"ig-cal-cell" + (d.getMonth() !== cursor.m ? " out" : "") + (key === today ? " today" : "")}>
              <div className="ig-cal-day">
                <span>{d.getDate()}</span>
                <button type="button" className="ig-cal-add" onClick={() => onNew(`${key}T18:00`)} aria-label="Novo post neste dia" title="Novo post neste dia">
                  <I name="plus" size={14} />
                </button>
              </div>
              <div className="ig-cal-posts">
                {list.slice(0, 4).map((p) => (
                  <button key={p.id} type="button" className={"ig-cal-thumb st-" + postStatus(p).key} onClick={() => onOpen(p)} title={`${shortDate(p.scheduledAt)} — ${(p.caption || "").slice(0, 60)}`}>
                    {coverOf(p) ? <img src={coverOf(p, 160)} alt="" loading="lazy" /> : <I name="image" size={14} />}
                    <span>{(p.scheduledAt || "").slice(11, 16)}</span>
                  </button>
                ))}
                {list.length > 4 && <span className="ig-cal-more">+{list.length - 4}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- editor (novo / editar)
function PostEditor({ post, defaultDate, onClose: onCloseNow }) {
  const { user, profile } = useAuth();
  const [closing, setClosing] = useState(false);
  const [done, setDone] = useState(false);
  const onClose = (result) => {
    setClosing(true);
    setTimeout(() => onCloseNow(result), 230);
  };
  const [media, setMedia] = useState(() => (post?.media || []).map((m) => ({ ...m, key: newId() })));
  const [coverIndex, setCoverIndex] = useState(post?.coverIndex || 0);
  const [coverUrl, setCoverUrl] = useState(post?.coverUrl || "");
  const [caption, setCaption] = useState(post?.caption || "");
  const [title, setTitle] = useState(post?.title || "");
  const [notes, setNotes] = useState(post?.notes || "");
  const [format, setFormat] = useState(post?.format || "");
  const [when, setWhen] = useState(post?.scheduledAt || defaultDate || nowLocalISO());
  const [posted, setPosted] = useState(post ? !!post.posted : null); // null = decide pela data
  const [pinned, setPinned] = useState(!!post?.pinned);
  const [uploading, setUploading] = useState(0);
  const [coverBusy, setCoverBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [dragKey, setDragKey] = useState(null);
  const fileRef = useRef(null);
  const coverRef = useRef(null);

  const autoFormat = media.length > 1 ? "carrossel" : media[0]?.type === "video" ? "reels" : "post";
  const fmt = format || autoFormat;
  // post novo com dia já passado (registrar o que já foi postado) vem marcado como postado
  const postedValue = posted === null ? !post && dayKey(when) < dayKey(nowLocalISO()) : posted;
  const preview = { media, coverIndex, coverUrl, format: fmt, scheduledAt: when };

  async function addFiles(files) {
    const list = [...files].filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
    if (!list.length) return;
    const room = MAX_MEDIA - media.length;
    if (room <= 0) return setError(`Máximo de ${MAX_MEDIA} mídias por post (limite do Instagram).`);
    const take = list.slice(0, room);
    setError(take.length < list.length ? `Só cabem ${MAX_MEDIA} mídias por post; o resto ficou de fora.` : "");
    // mostra na hora (prévia local) e troca pelo link do Cloudinary quando terminar de enviar
    const placeholders = take.map((f) => ({
      key: newId(),
      type: f.type.startsWith("video/") ? "video" : "image",
      url: "",
      preview: URL.createObjectURL(f),
      uploading: true,
      file: f,
    }));
    setMedia((cur) => [...cur, ...placeholders]);
    setUploading((n) => n + placeholders.length);
    await Promise.all(
      placeholders.map(async (ph) => {
        try {
          let res;
          if (ph.type === "video") {
            if (ph.file.size > 100 * 1024 * 1024) throw new Error("Vídeo acima de 100 MB (limite do Cloudinary gratuito).");
            res = await uploadFile(ph.file, FOLDER, "video");
          } else {
            res = await uploadImage(await shrinkImage(ph.file, 2160, 0.9), FOLDER);
          }
          setMedia((cur) => cur.map((m) => (m.key === ph.key ? { key: m.key, type: ph.type, url: res.url, publicId: res.publicId, preview: m.preview } : m)));
        } catch (err) {
          console.error(err);
          setError(err.message || "Falha ao enviar um arquivo.");
          setMedia((cur) => cur.filter((m) => m.key !== ph.key));
        } finally {
          setUploading((n) => n - 1);
        }
      })
    );
  }

  async function pickCover(file) {
    if (!file) return;
    setCoverBusy(true);
    try {
      const res = await uploadImage(await shrinkImage(file, 1440, 0.9), FOLDER + "/capas");
      setCoverUrl(res.url);
    } catch (err) {
      setError(err.message || "Falha ao enviar a capa.");
    }
    setCoverBusy(false);
  }

  function move(idx, dir) {
    setMedia((cur) => {
      const next = [...cur];
      const j = idx + dir;
      if (j < 0 || j >= next.length) return cur;
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });
    if (coverIndex === idx) setCoverIndex(idx + dir);
    else if (coverIndex === idx + dir) setCoverIndex(idx);
  }

  function dropOn(targetKey) {
    if (!dragKey || dragKey === targetKey) return;
    setMedia((cur) => {
      const from = cur.findIndex((m) => m.key === dragKey);
      const to = cur.findIndex((m) => m.key === targetKey);
      const coverKey = cur[coverIndex]?.key;
      const next = [...cur];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      setCoverIndex(Math.max(0, next.findIndex((m) => m.key === coverKey)));
      return next;
    });
    setDragKey(null);
  }

  function remove(idx) {
    setMedia((cur) => cur.filter((_, k) => k !== idx));
    if (coverIndex === idx) setCoverIndex(0);
    else if (coverIndex > idx) setCoverIndex(coverIndex - 1);
  }

  async function save(e) {
    e.preventDefault();
    if (uploading) return;
    if (!media.length && !caption.trim()) return setError("Adicione pelo menos uma imagem/vídeo ou uma legenda.");
    if (!toDate(when)) return setError("Escolha o dia e o horário do post.");
    setSaving(true);
    setError("");
    const payload = {
      caption: caption.slice(0, CAPTION_MAX),
      title: title.trim().slice(0, 120),
      notes: notes.slice(0, 5000),
      format: fmt,
      media: media.map(({ url, type, publicId }) => ({ url, type, publicId: publicId || null })),
      coverIndex: Math.min(coverIndex, Math.max(0, media.length - 1)),
      coverUrl: coverUrl || null,
      scheduledAt: when,
      posted: postedValue,
      pinned,
    };
    if (post) {
      const qs = queueStatus(post);
      if (postedValue && qs !== "postado" && qs !== "publicando") payload.status = "postado";
      if (!postedValue && qs === "postado") payload.status = "pendente";
    }
    try {
      if (post) {
        await updateDoc(doc(db, "contentPosts", post.id), { ...payload, updatedAt: serverTimestamp() });
      } else {
        await addDoc(collection(db, "contentPosts"), {
          ...payload,
          likes: [],
          comments: [],
          createdBy: user.uid,
          createdByNickname: profile?.nickname || "",
          createdAt: serverTimestamp(),
        });
      }
      setDone(true);
      setTimeout(() => onClose({ scheduledAt: payload.scheduledAt, posted: payload.posted, isNew: !post }), 650);
    } catch (err) {
      console.error(err);
      setError(err.message || "Não foi possível salvar o post.");
      setSaving(false);
    }
  }

  return createPortal(
    <div className={"modal-backdrop ig-editor-backdrop" + (closing ? " closing" : "")} onClick={() => !saving && !uploading && onClose()}>
      <div className="modal-card ig-editor" onClick={(e) => e.stopPropagation()}>
        <div className="ig-editor-top">
          <button type="button" className="btn-link" onClick={() => onClose()} disabled={saving}>
            Cancelar
          </button>
          <h3>{post ? "Editar post" : "Criar novo post"}</h3>
          <button type="button" className={"btn-link ig-share" + (done ? " done" : "")} onClick={save} disabled={saving || uploading > 0}>
            {done ? (
              <span className="ig-share-done">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path className="ig-check-path" d="m5 12 5 5 9-10" />
                </svg>
                {post ? "Salvo" : postedValue ? "Registrado" : "Agendado"}
              </span>
            ) : saving ? (
              <span className="ig-share-busy">
                <span className="ig-mini-spin" /> Salvando
              </span>
            ) : uploading ? (
              <span className="ig-share-busy">
                <span className="ig-mini-spin" /> Enviando {uploading}
              </span>
            ) : post ? (
              "Salvar"
            ) : (
              "Planejar"
            )}
          </button>
        </div>

        <div className="ig-editor-body">
          <div className="ig-editor-left">
            {media.length ? (
              <div className="ig-editor-preview">
                <MediaCarousel post={{ ...preview, id: "preview", media: media.map((m) => ({ ...m, url: m.url || m.preview })) }} fit="contain" />
              </div>
            ) : (
              <button
                type="button"
                className="ig-drop"
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addFiles(e.dataTransfer.files);
                }}
              >
                <I name="image" size={56} />
                <span>Arraste fotos e vídeos aqui</span>
                <span className="btn btn-gradient">Selecionar do computador</span>
              </button>
            )}

            {media.length > 0 && (
              <div className="ig-strip">
                {media.map((m, idx) => (
                  <div
                    key={m.key}
                    className={"ig-strip-item" + (idx === coverIndex && !coverUrl ? " is-cover" : "")}
                    draggable
                    onDragStart={() => setDragKey(m.key)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => dropOn(m.key)}
                  >
                    {m.type === "video" ? (
                      m.url ? <img src={videoThumb(m.url, 200)} alt="" /> : <video src={m.preview} muted />
                    ) : (
                      <img src={m.url ? imageThumb(m.url, 200) : m.preview} alt="" />
                    )}
                    {m.type === "video" && <span className="ig-strip-vid"><I name="play" size={12} /></span>}
                    {m.uploading && <span className="ig-strip-loading"><span className="spinner" /></span>}
                    <span className="ig-strip-n">{idx + 1}</span>
                    <div className="ig-strip-tools">
                      <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label="Mover para a esquerda">
                        <I name="left" size={12} />
                      </button>
                      <button
                        type="button"
                        className={idx === coverIndex && !coverUrl ? "on" : ""}
                        onClick={() => {
                          setCoverIndex(idx);
                          setCoverUrl("");
                        }}
                        aria-label="Usar como capa"
                        title="Usar como capa"
                      >
                        <I name="star" size={12} filled={idx === coverIndex && !coverUrl} />
                      </button>
                      <button type="button" onClick={() => move(idx, 1)} disabled={idx === media.length - 1} aria-label="Mover para a direita">
                        <I name="right" size={12} />
                      </button>
                      <button type="button" onClick={() => remove(idx)} aria-label="Remover">
                        <I name="x" size={12} />
                      </button>
                    </div>
                  </div>
                ))}
                {media.length < MAX_MEDIA && (
                  <button type="button" className="ig-strip-add" onClick={() => fileRef.current?.click()} aria-label="Adicionar mídia">
                    <I name="plus" size={22} />
                  </button>
                )}
              </div>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*"
              multiple
              hidden
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          <div className="ig-editor-right">
            <div className="ig-editor-who">
              <Avatar src={profile?.photoURL} name={profile?.nickname} size={28} />
              <b>{profile?.nickname}</b>
            </div>
            <input className="ig-title-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nome do post (só aparece aqui no app)" maxLength={120} />
            <div className={"ig-caption-box" + (caption.length > CAPTION_MAX * 0.9 ? " near" : "")}>
              <textarea
                className="ig-caption-input"
                value={caption}
                onChange={(e) => setCaption(e.target.value.slice(0, CAPTION_MAX))}
                placeholder="Escreva uma legenda…"
                rows={7}
              />
              <div className="ig-caption-foot">
                <span className="ig-caption-tags">
                  {(caption.match(/#[\p{L}\p{N}_]+/gu) || []).length > 0 && (
                    <span key={(caption.match(/#[\p{L}\p{N}_]+/gu) || []).length} className="ig-pill-pop">
                      # {(caption.match(/#[\p{L}\p{N}_]+/gu) || []).length}
                    </span>
                  )}
                </span>
                <span className="ig-caption-count">
                  {caption.length.toLocaleString("pt-BR")}/{CAPTION_MAX.toLocaleString("pt-BR")}
                </span>
              </div>
            </div>

            <label className="ig-field">
              <span>Formato</span>
              <div className="seg small">
                {FORMATS.map((f) => (
                  <button type="button" key={f.key} className={fmt === f.key ? "sel" : ""} onClick={() => setFormat(f.key === autoFormat ? "" : f.key)}>
                    {f.label}
                  </button>
                ))}
              </div>
            </label>

            <div className="ig-field">
              <span>Dia e horário</span>
              <div className="ig-when">
                <label className="ig-when-part">
                  <I name="calendar" size={16} />
                  <input
                    type="date"
                    value={when.slice(0, 10)}
                    onChange={(e) => e.target.value && setWhen(e.target.value + "T" + (when.slice(11, 16) || "18:30"))}
                  />
                </label>
                <label className="ig-when-part time">
                  <I name="clock" size={16} />
                  <input type="time" value={when.slice(11, 16)} onChange={(e) => e.target.value && setWhen(when.slice(0, 10) + "T" + e.target.value)} />
                </label>
              </div>
              <div className="ig-when-chips">
                {[
                  ["Hoje", 0],
                  ["Amanhã", 1],
                ].map(([label, add]) => {
                  const d = new Date();
                  d.setDate(d.getDate() + add);
                  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                  return (
                    <button type="button" key={label} className={when.slice(0, 10) === day ? "on" : ""} onClick={() => setWhen(day + "T" + (when.slice(11, 16) || "18:30"))}>
                      {label}
                    </button>
                  );
                })}
                <span className="ig-when-sep" />
                {["12:00", "18:30", "21:00"].map((t) => (
                  <button type="button" key={t} className={when.slice(11, 16) === t ? "on" : ""} onClick={() => setWhen(when.slice(0, 10) + "T" + t)}>
                    {t}
                  </button>
                ))}
              </div>
              <div key={when} className={"ig-when-hint " + postStatus({ scheduledAt: when, posted: postedValue }).key}>
                {longDate(when)} · {relativeTime(when)}
              </div>
            </div>

            <div className="ig-field">
              <span>Capa na grade</span>
              <div className="ig-cover-row">
                <div className="ig-cover-preview">{coverOf(preview) || media[coverIndex]?.preview ? <img src={coverOf(preview, 240) || media[coverIndex]?.preview} alt="" /> : <I name="image" />}</div>
                <div className="ig-cover-actions">
                  <p className="muted">
                    {coverUrl ? "Capa própria enviada." : media.length ? "Toque na ★ de uma mídia para escolher a capa, ou envie uma imagem só para a capa." : "A capa aparece depois de adicionar mídia."}
                  </p>
                  <div className="ig-cover-btns">
                    <button type="button" className="btn btn-ghost" onClick={() => coverRef.current?.click()} disabled={coverBusy}>
                      {coverBusy ? "Enviando…" : coverUrl ? "Trocar capa" : "Enviar capa"}
                    </button>
                    {coverUrl && (
                      <button type="button" className="btn-link" onClick={() => setCoverUrl("")}>
                        Remover capa
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <input
                ref={coverRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  pickCover(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>

            <div className="ig-switches">
              <label className="ig-switch">
                <span className="ig-switch-txt">
                  <b>Já foi postado no Instagram</b>
                  <small>Para registrar o que já está no ar</small>
                </span>
                <input type="checkbox" checked={postedValue} onChange={(e) => setPosted(e.target.checked)} />
                <span className="ig-switch-track" aria-hidden="true">
                  <span className="ig-switch-knob" />
                </span>
              </label>
              <label className="ig-switch">
                <span className="ig-switch-txt">
                  <b>Fixar no topo do perfil</b>
                  <small>Até 3 posts, como no Instagram</small>
                </span>
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                <span className="ig-switch-track" aria-hidden="true">
                  <span className="ig-switch-knob" />
                </span>
              </label>
            </div>

            <div className="ig-field">
              <span>Notas de produção</span>
              <div className="ig-caption-box">
                <textarea className="ig-caption-input ig-notes-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Roteiro, gancho, textos dos slides…" rows={4} />
              </div>
            </div>

            {error && <p className="auth-error">{error}</p>}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- importar .json
function ImportModal({ file, existing, onClose, onDone }) {
  const { user, profile } = useAuth();
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const close = (r) => {
    setClosing(true);
    setTimeout(() => (r ? onDone(r) : onClose()), 220);
  };

  useEffect(() => {
    file
      .text()
      .then((text) => {
        const { posts, skipped } = parseImport(text);
        const have = new Map(existing.map((p) => [sameKey(p), p]));
        // post que já está no app: se ele ainda não tem mídia e o arquivo traz, a mídia entra nele
        const list = [];
        let dupes = 0;
        for (const p of posts) {
          const old = have.get(sameKey(p));
          if (!old) list.push(p);
          else if (!(old.media || []).length && p.media.length) list.push({ ...p, existingId: old.id });
          else dupes++;
        }
        const sorted = list.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
        setState({ posts: sorted, dupes, skipped });
      })
      .catch((e) => setState({ error: e.message || "Não deu para ler o arquivo." }));
  }, [file, existing]);

  async function upload(item, folder) {
    const file = dataUrlToFile(item.data, item.name || "midia");
    if (item.type === "video") {
      if (file.size > 100 * 1024 * 1024) throw new Error(`"${file.name}" passa de 100 MB (limite do Cloudinary gratuito).`);
      return uploadFile(file, folder, "video");
    }
    return uploadImage(await shrinkImage(file, 2160, 0.9), folder);
  }

  async function run() {
    setBusy(true);
    try {
      const pinnedNow = existing.filter((p) => p.pinned).length;
      let room = Math.max(0, MAX_PINNED - pinnedNow);
      // sobe os arquivos que vieram dentro do JSON (2 de cada vez)
      const jobs = [];
      state.posts.forEach((p, pi) => {
        p.media.forEach((m, mi) => m.data && jobs.push({ pi, mi, item: m }));
        if (p.coverData) jobs.push({ pi, cover: true, item: { data: p.coverData, type: "image", name: "capa" } });
      });
      const up = {};
      let done = 0;
      setState((s) => ({ ...s, progress: { done: 0, total: jobs.length } }));
      const queue = [...jobs];
      async function worker() {
        while (queue.length) {
          const j = queue.shift();
          const res = await upload(j.item, j.cover ? FOLDER + "/capas" : FOLDER);
          up[j.cover ? `c${j.pi}` : `${j.pi}-${j.mi}`] = res;
          done++;
          setState((s) => ({ ...s, progress: { done, total: jobs.length } }));
        }
      }
      await Promise.all([worker(), worker()]);
      const list = state.posts.map((p, pi) => {
        const pinned = p.pinned && room > 0;
        if (pinned) room--;
        const { coverData, ...rest } = p;
        return {
          ...rest,
          pinned,
          coverUrl: up[`c${pi}`]?.url || p.coverUrl || null,
          media: p.media.map((m, mi) =>
            m.data ? { url: up[`${pi}-${mi}`].url, type: m.type, publicId: up[`${pi}-${mi}`].publicId || null } : { url: m.url, type: m.type, publicId: null }
          ),
        };
      });
      for (let i = 0; i < list.length; i += 400) {
        const batch = writeBatch(db);
        for (const p of list.slice(i, i + 400)) {
          if (p.existingId) {
            const { existingId, pinned, ...rest } = p;
            batch.update(doc(db, "contentPosts", existingId), {
              media: rest.media,
              coverUrl: rest.coverUrl,
              format: rest.format,
              title: rest.title,
              caption: rest.caption,
              notes: rest.notes,
              updatedAt: serverTimestamp(),
            });
            continue;
          }
          batch.set(doc(collection(db, "contentPosts")), {
            ...p,
            likes: [],
            comments: [],
            createdBy: user.uid,
            createdByNickname: profile?.nickname || "",
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      close({ count: list.length });
    } catch (e) {
      console.error(e);
      setState((s) => ({ ...s, error: e.message || "Não deu para importar." }));
      setBusy(false);
    }
  }

  const n = state.posts?.length || 0;
  return createPortal(
    <div className={"modal-backdrop ig-editor-backdrop" + (closing ? " closing" : "")} onClick={() => !busy && close()}>
      <div className="modal-card ig-import" onClick={(e) => e.stopPropagation()}>
        <div className="ig-editor-top">
          <button type="button" className="btn-link" onClick={() => close()} disabled={busy}>
            Cancelar
          </button>
          <h3>Importar planejamento</h3>
          <button type="button" className="btn-link ig-share" onClick={run} disabled={busy || !n}>
            {busy ? (
              <span className="ig-share-busy">
                <span className="ig-mini-spin" /> {state.progress?.total ? `Subindo ${state.progress.done}/${state.progress.total}` : "Importando"}
              </span>
            ) : (
              `Importar ${n || ""}`
            )}
          </button>
        </div>
        <div className="ig-import-body">
          <p className="ig-import-file">
            <I name="upload" size={14} /> {file.name}
          </p>
          {state.loading && (
            <div className="tab-loading">
              <div className="spinner" />
            </div>
          )}
          {state.error && <p className="auth-error">{state.error}</p>}
          {busy && state.progress?.total > 0 && (
            <div className="ig-progress">
              <span style={{ width: `${(state.progress.done / state.progress.total) * 100}%` }} />
            </div>
          )}
          {state.posts && (
            <>
              <p className="ig-import-sum">
                <b>{n}</b> {n === 1 ? "post" : "posts"}
                {state.posts.some((p) => p.existingId) && (
                  <span className="muted"> · {state.posts.filter((p) => p.existingId).length} já estavam no app e vão receber a mídia</span>
                )}
                {state.dupes > 0 && <span className="muted"> · {state.dupes} já estavam completos e serão pulados</span>}
                {state.skipped.length > 0 && <span className="warn"> · {state.skipped.length} com erro</span>}
              </p>
              <div className="ig-import-list">
                {state.posts.map((p, i) => (
                  <div key={i} className="ig-import-row" style={{ "--d": Math.min(i, 20) * 25 + "ms" }}>
                    <span className="ig-import-date">{shortDate(p.scheduledAt)}</span>
                    <span className={"ig-import-fmt " + p.format}>{FORMATS.find((f) => f.key === p.format)?.label}</span>
                    <span className="ig-import-title">{p.title || (p.caption || "").split("\n")[0] || "Sem título"}</span>
                    {p.media.length > 0 && (
                      <span className="ig-import-media">
                        <I name={p.media.some((m) => m.type === "video") ? "play" : "image"} size={11} /> {p.media.length}
                      </span>
                    )}
                    {p.pinned && <I name="pin" size={12} />}
                  </div>
                ))}
              </div>
              {state.skipped.length > 0 && <p className="ig-import-err">{state.skipped.join(" · ")}</p>}
              <p className="muted ig-import-hint">
                {state.posts.some((p) => p.media.length)
                  ? "Os vídeos e imagens que vieram no arquivo sobem para o app na hora de importar. Pode levar alguns minutos; não feche a aba."
                  : "Os posts entram sem imagem. Abra cada um e suba o vídeo ou as imagens quando estiverem prontos."}
              </p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- aprovar a semana
// Lista os posts pendentes dos próximos 7 dias. Post sem mídia com link válido fica bloqueado
// (o publicador não teria o que enviar). Ao confirmar, marca os escolhidos como "aprovado" de uma vez.
function ApproveWeekModal({ posts, onClose, onDone }) {
  const { user, profile } = useAuth();
  const list = useMemo(() => weekPending(posts), [posts]);
  const [sel, setSel] = useState(() => new Set(list.filter(hasValidMedia).map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState(false);
  const close = (r) => {
    setClosing(true);
    setTimeout(() => (r ? onDone(r) : onClose()), 220);
  };
  const blocked = list.filter((p) => !hasValidMedia(p));
  const chosen = list.filter((p) => sel.has(p.id) && hasValidMedia(p));

  function toggle(id) {
    setSel((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  async function run() {
    if (!chosen.length || busy) return;
    setBusy(true);
    setError("");
    try {
      // O Firestore aceita até 500 escritas por lote.
      for (let i = 0; i < chosen.length; i += 400) {
        const batch = writeBatch(db);
        for (const p of chosen.slice(i, i + 400)) {
          batch.update(doc(db, "contentPosts", p.id), {
            status: "aprovado",
            aprovadoEm: serverTimestamp(),
            aprovadoPor: profile?.nickname || user?.email || user?.uid || "",
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      close({ count: chosen.length });
    } catch (e) {
      console.error(e);
      setError("Não deu para aprovar. Confira a conexão e tente de novo.");
      setBusy(false);
    }
  }

  return createPortal(
    <div className={"modal-backdrop ig-editor-backdrop" + (closing ? " closing" : "")} onClick={() => !busy && close()}>
      <div className="modal-card ig-import ig-approve" onClick={(e) => e.stopPropagation()}>
        <div className="ig-editor-top">
          <button type="button" className="btn-link" onClick={() => close()} disabled={busy}>
            Cancelar
          </button>
          <h3>Aprovar semana</h3>
          <button type="button" className="btn-link ig-share" onClick={run} disabled={busy || !chosen.length}>
            {busy ? (
              <span className="ig-share-busy">
                <span className="ig-mini-spin" /> Aprovando
              </span>
            ) : (
              `Aprovar ${chosen.length || ""}`
            )}
          </button>
        </div>
        <div className="ig-import-body">
          {list.length === 0 ? (
            <div className="ig-approve-empty">
              <I name="check" size={30} />
              <p>Nenhum post pendente de hoje aos próximos 7 dias.</p>
              <p className="muted">Os posts aprovados ou já postados não aparecem aqui.</p>
            </div>
          ) : (
            <>
              <p className="ig-import-sum">
                <b>{list.length}</b> {list.length === 1 ? "post pendente" : "posts pendentes"} de hoje aos próximos 7 dias
                {chosen.length !== list.length && <span className="muted"> · {chosen.length} {chosen.length === 1 ? "marcado" : "marcados"}</span>}
              </p>
              {blocked.length > 0 && (
                <div className="ig-approve-warn">
                  <b>
                    {blocked.length} {blocked.length === 1 ? "post está" : "posts estão"} sem mídia válida
                  </b>
                  <span>Sem vídeo ou imagem com link https o post não pode ser publicado. Suba a mídia (botão Subir mídias ou Editar) e aprove de novo.</span>
                </div>
              )}
              <div className="ig-import-list">
                {list.map((p, i) => {
                  const ok = hasValidMedia(p);
                  const fmt = formatOf(p);
                  return (
                    <label key={p.id} className={"ig-import-row ig-approve-row" + (ok ? "" : " blocked")} style={{ "--d": Math.min(i, 20) * 25 + "ms" }}>
                      <input type="checkbox" className="ig-check" checked={ok && sel.has(p.id)} disabled={!ok || busy} onChange={() => toggle(p.id)} />
                      <span className="ig-import-date">{shortDate(p.scheduledAt)}</span>
                      <span className={"ig-import-fmt " + fmt}>{FORMATS.find((f) => f.key === fmt)?.label}</span>
                      <span className="ig-import-title">{p.title || (p.caption || "").split("\n")[0] || "Sem título"}</span>
                      {minutesLate(p) > 0 && <span className="ig-approve-late" title="Já passou do horário: sai na próxima rodada do publicador">Atrasado</span>}
                      {ok ? (
                        <span className="ig-import-media">
                          <I name={(p.media || []).some((m) => m.type === "video") ? "play" : "image"} size={11} /> {(p.media || []).length}
                        </span>
                      ) : (
                        <span className="ig-approve-miss">Sem mídia</span>
                      )}
                    </label>
                  );
                })}
              </div>
              {error && <p className="auth-error">{error}</p>}
              <p className="muted ig-import-hint">
                Aprovados entram na fila e são publicados no horário marcado. Os marcados como "Atrasado" saem na próxima rodada do publicador. Até começar a publicação, dá para voltar qualquer um para pendente (abra o post).
              </p>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- subir mídias em lote
function BulkMediaModal({ files, posts, onClose, onDone }) {
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => [...posts].sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || "")), [posts]);
  const [rows, setRows] = useState(() =>
    [...files]
      .filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"))
      .sort((a, b) => naturalCompare(a.name, b.name))
      .map((f) => ({
        key: newId(),
        file: f,
        type: f.type.startsWith("video/") ? "video" : "image",
        preview: URL.createObjectURL(f),
        postId: matchFileToPost(f.name, posts)?.id || "",
        status: "", // "" | "up" | "ok" | "err"
      }))
  );
  useEffect(() => () => rows.forEach((r) => URL.revokeObjectURL(r.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = (r) => {
    setClosing(true);
    setTimeout(() => (r ? onDone(r) : onClose()), 220);
  };
  const setRow = (key, patch) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const ready = rows.filter((r) => r.postId);
  const big = rows.find((r) => r.type === "video" && r.file.size > 100 * 1024 * 1024);

  async function run() {
    setBusy(true);
    setError("");
    const results = {}; // postId -> [{order, media}]
    const queue = ready.filter((r) => r.status !== "ok");
    let failed = 0;
    async function worker() {
      while (queue.length) {
        const r = queue.shift();
        setRow(r.key, { status: "up" });
        try {
          if (r.type === "video" && r.file.size > 100 * 1024 * 1024) throw new Error("Vídeo acima de 100 MB");
          const res =
            r.type === "video" ? await uploadFile(r.file, FOLDER, "video") : await uploadImage(await shrinkImage(r.file, 2160, 0.9), FOLDER);
          (results[r.postId] ||= []).push({ order: rows.indexOf(r), media: { url: res.url, type: r.type, publicId: res.publicId || null } });
          setRow(r.key, { status: "ok" });
        } catch (e) {
          console.error(e);
          failed++;
          setRow(r.key, { status: "err" });
        }
      }
    }
    await Promise.all([worker(), worker()]);
    try {
      for (const [postId, list] of Object.entries(results)) {
        const post = posts.find((p) => p.id === postId);
        const add = list.sort((a, b) => a.order - b.order).map((x) => x.media);
        const media = [...(post?.media || []), ...add].slice(0, MAX_MEDIA);
        await updateDoc(doc(db, "contentPosts", postId), { media, updatedAt: serverTimestamp() });
      }
    } catch (e) {
      console.error(e);
      setError(e.message || "Não deu para salvar nos posts.");
      setBusy(false);
      return;
    }
    if (failed) {
      setError(`${failed} ${failed === 1 ? "arquivo não subiu" : "arquivos não subiram"}. Toque em "Tentar de novo".`);
      setBusy(false);
      return;
    }
    close({ count: ready.length, posts: Object.keys(results).length });
  }

  const sent = rows.filter((r) => r.status === "ok").length;
  return createPortal(
    <div className={"modal-backdrop ig-editor-backdrop" + (closing ? " closing" : "")} onClick={() => !busy && close()}>
      <div className="modal-card ig-import" onClick={(e) => e.stopPropagation()}>
        <div className="ig-editor-top">
          <button type="button" className="btn-link" onClick={() => close()} disabled={busy}>
            Cancelar
          </button>
          <h3>Subir mídias</h3>
          <button type="button" className="btn-link ig-share" onClick={run} disabled={busy || !ready.length}>
            {busy ? (
              <span className="ig-share-busy">
                <span className="ig-mini-spin" /> {sent}/{ready.length}
              </span>
            ) : error ? (
              "Tentar de novo"
            ) : (
              `Subir ${ready.length || ""}`
            )}
          </button>
        </div>
        <div className="ig-import-body">
          <p className="ig-import-sum">
            <b>{ready.length}</b> de {rows.length} {rows.length === 1 ? "arquivo ligado" : "arquivos ligados"} a um post
          </p>
          {busy && (
            <div className="ig-progress">
              <span style={{ width: `${ready.length ? (sent / ready.length) * 100 : 0}%` }} />
            </div>
          )}
          <div className="ig-import-list">
            {rows.map((r, i) => (
              <div key={r.key} className={"ig-bulk-row " + r.status} style={{ "--d": Math.min(i, 20) * 25 + "ms" }}>
                <span className="ig-bulk-thumb">
                  {r.type === "video" ? <video src={r.preview} muted preload="metadata" /> : <img src={r.preview} alt="" />}
                  {r.type === "video" && <span className="ig-strip-vid"><I name="play" size={10} /></span>}
                  {r.status === "up" && <span className="ig-strip-loading"><span className="ig-mini-spin" /></span>}
                </span>
                <span className="ig-bulk-name" title={r.file.name}>
                  {r.file.name}
                  <small>{(r.file.size / 1048576).toFixed(1)} MB</small>
                </span>
                {r.status === "ok" ? (
                  <span className="ig-bulk-ok">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path className="ig-check-path" d="m5 12 5 5 9-10" />
                    </svg>
                  </span>
                ) : (
                  <select value={r.postId} onChange={(e) => setRow(r.key, { postId: e.target.value })} disabled={busy}>
                    <option value="">Não subir</option>
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {shortDate(p.scheduledAt)} — {p.title || (p.caption || "").split("\n")[0].slice(0, 40) || "Sem título"}
                        {(p.media || []).length ? " (já tem mídia)" : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>
          {big && <p className="ig-import-err">"{big.file.name}" passa de 100 MB, o limite do Cloudinary gratuito. Comprima antes de subir.</p>}
          {error && <p className="auth-error">{error}</p>}
          <p className="muted ig-import-hint">
            O app liga cada arquivo ao post pelo nome: P1.mp4, P2.mp4, 04.mp4, "#10 landing.mp4"… Imagens de carrossel com o mesmo número (03_1.png, 03_2.png) entram juntas, na ordem do nome. Confira e troque o post na lista se precisar.
          </p>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- dados do perfil (topo)
function ProfileEditor({ brand, onClose }) {
  const [form, setForm] = useState({ handle: brand.handle, name: brand.name, bio: brand.bio, link: brand.link, avatar: brand.avatar });
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function pick(file) {
    if (!file) return;
    setBusy(true);
    try {
      const res = await uploadImage(await shrinkImage(file, 600), FOLDER + "/perfil");
      setForm((f) => ({ ...f, avatar: res.url }));
    } catch (err) {
      alert(err.message);
    }
    setBusy(false);
  }
  async function save(e) {
    e.preventDefault();
    setBusy(true);
    await setDoc(doc(db, "settings", "contentProfile"), { ...form, handle: form.handle.trim().replace(/^@/, "") || "landora" }, { merge: true });
    onClose();
  }
  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose} aria-label="Fechar">
          ✕
        </button>
        <form className="lp-form" onSubmit={save}>
          <h3>Editar perfil</h3>
          <div className="ig-prof-photo">
            <Avatar src={form.avatar} name={form.handle} size={64} />
            <button type="button" className="btn btn-ghost" onClick={() => ref.current?.click()} disabled={busy}>
              Trocar foto
            </button>
            <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
          </div>
          <label>
            Nome de usuário
            <input value={form.handle} onChange={set("handle")} placeholder="landora" />
          </label>
          <label>
            Nome
            <input value={form.name} onChange={set("name")} placeholder="Landora" />
          </label>
          <label>
            Bio
            <textarea value={form.bio} onChange={set("bio")} rows={3} maxLength={150} />
          </label>
          <label>
            Link
            <input value={form.link} onChange={set("link")} placeholder="landora.com.br" />
          </label>
          <div className="modal-actions">
            <button type="button" className="btn-link" onClick={onClose}>
              cancelar
            </button>
            <button className="btn btn-gradient" type="submit" disabled={busy}>
              Salvar
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

// ---------------------------------------------------------------- aba
const VIEWS = [
  { key: "grade", label: "Grade", icon: "grid" },
  { key: "reels", label: "Reels", icon: "reels" },
  { key: "calendario", label: "Calendário", icon: "calendar" },
];
const FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "agendados", label: "Agendados" },
  { key: "atrasados", label: "Atrasados" },
  { key: "postados", label: "Postados" },
  { key: "fila", label: "Na fila" },
  { key: "erros", label: "Com erro" },
];
const VIEW_KEY = "landora:conteudos-view";

// Conteúdos = Instagram | TikTok. A rede escolhida fica lembrada neste aparelho.
const NETWORK_KEY = "landora:conteudos-rede";
export default function Conteudos() {
  const [network, setNetwork] = useState(() => {
    try {
      const v = localStorage.getItem(NETWORK_KEY);
      return ["tiktok", "insights"].includes(v) ? v : "instagram";
    } catch {
      return "instagram";
    }
  });
  const [openTk, setOpenTk] = useState(null); // vídeo para abrir ao entrar no TikTok
  const [newPost, setNewPost] = useState(false); // veio do botão + do celular
  useUrlAction("novo", () => {
    go("instagram");
    setNewPost(true);
  });
  function go(n, id = null) {
    setOpenTk(id);
    setNetwork(n);
    try {
      localStorage.setItem(NETWORK_KEY, n);
    } catch {
      /* sem armazenamento: tudo bem */
    }
  }
  return (
    <>
      <div className="tk-network" role="tablist" aria-label="Seções de conteúdo">
        {[
          ["instagram", "Instagram"],
          ["tiktok", "TikTok"],
          ["insights", "Insights"],
        ].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={network === k} className={network === k ? "on" : ""} onClick={() => go(k)}>
            {label}
          </button>
        ))}
      </div>
      {network === "insights" ? <Insights /> : network === "tiktok" ? <Tiktok initialOpen={openTk} /> : <Instagram onOpenTikTok={(id) => go("tiktok", id)} newPost={newPost} onNewPostOpened={() => setNewPost(false)} />}
    </>
  );
}

function Instagram({ onOpenTikTok, newPost, onNewPostOpened }) {
  const { data: posts, loading } = useCollection("contentPosts", "scheduledAt", "desc");
  const { data: settings } = useCollection("settings");
  const { data: users } = useCollection("users", "createdAt", "asc");
  const [view, setView] = useState(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      return ["grade", "reels", "calendario"].includes(v) ? v : "grade";
    } catch {
      return "grade";
    }
  });
  const [filter, setFilter] = useState("todos");
  const [clean, setClean] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [editor, setEditor] = useState(null); // null | { post?, date? }
  const [profileOpen, setProfileOpen] = useState(false);
  useEffect(() => {
    if (!newPost) return;
    setEditor({});
    onNewPostOpened();
  }, [newPost]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragging, setDragging] = useState(null);
  const [toast, setToast] = useState(null); // { text, kind, id }
  const [exiting, setExiting] = useState(() => new Set());
  const [fresh, setFresh] = useState(() => new Set());
  const known = useRef(null);
  const importRef = useRef(null);
  const [importFile, setImportFile] = useState(null);
  const mediaRef = useRef(null);
  const [bulkFiles, setBulkFiles] = useState(null);
  const [approveOpen, setApproveOpen] = useState(false);
  const toastTimer = useRef(null);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* sem armazenamento: tudo bem */
    }
  }, [view]);

  const showToast = useCallback((text, kind = "info") => {
    setToast({ text, kind, id: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // posts que acabaram de aparecer (criados agora, por você ou pelo sócio) ganham um destaque
  useEffect(() => {
    if (loading) return;
    const ids = posts.map((p) => p.id);
    if (known.current === null) {
      known.current = new Set(ids);
      return;
    }
    const added = ids.filter((i) => !known.current.has(i));
    ids.forEach((i) => known.current.add(i));
    if (added.length) {
      setFresh(new Set(added));
      const t = setTimeout(() => setFresh(new Set()), 1600);
      return () => clearTimeout(t);
    }
  }, [posts, loading]);

  // excluir: a miniatura encolhe e some, depois apaga do banco
  const removePost = useCallback(
    async (p) => {
      setExiting((s) => new Set(s).add(p.id));
      await new Promise((r) => setTimeout(r, 420));
      try {
        if (onTikTok(p)) {
          // Compartilhado: sai do Instagram (sem status e sem data o publicador não enxerga) e fica no TikTok.
          const ig = ["scheduledAt", "status", "posted", "pinned", "aprovadoEm", "aprovadoPor"];
          await updateDoc(doc(db, "contentPosts", p.id), { ...Object.fromEntries(ig.map((k) => [k, deleteField()])), plataformas: ["tiktok"], updatedAt: serverTimestamp() });
          showToast("Tirado do Instagram. Continua no TikTok.", "delete");
        } else {
          await deleteDoc(doc(db, "contentPosts", p.id));
          showToast("Post excluído", "delete");
        }
      } catch (e) {
        console.error(e);
        alert("Não deu para excluir. Tente de novo.");
      }
      setExiting((s) => {
        const n = new Set(s);
        n.delete(p.id);
        return n;
      });
    },
    [showToast]
  );

  const prof = settings.find((s) => s.id === "contentProfile") || {};
  const brand = {
    handle: prof.handle || "landora",
    name: prof.name || "Landora",
    bio: prof.bio || "Landing pages e sistemas que vendem por você.",
    link: prof.link || "",
    avatar: prof.avatar || "/icone.png",
  };
  const usersById = useMemo(() => Object.fromEntries(users.map((u) => [u.id, u])), [users]);

  const sorted = useMemo(() => sortForGrid(posts), [posts]);
  const filtered = useMemo(() => {
    return sorted.filter((p) => {
      const s = postStatus(p).key;
      if (filter === "agendados") return s === "agendado" || s === "hoje";
      if (filter === "atrasados") return s === "pendente";
      if (filter === "postados") return s === "postado";
      if (filter === "fila") return ["aprovado", "publicando"].includes(queueStatus(p));
      if (filter === "erros") return queueStatus(p) === "erro";
      return true;
    });
  }, [sorted, filter]);
  const shown = view === "reels" ? filtered.filter((p) => formatOf(p) === "reels") : filtered;

  const counts = useMemo(() => {
    const c = { total: posts.length, agendados: 0, postados: 0, pendentes: 0, erros: 0, semana: weekPending(posts).length };
    for (const p of posts) {
      if (queueStatus(p) === "erro") c.erros++;
      const s = postStatus(p).key;
      if (s === "agendado" || s === "hoje") c.agendados++;
      else if (s === "postado") c.postados++;
      else if (s === "pendente") c.pendentes++;
    }
    return c;
  }, [posts]);
  const pinnedCount = posts.filter((p) => p.pinned).length;
  const next = useMemo(() => {
    const now = nowLocalISO();
    return [...posts].filter((p) => !p.posted && (p.scheduledAt || "") >= now).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  }, [posts]);

  const openPost = posts.find((p) => p.id === openId);
  const viewerList = view === "calendario" ? [...posts].sort((a, b) => (a.scheduledAt || "").localeCompare(b.scheduledAt || "")) : shown;

  async function dropOn(target) {
    const src = posts.find((p) => p.id === dragging);
    setDragging(null);
    if (!src || src.id === target.id || src.pinned || target.pinned) return;
    try {
      await swapDates(src, target);
      showToast("Posições trocadas (as datas foram trocadas também)");
    } catch (e) {
      console.error(e);
      alert("Não deu para trocar. Tente de novo.");
    }
  }

  return (
    <div className="ig-page">
      {/* topo do perfil, igual ao Instagram */}
      <header className="ig-profile">
        <button type="button" className="ig-profile-avatar" onClick={() => setProfileOpen(true)} title="Editar perfil">
          <Avatar src={brand.avatar} name={brand.handle} size={96} />
        </button>
        <div className="ig-profile-info">
          <div className="ig-profile-row">
            <h2 className="ig-handle">{brand.handle}</h2>
            <button type="button" className="ig-btn-gray" onClick={() => setProfileOpen(true)}>
              Editar perfil
            </button>
            <button type="button" className="ig-btn-gray" onClick={() => importRef.current?.click()} title="Importar posts de um arquivo .json">
              <I name="upload" size={15} /> Importar
            </button>
            <button type="button" className="ig-btn-gray" onClick={() => mediaRef.current?.click()} title="Escolher vários vídeos e imagens de uma vez">
              <I name="image" size={15} /> Subir mídias
            </button>
            <input
              ref={mediaRef}
              type="file"
              accept="image/*,video/*"
              multiple
              hidden
              onChange={(e) => {
                const f = [...(e.target.files || [])];
                e.target.value = "";
                if (f.length) setBulkFiles(f);
              }}
            />
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) setImportFile(f);
              }}
            />
            <button type="button" className="ig-btn-gray ig-approve-btn" onClick={() => setApproveOpen(true)} title="Revisar e aprovar os posts pendentes dos próximos 7 dias">
              <I name="check" size={15} /> Aprovar semana
              {counts.semana > 0 && <span className="ig-approve-count">{counts.semana}</span>}
            </button>
            <button type="button" className="ig-btn-blue" onClick={() => setEditor({})}>
              <I name="plus" size={16} /> Novo post
            </button>
          </div>
          <div className="ig-stats">
            <span>
              <b>{counts.total}</b> {counts.total === 1 ? "post" : "posts"}
            </span>
            <button type="button" className={filter === "agendados" ? "on" : ""} onClick={() => setFilter(filter === "agendados" ? "todos" : "agendados")}>
              <b>{counts.agendados}</b> {counts.agendados === 1 ? "agendado" : "agendados"}
            </button>
            <button type="button" className={filter === "postados" ? "on" : ""} onClick={() => setFilter(filter === "postados" ? "todos" : "postados")}>
              <b>{counts.postados}</b> {counts.postados === 1 ? "postado" : "postados"}
            </button>
            {counts.pendentes > 0 && (
              <button type="button" className={"warn" + (filter === "atrasados" ? " on" : "")} onClick={() => setFilter(filter === "atrasados" ? "todos" : "atrasados")}>
                <b>{counts.pendentes}</b> {counts.pendentes === 1 ? "atrasado" : "atrasados"}
              </button>
            )}
            {counts.erros > 0 && (
              <button type="button" className={"err" + (filter === "erros" ? " on" : "")} onClick={() => setFilter(filter === "erros" ? "todos" : "erros")}>
                <b>{counts.erros}</b> com erro
              </button>
            )}
          </div>
          <div className="ig-bio">
            <b>{brand.name}</b>
            <p>{brand.bio}</p>
            {brand.link && <span className="ig-link">{brand.link}</span>}
          </div>
          {next && (
            <button type="button" className="ig-next" onClick={() => setOpenId(next.id)}>
              <I name="clock" size={14} /> Próximo post: <b>{longDate(next.scheduledAt)}</b> ({relativeTime(next.scheduledAt)})
            </button>
          )}
        </div>
      </header>

      {/* abas de visualização */}
      <nav className="ig-tabs">
        <div className="ig-tabs-in" style={{ "--n": VIEWS.length, "--i": Math.max(0, VIEWS.findIndex((v) => v.key === view)) }}>
          {VIEWS.map((v) => (
            <button type="button" key={v.key} className={view === v.key ? "on" : ""} onClick={() => setView(v.key)}>
              <I name={v.icon} size={14} /> <span>{v.label}</span>
            </button>
          ))}
          <span className="ig-tabs-ind" aria-hidden="true" />
        </div>
      </nav>

      <div key={view} className="ig-view">
      {view !== "calendario" && (
        <div className="ig-toolbar">
          <div className="ig-chips">
            {FILTERS.map((f) => (
              <button type="button" key={f.key} className={filter === f.key ? "on" : ""} onClick={() => setFilter(f.key)}>
                {f.label}
              </button>
            ))}
          </div>
          {(
            <button type="button" className={"ig-chip-btn" + (clean ? " on" : "")} onClick={() => setClean((v) => !v)} title="Esconde datas e situação para ver a grade como um seguidor veria">
              <I name="eye" size={14} /> {clean ? "Mostrar datas" : "Ver como seguidor"}
            </button>
          )}
        </div>
      )}

      {loading && !posts.length && (
        <div className="tab-loading">
          <div className="spinner" />
        </div>
      )}

      {!loading && view !== "calendario" && shown.length === 0 && (
        <div className="ig-empty">
          <span className="ig-empty-icon">
            <I name={view === "reels" ? "reels" : "image"} size={40} />
          </span>
          <h3>{posts.length ? "Nada por aqui com esse filtro" : "Planeje o primeiro post"}</h3>
          <p className="muted">Suba fotos e vídeos, escreva a legenda e escolha o dia. Dá para fazer carrossel, reels e vários posts no mesmo dia.</p>
          <button type="button" className="ig-btn-blue" onClick={() => setEditor({})}>
            Criar post
          </button>
        </div>
      )}

      {(view === "grade" || view === "reels") && shown.length > 0 && (
        <>
          {!clean && view === "grade" && <p className="ig-hint muted">
              <span className="mouse">Arraste um post sobre outro para trocar a ordem (as datas são trocadas junto).</span>
              <span className="touch">Para trocar a ordem, abra o post e use ⋯ → Trocar.</span>
            </p>}
          <div className={"ig-grid" + (view === "reels" ? " reels" : "")}>
            {shown.map((p, i) => (
              <GridTile
                key={p.id}
                post={p}
                index={i}
                fresh={fresh.has(p.id)}
                exiting={exiting.has(p.id)}
                clean={clean}
                onOpen={(x) => setOpenId(x.id)}
                dragging={dragging}
                onDragStart={(x) => setDragging(x.id)}
                onDropOn={dropOn}
                onDragEnd={() => setDragging(null)}
              />
            ))}
          </div>
        </>
      )}

      {view === "calendario" && <CalendarView posts={posts} onOpen={(p) => setOpenId(p.id)} onNew={(date) => setEditor({ date })} />}
      </div>

      {openPost && !editor && (
        <PostViewer
          post={openPost}
          list={viewerList}
          brand={brand}
          usersById={usersById}
          pinnedCount={pinnedCount}
          onClose={() => setOpenId(null)}
          onOpen={(p) => setOpenId(p.id)}
          onEdit={() => setEditor({ post: openPost })}
          onDelete={removePost}
          onToast={showToast}
          onOpenTikTok={onOpenTikTok}
        />
      )}
      {editor && (
        <PostEditor
          post={editor.post}
          defaultDate={editor.date}
          onClose={(saved) => {
            setEditor(null);
            if (!saved) return;
            if (saved.posted) showToast(saved.isNew ? "Post registrado como postado" : "Post atualizado", "post");
            else if ((toDate(saved.scheduledAt) || 0) > new Date()) showToast(`Agendado para ${shortDate(saved.scheduledAt)}`, "schedule");
            else showToast(saved.isNew ? "Post planejado" : "Post atualizado", "post");
          }}
        />
      )}
      {approveOpen && (
        <ApproveWeekModal
          posts={posts}
          onClose={() => setApproveOpen(false)}
          onDone={({ count }) => {
            setApproveOpen(false);
            showToast(`${count} ${count === 1 ? "post aprovado" : "posts aprovados"} para publicar`, "schedule");
          }}
        />
      )}
      {bulkFiles && (
        <BulkMediaModal
          files={bulkFiles}
          posts={posts}
          onClose={() => setBulkFiles(null)}
          onDone={({ count, posts: n }) => {
            setBulkFiles(null);
            showToast(`${count} ${count === 1 ? "mídia enviada" : "mídias enviadas"} para ${n} ${n === 1 ? "post" : "posts"}`, "post");
          }}
        />
      )}
      {importFile && (
        <ImportModal
          file={importFile}
          existing={posts}
          onClose={() => setImportFile(null)}
          onDone={({ count }) => {
            setImportFile(null);
            setView("grade");
            setFilter("todos");
            showToast(`${count} ${count === 1 ? "post importado" : "posts importados"}`, "post");
          }}
        />
      )}
      {profileOpen && <ProfileEditor brand={brand} onClose={() => setProfileOpen(false)} />}
      {toast &&
        createPortal(
          <div key={toast.id} className={"ig-toast " + toast.kind}>
            <span className="ig-toast-icon">
              {toast.kind === "delete" ? <I name="trash" size={16} /> : toast.kind === "schedule" ? <I name="clock" size={16} /> : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path className="ig-check-path" d="m5 12 5 5 9-10" />
                </svg>
              )}
            </span>
            {toast.text}
          </div>,
          document.body
        )}
    </div>
  );
}
