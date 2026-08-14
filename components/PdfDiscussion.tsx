"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  PdfLoader,
  PdfHighlighter,
  Highlight
} from "react-pdf-highlighter";
import "react-pdf-highlighter/dist/style.css";
import { createClient } from "@/lib/supabase/client";


const USER_HIGHLIGHT_COLORS = [
  "#F8E7A6",
  "#F7DEB5",
  "#F9E6C8",
  "#F1E3B8",
  "#F6DCC8",
  "#EFE5B9",
  "#F4E1C2",
  "#F9E8B8"
];

function colorForUser(userId: string) {
  let hash = 0;
  for (let i = 0; i < userId.length; i += 1) {
    hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  }
  return USER_HIGHLIGHT_COLORS[hash % USER_HIGHLIGHT_COLORS.length];
}

type DbHighlight = {
  id: string;
  paper_id: string;
  user_id: string;
  quote: string;
  comment: string;
  annotation_type: string;
  position: any;
  created_at: string;
  profiles?: { display_name?: string } | null;
};


const ANNOTATION_TYPES = [
  { value: "comment", label: "일반 의견" },
  { value: "question", label: "질문" },
  { value: "critique", label: "비판" },
  { value: "support", label: "지지" },
  { value: "key_claim", label: "핵심 주장" }
] as const;

function annotationLabel(value?: string | null) {
  return ANNOTATION_TYPES.find((x) => x.value === value)?.label || "일반 의견";
}

function AnnotationTip({
  onSave,
  onCancel,
  saving
}: {
  onSave: (text: string, annotationType: string) => Promise<void>;
  onCancel: () => void;
  saving: boolean;
}) {
  const [text, setText] = useState("");
  const [annotationType, setAnnotationType] = useState("comment");

  return (
    <div className="annotation-tip" onMouseDown={(e) => e.stopPropagation()}>
      <div className="annotation-tip-title">선택한 문장에 의견 남기기</div>
      <div className="annotation-type-picker">
        {ANNOTATION_TYPES.map((type) => (
          <button
            type="button"
            key={type.value}
            className={`annotation-type-chip ${annotationType === type.value ? "active" : ""}`}
            onClick={() => setAnnotationType(type.value)}
          >
            {type.label}
          </button>
        ))}
      </div>
      <textarea
        className="annotation-tip-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="의견을 입력하세요"
        rows={3}
        autoFocus
      />
      <div className="annotation-tip-actions">
        <button type="button" className="btn secondary compact" onClick={onCancel} disabled={saving}>
          취소
        </button>
        <button
          type="button"
          className="btn compact"
          onClick={() => onSave(text, annotationType)}
          disabled={!text.trim() || saving}
        >
          {saving ? "저장..." : "의견 남기기"}
        </button>
      </div>
    </div>
  );
}

export default function PdfDiscussion({
  paperId,
  pdfUrl,
  paperTitle = "논문",
  annotationLocked = false,
  dueAt = null
}: {
  paperId: string;
  pdfUrl: string;
  paperTitle?: string;
  annotationLocked?: boolean;
  dueAt?: string | null;
}) {
  const supabase = createClient();
  const [highlights, setHighlights] = useState<DbHighlight[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [isInstructor, setIsInstructor] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const scrollToHighlight = useRef<((highlight: any) => void) | null>(null);

  async function load() {
    setLoadError("");
    const { data: auth } = await supabase.auth.getUser();
    setUserId(auth.user?.id ?? null);
    if (auth.user?.id) {
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).single();
      setIsInstructor(profile?.role === "instructor");
    }

    const { data, error } = await supabase
      .from("highlights")
      .select("id,paper_id,user_id,quote,comment,annotation_type,position,created_at,profiles(display_name)")
      .eq("paper_id", paperId)
      .order("created_at", { ascending: true });

    if (error) {
      setLoadError(error.message);
      return;
    }
    setHighlights((data as any) ?? []);
  }

  useEffect(() => {
    load();

    const channel = supabase
      .channel(`paper-${paperId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "highlights", filter: `paper_id=eq.${paperId}` },
        () => load()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [paperId]);


  // v9: lightweight reading activity tracking. One open event plus active-minute pulses.
  useEffect(() => {
    let cancelled = false;
    let activeUserId: string | null = null;

    async function record(eventType: string, secondsSpent = 0) {
      if (cancelled) return;
      if (!activeUserId) {
        const { data: { user } } = await supabase.auth.getUser();
        activeUserId = user?.id ?? null;
      }
      if (!activeUserId) return;
      await supabase.from("reading_activity").insert({
        paper_id: paperId,
        user_id: activeUserId,
        event_type: eventType,
        seconds_spent: secondsSpent
      });
    }

    record("open", 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        record("active_minute", 60);
      }
    }, 60000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [paperId]);

  const pdfHighlights = useMemo(
    () =>
      highlights.map((h) => ({
        id: h.id,
        content: { text: h.quote },
        position: h.position,
        comment: { text: "", emoji: "" },
        highlightColor: colorForUser(h.user_id)
      })),
    [highlights]
  );

  const highlightLegend = useMemo(() => {
    const seen = new Map<string, { userId: string; name: string; color: string }>();
    for (const h of highlights) {
      if (!seen.has(h.user_id)) {
        seen.set(h.user_id, {
          userId: h.user_id,
          name: h.profiles?.display_name || "참여자",
          color: colorForUser(h.user_id)
        });
      }
    }
    return Array.from(seen.values());
  }, [highlights]);

  function jumpToThread(highlightId: string) {
    setActiveThreadId(highlightId);
    window.requestAnimationFrame(() => {
      document.getElementById(`thread-${highlightId}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center"
      });
    });
    window.setTimeout(() => {
      setActiveThreadId((current) => current === highlightId ? null : current);
    }, 1800);
  }

  async function addHighlight(highlight: any, comment: string, annotationType: string = "comment") {
    if (!userId) {
      alert("먼저 로그인해야 합니다.");
      return false;
    }
    if (!comment.trim()) return false;

    setSaving(true);
    const { error } = await supabase.from("highlights").insert({
      paper_id: paperId,
      user_id: userId,
      quote: highlight.content?.text ?? "",
      comment: comment.trim(),
      annotation_type: annotationType,
      position: highlight.position
    });
    setSaving(false);

    if (error) {
      alert(`의견 저장에 실패했습니다: ${error.message}`);
      return false;
    }
    await load();
    return true;
  }


  function csvCell(value: unknown) {
    const str = String(value ?? "").replace(/"/g, '""');
    return `"${str}"`;
  }

  function safeFilename(value:string) {
    return value.replace(/[\\/:*?"<>|]/g,"_").replace(/\s+/g,"_").slice(0,90) || "paper";
  }

  async function downloadPaperAnnotations() {
    const { data: hs, error: hError } = await supabase
      .from("highlights")
      .select("id,user_id,quote,comment,annotation_type,created_at,profiles(display_name)")
      .eq("paper_id", paperId)
      .order("created_at");
    if (hError) { alert(`주석을 불러오지 못했습니다: ${hError.message}`); return; }
    const ids=(hs ?? []).map((h:any)=>h.id);
    const { data: rs, error: rError } = ids.length
      ? await supabase.from("replies").select("id,highlight_id,user_id,body,created_at,profiles(display_name)").in("highlight_id",ids).order("created_at")
      : { data: [], error: null } as any;
    if (rError) { alert(`답글을 불러오지 못했습니다: ${rError.message}`); return; }
    const rows:string[][]=[["기록 구분","주석 유형","작성자","관련 본문","의견/답글","작성일시"]];
    for (const h of hs ?? []) rows.push(["주석",annotationLabel((h as any).annotation_type),(h as any).profiles?.display_name||"참여자",(h as any).quote||"",(h as any).comment||"",new Date((h as any).created_at).toLocaleString("ko-KR")]);
    const hMap=new Map((hs ?? []).map((h:any)=>[h.id,h]));
    for (const r of rs ?? []) { const parent:any=hMap.get((r as any).highlight_id); rows.push(["답글",annotationLabel(parent?.annotation_type),(r as any).profiles?.display_name||"참여자",parent?.quote||"",(r as any).body||"",new Date((r as any).created_at).toLocaleString("ko-KR")]); }
    const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
    const url=URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=`${safeFilename(paperTitle)}_주석.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }

  function jumpToHighlight(h: DbHighlight) {
    scrollToHighlight.current?.({
      id: h.id,
      content: { text: h.quote },
      position: h.position,
      comment: { text: "", emoji: "" }
    });
  }

  return (
    <div className="reader">
      <section className="pdfpane" aria-label="PDF 읽기 영역">
        <PdfLoader
          url={pdfUrl}
          beforeLoad={<div className="pdf-status">PDF 불러오는 중...</div>}
        >
          {(pdfDocument) => (
            <PdfHighlighter
              pdfDocument={pdfDocument}
              enableAreaSelection={() => false}
              onScrollChange={() => {}}
              scrollRef={(scrollTo) => {
                scrollToHighlight.current = scrollTo;
              }}
              onSelectionFinished={(position, content, hideTipAndSelection) => {
                if (annotationLocked) {
                  hideTipAndSelection();
                  return null as any;
                }
                return <AnnotationTip
                  saving={saving}
                  onCancel={hideTipAndSelection}
                  onSave={async (text, annotationType) => {
                    const ok = await addHighlight({ position, content }, text, annotationType);
                    if (ok) hideTipAndSelection();
                  }}
                />;
              }}
              highlightTransform={(highlight, index, _setTip, _hideTip, _viewportToScaled, _screenshot, isScrolledTo) => (
                <div
                  key={index}
                  className="pt-colored-highlight pt-clickable-highlight"
                  style={{ "--pt-highlight-color": (highlight as any).highlightColor || "#F8E7A6" } as any}
                  onClick={(e) => {
                    e.stopPropagation();
                    jumpToThread(String((highlight as any).id));
                  }}
                  title="클릭하면 오른쪽의 해당 공동주석으로 이동합니다."
                >
                  <Highlight
                    isScrolledTo={isScrolledTo}
                    position={highlight.position}
                    comment={{ text: "", emoji: "" }}
                  />
                </div>
              )}
              highlights={pdfHighlights as any}
            />
          )}
        </PdfLoader>
      </section>

      <aside className="card sidepanel" aria-label="공동 주석과 토론">
        <div className="sidepanel-head">
          <div>
            <h3>공동 주석</h3>
            <p className="muted">{annotationLocked ? "주석 작성 기간이 마감되었습니다. 기존 주석과 답글은 계속 열람할 수 있습니다." : "PDF 문장을 드래그하면 의견 입력창이 열립니다."}</p>
          </div>
          <div className="discussion-head-actions">
            {isInstructor && <button type="button" className="btn secondary compact" onClick={downloadPaperAnnotations}>주석 다운로드</button>}
            <span className="count-badge">{highlights.length}</span>
          </div>
        </div>

        {highlightLegend.length > 0 && (
          <div className="highlight-legend" aria-label="학생별 하이라이트 색상">
            <span className="highlight-legend-title">하이라이트 색상</span>
            <div className="highlight-legend-items">
              {highlightLegend.map((item) => (
                <span className="highlight-legend-item" key={item.userId}>
                  <span className="highlight-legend-swatch" style={{ background: item.color }} />
                  {item.name}
                </span>
              ))}
            </div>
          </div>
        )}

        {annotationLocked && <div className="deadline-notice"><b>주석 작성 마감</b><span>{dueAt ? `${new Date(dueAt).toLocaleString("ko-KR")}에 마감되었습니다.` : "작성 기간이 종료되었습니다."}</span></div>}
        {saving && <div className="notice">의견 저장 중...</div>}
        {loadError && <div className="error-box">주석을 불러오지 못했습니다: {loadError}</div>}

        {highlights.length === 0 && !loadError ? (
          <div className="empty-discussion">
            <b>아직 공동 주석이 없습니다.</b>
            <p>PDF에서 문장을 드래그하고 첫 의견을 남겨보세요.</p>
          </div>
        ) : (
          <div className="threads">
            {highlights.map((h, index) => (
              <Thread
                key={h.id}
                number={index + 1}
                highlight={h}
                currentUserId={userId}
                onJump={() => jumpToHighlight(h)}
                onUpdated={load}
                authorColor={colorForUser(h.user_id)}
                annotationLocked={annotationLocked}
                active={activeThreadId === h.id}
              />
            ))}
          </div>
        )}
      </aside>
    </div>
  );
}

function Thread({
  highlight,
  currentUserId,
  number,
  onJump,
  onUpdated,
  authorColor,
  annotationLocked,
  active
}: {
  highlight: DbHighlight;
  currentUserId: string | null;
  number: number;
  onJump: () => void;
  onUpdated: () => Promise<void>;
  authorColor: string;
  annotationLocked: boolean;
  active: boolean;
}) {
  const supabase = createClient();
  const [replies, setReplies] = useState<any[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingComment, setEditingComment] = useState(false);
  const [commentDraft, setCommentDraft] = useState(highlight.comment);
  const [savingComment, setSavingComment] = useState(false);
  const [deletingComment, setDeletingComment] = useState(false);
  const [editingReplyId, setEditingReplyId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [deletingReplyId, setDeletingReplyId] = useState<string | null>(null);

  async function loadReplies() {
    const { data, error: replyError } = await supabase
      .from("replies")
      .select("id,body,created_at,user_id,profiles(display_name)")
      .eq("highlight_id", highlight.id)
      .order("created_at");
    if (replyError) {
      setError(replyError.message);
      return;
    }
    setError("");
    setReplies(data ?? []);
  }

  useEffect(() => {
    loadReplies();

    const channel = supabase
      .channel(`replies-${highlight.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "replies", filter: `highlight_id=eq.${highlight.id}` },
        () => loadReplies()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [highlight.id]);

  async function submit() {
    if (!text.trim() || !currentUserId || submitting) return;
    setSubmitting(true);
    const { error: submitError } = await supabase.from("replies").insert({
      highlight_id: highlight.id,
      user_id: currentUserId,
      body: text.trim()
    });
    setSubmitting(false);

    if (submitError) {
      setError(submitError.message);
      return;
    }
    setText("");
    await loadReplies();
  }

  async function saveCommentEdit() {
    if (!currentUserId || highlight.user_id !== currentUserId || !commentDraft.trim()) return;
    setSavingComment(true);
    const { error: updateError } = await supabase
      .from("highlights")
      .update({ comment: commentDraft.trim(), updated_at: new Date().toISOString() })
      .eq("id", highlight.id)
      .eq("user_id", currentUserId);
    setSavingComment(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setEditingComment(false);
    setError("");
    await onUpdated();
  }

  async function saveReplyEdit(replyId: string) {
    if (!currentUserId || !replyDraft.trim()) return;
    const { error: updateError } = await supabase
      .from("replies")
      .update({ body: replyDraft.trim() })
      .eq("id", replyId)
      .eq("user_id", currentUserId);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setEditingReplyId(null);
    setReplyDraft("");
    setError("");
    await loadReplies();
  }

  async function deleteComment() {
    if (!currentUserId || highlight.user_id !== currentUserId || deletingComment) return;
    if (!window.confirm("이 주석을 삭제할까요? 연결된 답글도 함께 삭제됩니다.")) return;
    setDeletingComment(true);
    const { error: deleteError } = await supabase
      .from("highlights")
      .delete()
      .eq("id", highlight.id)
      .eq("user_id", currentUserId);
    setDeletingComment(false);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setError("");
    await onUpdated();
  }

  async function deleteReply(replyId: string) {
    if (!currentUserId || deletingReplyId) return;
    if (!window.confirm("이 답글을 삭제할까요?")) return;
    setDeletingReplyId(replyId);
    const { error: deleteError } = await supabase
      .from("replies")
      .delete()
      .eq("id", replyId)
      .eq("user_id", currentUserId);
    setDeletingReplyId(null);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    setError("");
    await loadReplies();
  }

  return (
    <article id={`thread-${highlight.id}`} className={`comment ${active ? "comment-active" : ""}`}>
      <button className="comment-location" onClick={onJump} title="PDF의 해당 하이라이트로 이동">
        주석 {number} · 본문에서 보기
      </button>
      <div className="comment-author"><span className="author-color-dot" style={{ background: authorColor }} />{highlight.profiles?.display_name || "참여자"}</div>
      <div className={`annotation-type-badge type-${highlight.annotation_type || "comment"}`}>{annotationLabel(highlight.annotation_type)}</div>
      <div className="quote">“{highlight.quote || "선택한 영역"}”</div>
      <div className="comment-body-row">
        {editingComment ? (
          <div className="comment-edit-box">
            <textarea
              className="input"
              rows={3}
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
            />
            <div className="inline-actions">
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setEditingComment(false);
                  setCommentDraft(highlight.comment);
                }}
                disabled={savingComment}
              >
                취소
              </button>
              <button type="button" className="text-btn primary" onClick={saveCommentEdit} disabled={!commentDraft.trim() || savingComment}>
                {savingComment ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="comment-body">{highlight.comment}</div>
            {currentUserId === highlight.user_id && !annotationLocked && (
              <div className="owner-actions edit-link">
                <button type="button" className="text-btn" onClick={() => setEditingComment(true)} disabled={deletingComment}>
                  수정
                </button>
                <button type="button" className="text-btn danger" onClick={deleteComment} disabled={deletingComment}>
                  {deletingComment ? "삭제 중..." : "삭제"}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="reply-list">
        {replies.map((r) => (
          <div key={r.id} className="reply">
            <div className="reply-head">
              <b>{r.profiles?.display_name || "참여자"}</b>
              {currentUserId === r.user_id && !annotationLocked && editingReplyId !== r.id && (
                <div className="owner-actions">
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      setEditingReplyId(r.id);
                      setReplyDraft(r.body);
                    }}
                    disabled={deletingReplyId === r.id}
                  >
                    수정
                  </button>
                  <button
                    type="button"
                    className="text-btn danger"
                    onClick={() => deleteReply(r.id)}
                    disabled={deletingReplyId === r.id}
                  >
                    {deletingReplyId === r.id ? "삭제 중..." : "삭제"}
                  </button>
                </div>
              )}
            </div>
            {editingReplyId === r.id ? (
              <div className="reply-edit-box">
                <input className="input" value={replyDraft} onChange={(e) => setReplyDraft(e.target.value)} />
                <div className="inline-actions">
                  <button type="button" className="text-btn" onClick={() => setEditingReplyId(null)}>취소</button>
                  <button type="button" className="text-btn primary" onClick={() => saveReplyEdit(r.id)} disabled={!replyDraft.trim()}>저장</button>
                </div>
              </div>
            ) : (
              <span>{r.body}</span>
            )}
          </div>
        ))}
      </div>

      {error && <div className="inline-error">{error}</div>}
      {annotationLocked ? (
        <div className="reply-locked">마감 후에는 새 답글을 작성하거나 기존 의견을 수정·삭제할 수 없습니다.</div>
      ) : (
        <div className="reply-form">
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="답글을 입력하세요"
          />
          <button className="btn" onClick={submit} disabled={!text.trim() || submitting}>
            {submitting ? "저장..." : "등록"}
          </button>
        </div>
      )}
    </article>
  );
}
