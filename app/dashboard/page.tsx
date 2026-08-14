"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type PersonRow = {
  id: string;
  name: string;
  role: string;
  highlights: number;
  replies: number;
  papers: number;
  minutes: number;
  lastActivity: string | null;
};

type WeekRow = {
  weekNo: number;
  title: string;
  highlights: number;
  replies: number;
  minutes: number;
};

type PaperMeta = { id:string; title:string; weekNo:number; weekTitle:string };
type InstructorHighlight = { id:string; user_id:string; paper_id:string; quote:string; comment:string; created_at:string };
type InstructorReply = { id:string; user_id:string; highlight_id:string; body:string; created_at:string };

type StudentOpinionItem = {
  kind:"주석"|"답글";
  paperId:string;
  paperTitle:string;
  weekNo:number;
  quote:string;
  body:string;
  createdAt:string;
};

function fmtDate(value: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function csvCell(value: unknown) {
  const s = String(value ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

function downloadCsv(filename:string, rows:string[][]) {
  const csv = "\uFEFF" + rows.map(r => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type:"text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function safeFilename(value:string) {
  return value.replace(/[\\/:*?"<>|]/g,"_").replace(/\s+/g,"_").slice(0,90) || "student";
}

export default function Dashboard() {
  const supabase = createClient();
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [role, setRole] = useState<string>("student");
  const [name, setName] = useState("");
  const [courseTitle, setCourseTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [stats, setStats] = useState({ highlights: 0, replies: 0, papers: 0, days: 0, minutes: 0 });
  const [weekRows, setWeekRows] = useState<WeekRow[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [search, setSearch] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [instructorHighlights, setInstructorHighlights] = useState<InstructorHighlight[]>([]);
  const [instructorReplies, setInstructorReplies] = useState<InstructorReply[]>([]);
  const [paperMeta, setPaperMeta] = useState<PaperMeta[]>([]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError("");
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setLoggedIn(false);
        setLoading(false);
        return;
      }
      setLoggedIn(true);

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("display_name,role")
        .eq("id", user.id)
        .single();
      if (profileError) {
        setError(profileError.message);
        setLoading(false);
        return;
      }
      setRole(profile?.role || "student");
      setName(profile?.display_name || user.email || "사용자");

      const { data: enrollments } = await supabase
        .from("enrollments")
        .select("course_id,role")
        .eq("user_id", user.id);
      const courseId = enrollments?.[0]?.course_id as string | undefined;
      if (courseId) {
        const { data: course } = await supabase.from("courses").select("title").eq("id", courseId).single();
        setCourseTitle(course?.title || "");
      }

      if (profile?.role === "instructor" && courseId) {
        await loadInstructor(courseId);
      } else {
        await loadStudent(user.id, courseId);
      }
      setLoading(false);
    })();
  }, []);

  async function loadStudent(userId: string, courseId?: string) {
    const [{ data: h }, { data: r }, { data: a }] = await Promise.all([
      supabase.from("highlights").select("id,paper_id,created_at").eq("user_id", userId),
      supabase.from("replies").select("id,highlight_id,created_at").eq("user_id", userId),
      supabase.from("reading_activity").select("paper_id,seconds_spent,created_at").eq("user_id", userId)
    ]);

    const replyHighlightIds = (r ?? []).map((x: any) => x.highlight_id);
    let replyHighlightMap = new Map<string, string>();
    if (replyHighlightIds.length) {
      const { data: rh } = await supabase.from("highlights").select("id,paper_id").in("id", replyHighlightIds);
      replyHighlightMap = new Map((rh ?? []).map((x: any) => [x.id, x.paper_id]));
    }

    const paperIds = Array.from(new Set([
      ...(h ?? []).map((x: any) => x.paper_id),
      ...(r ?? []).map((x: any) => replyHighlightMap.get(x.highlight_id)).filter(Boolean),
      ...(a ?? []).map((x: any) => x.paper_id)
    ])) as string[];

    const dates = new Set([
      ...(h ?? []).map((x: any) => x.created_at?.slice(0, 10)),
      ...(r ?? []).map((x: any) => x.created_at?.slice(0, 10)),
      ...(a ?? []).map((x: any) => x.created_at?.slice(0, 10))
    ].filter(Boolean));

    const seconds = (a ?? []).reduce((sum: number, x: any) => sum + (x.seconds_spent || 0), 0);
    setStats({
      highlights: (h ?? []).length,
      replies: (r ?? []).length,
      papers: paperIds.length,
      days: dates.size,
      minutes: Math.round(seconds / 60)
    });

    if (!courseId) return;
    const { data: weeks } = await supabase.from("weeks").select("id,week_no,title").eq("course_id", courseId).order("week_no");
    const weekIds = (weeks ?? []).map((w: any) => w.id);
    if (!weekIds.length) return;
    const { data: papers } = await supabase.from("papers").select("id,week_id").in("week_id", weekIds);
    const paperToWeek = new Map((papers ?? []).map((p: any) => [p.id, p.week_id]));

    const counters = new Map<string, WeekRow>();
    for (const w of weeks ?? []) counters.set(w.id, { weekNo: w.week_no, title: w.title || `Week ${w.week_no}`, highlights: 0, replies: 0, minutes: 0 });
    for (const x of h ?? []) {
      const wid = paperToWeek.get((x as any).paper_id) as string | undefined;
      if (wid && counters.has(wid)) counters.get(wid)!.highlights += 1;
    }
    for (const x of r ?? []) {
      const pid = replyHighlightMap.get((x as any).highlight_id);
      const wid = pid ? paperToWeek.get(pid) as string | undefined : undefined;
      if (wid && counters.has(wid)) counters.get(wid)!.replies += 1;
    }
    for (const x of a ?? []) {
      const wid = paperToWeek.get((x as any).paper_id) as string | undefined;
      if (wid && counters.has(wid)) counters.get(wid)!.minutes += (x as any).seconds_spent || 0;
    }
    setWeekRows(Array.from(counters.values()).map(x => ({ ...x, minutes: Math.round(x.minutes / 60) })).sort((a, b) => a.weekNo - b.weekNo));
  }

  async function loadInstructor(courseId: string) {
    const { data: enrolled, error: enrollError } = await supabase
      .from("enrollments")
      .select("user_id,role,profiles(display_name)")
      .eq("course_id", courseId)
      .order("joined_at");
    if (enrollError) {
      setError(enrollError.message);
      return;
    }
    const userIds = (enrolled ?? []).map((e: any) => e.user_id);
    if (!userIds.length) return;

    const { data: weeks } = await supabase.from("weeks").select("id,week_no,title").eq("course_id", courseId).order("week_no");
    const weekIds = (weeks ?? []).map((w:any)=>w.id);
    const { data: papers } = weekIds.length
      ? await supabase.from("papers").select("id,title,week_id").in("week_id", weekIds)
      : { data: [] as any[] };
    const weekMap = new Map<string, any>((weeks ?? []).map((w:any)=>[w.id,w]));
    const metas:PaperMeta[] = (papers ?? []).map((p:any)=>({
      id:p.id,
      title:p.title,
      weekNo:weekMap.get(p.week_id)?.week_no ?? 0,
      weekTitle:weekMap.get(p.week_id)?.title || `Week ${weekMap.get(p.week_id)?.week_no ?? ""}`
    }));
    setPaperMeta(metas);
    const coursePaperIds = metas.map(p=>p.id);

    const [{ data: h }, { data: r }, { data: a }] = await Promise.all([
      coursePaperIds.length
        ? supabase.from("highlights").select("id,user_id,paper_id,quote,comment,created_at").in("paper_id", coursePaperIds)
        : Promise.resolve({data:[]} as any),
      supabase.from("replies").select("id,user_id,highlight_id,body,created_at").in("user_id", userIds),
      coursePaperIds.length
        ? supabase.from("reading_activity").select("user_id,paper_id,seconds_spent,created_at").in("paper_id", coursePaperIds).in("user_id", userIds)
        : Promise.resolve({data:[]} as any)
    ]);

    const highlights = ((h ?? []) as InstructorHighlight[]);
    const replies = ((r ?? []) as InstructorReply[]);
    setInstructorHighlights(highlights);
    setInstructorReplies(replies);

    const rows: PersonRow[] = (enrolled ?? []).map((e: any) => {
      const hh = highlights.filter((x) => x.user_id === e.user_id);
      const rr = replies.filter((x) => x.user_id === e.user_id);
      const aa = (a ?? []).filter((x: any) => x.user_id === e.user_id);
      const allDates = [
        ...hh.map((x) => x.created_at),
        ...rr.map((x) => x.created_at),
        ...aa.map((x: any) => x.created_at)
      ].filter(Boolean).sort();
      return {
        id: e.user_id,
        name: e.profiles?.display_name || "참여자",
        role: e.role,
        highlights: hh.length,
        replies: rr.length,
        papers: new Set([...hh.map((x) => x.paper_id), ...aa.map((x: any) => x.paper_id)]).size,
        minutes: Math.round(aa.reduce((sum: number, x: any) => sum + (x.seconds_spent || 0), 0) / 60),
        lastActivity: allDates.length ? allDates[allDates.length - 1] : null
      } as PersonRow;
    });
    setPeople(rows);

    const studentRows = rows.filter(x => x.role === "student");
    setStats({
      highlights: studentRows.reduce((s, x) => s + x.highlights, 0),
      replies: studentRows.reduce((s, x) => s + x.replies, 0),
      papers: new Set(highlights.filter((x) => studentRows.some(s => s.id === x.user_id)).map((x) => x.paper_id)).size,
      days: studentRows.filter(x => x.lastActivity).length,
      minutes: studentRows.reduce((s, x) => s + x.minutes, 0)
    });
  }

  const studentPeople = useMemo(() => people.filter(p => p.role === "student"), [people]);
  const filteredStudents = useMemo(() => {
    const q=search.trim().toLowerCase();
    if(!q) return studentPeople;
    return studentPeople.filter(p=>p.name.toLowerCase().includes(q));
  },[studentPeople,search]);

  const selectedStudent = useMemo(
    ()=>studentPeople.find(p=>p.id===selectedStudentId) ?? null,
    [studentPeople,selectedStudentId]
  );

  const studentOpinions = useMemo<StudentOpinionItem[]>(() => {
    if(!selectedStudentId) return [];
    const pMap=new Map<string, PaperMeta>(paperMeta.map(p=>[p.id,p]));
    const hMap=new Map<string, InstructorHighlight>(instructorHighlights.map(h=>[h.id,h]));
    const items:StudentOpinionItem[]=[];
    instructorHighlights.filter(h=>h.user_id===selectedStudentId).forEach(h=>{
      const p=pMap.get(h.paper_id);
      items.push({kind:"주석",paperId:h.paper_id,paperTitle:p?.title||"논문",weekNo:p?.weekNo||0,quote:h.quote,body:h.comment,createdAt:h.created_at});
    });
    instructorReplies.filter(r=>r.user_id===selectedStudentId).forEach(r=>{
      const parent=hMap.get(r.highlight_id);
      const p=parent ? pMap.get(parent.paper_id) : undefined;
      items.push({kind:"답글",paperId:parent?.paper_id||"",paperTitle:p?.title||"논문",weekNo:p?.weekNo||0,quote:parent?.quote||"",body:r.body,createdAt:r.created_at});
    });
    return items.sort((a,b)=>a.weekNo-b.weekNo || a.paperTitle.localeCompare(b.paperTitle) || a.createdAt.localeCompare(b.createdAt));
  },[selectedStudentId,instructorHighlights,instructorReplies,paperMeta]);

  function downloadSelectedStudent() {
    if(!selectedStudent) return;
    const rows=[
      ["학생","유형","주차","논문","관련 본문","의견/답글","작성일시"],
      ...studentOpinions.map(o=>[selectedStudent.name,o.kind,`Week ${o.weekNo}`,o.paperTitle,o.quote,o.body,new Date(o.createdAt).toLocaleString("ko-KR")])
    ];
    downloadCsv(`${safeFilename(selectedStudent.name)}_의견.csv`,rows);
  }

  function downloadAllStudents() {
    const pMap=new Map<string, PaperMeta>(paperMeta.map(p=>[p.id,p]));
    const hMap=new Map<string, InstructorHighlight>(instructorHighlights.map(h=>[h.id,h]));
    const nameMap=new Map<string,string>(studentPeople.map(p=>[p.id,p.name]));
    const rows:string[][]=[["학생","유형","주차","논문","관련 본문","의견/답글","작성일시"]];
    instructorHighlights.filter(h=>nameMap.has(h.user_id)).forEach(h=>{
      const p=pMap.get(h.paper_id);
      rows.push([nameMap.get(h.user_id)||"학생","주석",`Week ${p?.weekNo||0}`,p?.title||"논문",h.quote,h.comment,new Date(h.created_at).toLocaleString("ko-KR")]);
    });
    instructorReplies.filter(r=>nameMap.has(r.user_id)).forEach(r=>{
      const parent=hMap.get(r.highlight_id); const p=parent ? pMap.get(parent.paper_id):undefined;
      rows.push([nameMap.get(r.user_id)||"학생","답글",`Week ${p?.weekNo||0}`,p?.title||"논문",parent?.quote||"",r.body,new Date(r.created_at).toLocaleString("ko-KR")]);
    });
    downloadCsv(`${safeFilename(courseTitle||"PaperTogether")}_수강생_의견.csv`,rows);
  }

  if (loggedIn === false) return <main className="shell"><div className="card">먼저 논문 목록 화면에서 로그인하세요. <Link href="/">로그인 화면</Link></div></main>;

  return (
    <main className="shell dashboard-shell">
      <div className="topbar">
        <div>
          <div className="brand">{role === "instructor" ? "수업 참여 현황" : "내 활동 통계"}</div>
          <div className="muted">{courseTitle || "PaperTogether"} · {name}</div>
        </div>
        {role === "instructor" && <Link href="/discussion" className="btn secondary">토론 준비</Link>}<Link href="/" className="btn secondary">논문 목록</Link>
      </div>

      {loading ? <div className="card">활동 데이터를 불러오는 중...</div> : error ? <div className="error-box">{error}</div> : (
        <>
          <div className="stats five">
            <div className="stat"><b>{stats.highlights}</b><span>{role === "instructor" ? "학생 주석" : "하이라이트/의견"}</span></div>
            <div className="stat"><b>{stats.replies}</b><span>{role === "instructor" ? "학생 답글" : "답글"}</span></div>
            <div className="stat"><b>{stats.papers}</b><span>참여 논문</span></div>
            <div className="stat"><b>{stats.minutes}</b><span>읽기 시간(분)</span></div>
            <div className="stat"><b>{stats.days}</b><span>{role === "instructor" ? "활동 학생" : "활동 일수"}</span></div>
          </div>

          {role === "instructor" ? (
            <>
              <div className="card dashboard-section">
                <div className="section-head">
                  <div><h3>학생별 참여 현황</h3><p className="muted">학생을 검색하고, 한 학생이 남긴 주석과 답글을 모아서 확인할 수 있습니다.</p></div>
                  <div className="section-actions"><button className="btn secondary compact" onClick={downloadAllStudents}>전체 의견 다운로드</button><span className="count-badge">{studentPeople.length}명</span></div>
                </div>
                <div className="student-search-row">
                  <input className="input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="수강생 이름 검색" />
                  <span className="muted">{filteredStudents.length}명 표시</span>
                </div>
                <div className="table-wrap">
                  <table className="activity-table clickable-rows">
                    <thead><tr><th>학생</th><th>주석</th><th>답글</th><th>참여 논문</th><th>읽기(분)</th><th>최근 활동</th><th></th></tr></thead>
                    <tbody>
                      {filteredStudents.map(p => <tr key={p.id} className={selectedStudentId===p.id?"selected-row":""} onClick={()=>setSelectedStudentId(p.id)}><td><b>{p.name}</b></td><td>{p.highlights}</td><td>{p.replies}</td><td>{p.papers}</td><td>{p.minutes}</td><td>{fmtDate(p.lastActivity)}</td><td><button className="text-btn primary" type="button" onClick={(e)=>{e.stopPropagation();setSelectedStudentId(p.id)}}>의견 보기</button></td></tr>)}
                      {filteredStudents.length === 0 && <tr><td colSpan={7} className="muted">검색 결과가 없습니다.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <p className="dashboard-note">읽기 시간은 논문 화면이 활성 상태인 동안 약 1분 단위로 기록되는 참여 지표입니다.</p>
              </div>

              {selectedStudent && <div className="card dashboard-section student-opinion-panel">
                <div className="section-head">
                  <div><span className="eyebrow">수강생별 의견</span><h3>{selectedStudent.name}</h3><p className="muted">이 학생이 남긴 하이라이트 의견과 다른 사람의 주석에 남긴 답글을 함께 표시합니다.</p></div>
                  <div className="section-actions"><button className="btn secondary compact" onClick={downloadSelectedStudent}>이 학생 의견 다운로드</button><button className="text-btn" onClick={()=>setSelectedStudentId(null)}>닫기</button></div>
                </div>
                <div className="student-opinion-list">
                  {studentOpinions.map((o,index)=><article className="student-opinion-item" key={`${o.kind}-${o.createdAt}-${index}`}>
                    <div className="opinion-meta"><span className={o.kind==="주석"?"opinion-type":"opinion-type reply-type"}>{o.kind}</span><span>Week {o.weekNo}</span><span>{fmtDate(o.createdAt)}</span></div>
                    <Link href={`/paper/${o.paperId}`} className="opinion-paper-title">{o.paperTitle}</Link>
                    {o.quote && <div className="opinion-quote">“{o.quote}”</div>}
                    <div className="opinion-body">{o.body}</div>
                  </article>)}
                  {studentOpinions.length===0 && <div className="empty-box">아직 이 학생이 남긴 의견이나 답글이 없습니다.</div>}
                </div>
              </div>}
            </>
          ) : (
            <div className="card dashboard-section">
              <div className="section-head"><div><h3>주차별 참여</h3><p className="muted">어느 주차에서 읽기와 토론에 얼마나 참여했는지 확인할 수 있습니다.</p></div></div>
              <div className="week-grid">
                {weekRows.map(w => (
                  <div className="week-stat" key={w.weekNo}>
                    <div className="week-label">Week {w.weekNo}</div>
                    <b>{w.title}</b>
                    <div className="week-metrics"><span>주석 {w.highlights}</span><span>답글 {w.replies}</span><span>읽기 {w.minutes}분</span></div>
                  </div>
                ))}
                {weekRows.length === 0 && <div className="muted">아직 표시할 주차별 활동이 없습니다.</div>}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
