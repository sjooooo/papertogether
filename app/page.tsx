"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Course = { id:string; title:string; semester:string|null; code:string|null };
type Paper = {
  id: string;
  title: string;
  authors: string | null;
  sort_order: number;
  weeks: {
    id:string;
    course_id:string;
    week_no: number;
    opens_at: string | null;
    due_at: string | null;
    title: string | null;
    courses: Course | null;
  } | null;
};
type Enrollment = { course_id:string; role:string; courses:Course|null };

export default function Home() {
  const supabase = createClient();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [dataError, setDataError] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [joinMessage, setJoinMessage] = useState("");
  const [joinBusy, setJoinBusy] = useState(false);
  const [authMode, setAuthMode] = useState<"login"|"signup">("login");
  const [displayName, setDisplayName] = useState("");

  async function loadMembership(uid:string) {
    const { data, error } = await supabase
      .from("enrollments")
      .select("course_id,role,courses(id,title,semester,code)")
      .eq("user_id", uid);
    if (error) { setDataError(error.message); return []; }
    const rows = (data ?? []) as unknown as Enrollment[];
    setEnrollments(rows);
    return rows;
  }

  async function loadPapers() {
    setLoading(true);
    setDataError("");
    const [{ data, error }, { data: auth }] = await Promise.all([
      supabase.from("papers").select("id,title,authors,sort_order,weeks!inner(id,course_id,week_no,opens_at,due_at,title,courses!inner(id,title,semester,code))"),
      supabase.auth.getUser()
    ]);
    if (error) setDataError(error.message);
    let rows = ((data as unknown as Paper[]) ?? []).sort((a,b) => {
      const ca=a.weeks?.courses?.title??"", cb=b.weeks?.courses?.title??"";
      return ca.localeCompare(cb) || (a.weeks?.week_no ?? 0) - (b.weeks?.week_no ?? 0) || a.sort_order - b.sort_order;
    });
    setPapers(rows);
    setLoading(false);
  }

  async function refreshUserData(uid:string) {
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", uid).single();
    setRole(profile?.role ?? null);
    await Promise.all([loadMembership(uid), loadPapers()]);
  }

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const emailNow = session?.user?.email ?? null;
      setUserEmail(emailNow);
      if (emailNow && session?.user?.id) await refreshUserData(session.user.id);
      else setLoading(false);
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const emailNow = session?.user?.email ?? null;
      setUserEmail(emailNow);
      if (emailNow && session?.user?.id) refreshUserData(session.user.id);
      else { setPapers([]); setEnrollments([]); setRole(null); }
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const grouped = useMemo(() => {
    const courses = new Map<string,{course:Course; weeks:Map<string,{week:NonNullable<Paper["weeks"]>; papers:Paper[]}>}>();
    papers.forEach(p => {
      const w=p.weeks, c=w?.courses;
      if(!w||!c) return;
      if(!courses.has(c.id)) courses.set(c.id,{course:c,weeks:new Map()});
      const cm=courses.get(c.id)!;
      if(!cm.weeks.has(w.id)) cm.weeks.set(w.id,{week:w,papers:[]});
      cm.weeks.get(w.id)!.papers.push(p);
    });
    return Array.from(courses.values()).map(c=>({
      ...c,
      weeks:Array.from(c.weeks.values()).sort((a,b)=>a.week.week_no-b.week.week_no)
    }));
  },[papers]);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthError("");
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setAuthError(error.message);
  }
  async function signOut() { await supabase.auth.signOut(); }
  async function signUp(e: React.FormEvent) {
    e.preventDefault(); setAuthError("");
    const { data, error } = await supabase.auth.signUp({ email, password, options:{ data:{ display_name: displayName.trim() || "학생" } } });
    if (error) { setAuthError(error.message); return; }
    if (!data.session) setAuthError("가입 확인 이메일을 보냈습니다. 이메일 인증 후 로그인하세요.");
  }
  async function joinCourse(e: React.FormEvent) {
    e.preventDefault(); if (!joinCode.trim()) return;
    const { data:{user} } = await supabase.auth.getUser();
    if(!user) return;
    setJoinBusy(true); setJoinMessage("");
    const { data, error } = await supabase.rpc("join_course_by_code", { _code: joinCode.trim() });
    setJoinBusy(false);
    if (error) { setJoinMessage(error.message.includes("Invalid course code") ? "수업 코드를 확인해 주세요." : error.message); return; }
    const course = Array.isArray(data) ? data[0] : data;
    setJoinMessage(`${course?.course_title || "수업"}에 참여했습니다.`); setJoinCode("");
    await Promise.all([loadMembership(user.id),loadPapers()]);
  }

  if (!userEmail) return (
    <main className="shell">
      <div className="topbar"><div><div className="brand">PaperTogether</div><div className="muted">함께 읽고, 근거에 표시하고, 토론하는 논문 세미나<br/>Read together, mark the evidence, and discuss: A paper seminar</div></div></div>
      <div className="card" style={{maxWidth:520, margin:"70px auto"}}>
        <div className="auth-tabs"><button className={authMode==="login"?"active":""} onClick={()=>{setAuthMode("login");setAuthError("")}}>로그인</button><button className={authMode==="signup"?"active":""} onClick={()=>{setAuthMode("signup");setAuthError("")}}>학생 회원가입</button></div>
        <h2 style={{marginTop:18}}>{authMode==="login"?"로그인":"학생 계정 만들기"}</h2>
        <p className="muted">{authMode==="login"?"교수자 또는 학생 계정으로 로그인하세요.":"계정을 만든 뒤 교수자가 알려준 수업 코드로 참여할 수 있습니다."}</p>
        <form onSubmit={authMode==="login"?signIn:signUp} style={{display:"grid", gap:12}}>
          {authMode==="signup" && <input className="input" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="이름 (예: 홍길동)" required />}
          <input className="input" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="이메일" required />
          <input className="input" type="password" minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="비밀번호 (6자 이상)" required />
          {authError && <div className={authError.includes("이메일")?"notice":"inline-error"}>{authError}</div>}
          <button className="btn" type="submit">{authMode==="login"?"로그인":"회원가입"}</button>
        </form>
      </div>
    </main>
  );

  const studentEnrollments=enrollments.filter(e=>e.role==="student");
  const isEnrolledStudent=role!=="instructor" && studentEnrollments.length>0;

  return (
    <main className="shell paper-list-shell">
      <div className="topbar">
        <div><div className="brand">PaperTogether</div><div className="muted">함께 읽고, 근거에 표시하고, 토론하는 논문 세미나<br/>Read together, mark the evidence, and discuss: A paper seminar</div></div>
        <div style={{display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", justifyContent:"flex-end"}}>
          <span className="muted">{userEmail}</span>
          {role === "instructor" && <Link className="btn secondary" href="/manage">수업 관리</Link>}
          <Link className="btn secondary" href="/dashboard">{role === "instructor" ? "참여 통계" : "내 활동 통계"}</Link>
          <button className="btn secondary" onClick={signOut}>로그아웃</button>
        </div>
      </div>

      {role !== "instructor" && <section className="card join-course-card"><div><h3>수업 참여</h3><p className="muted">교수자에게 받은 수업 코드를 입력하면 해당 수업의 읽기자료가 나타납니다. 다른 수업 코드도 추가로 등록할 수 있습니다.</p></div><form onSubmit={joinCourse}><input className="input" value={joinCode} onChange={e=>setJoinCode(e.target.value.toUpperCase())} placeholder="수업 코드"/><button className="btn" disabled={joinBusy}>{joinBusy?"참여 중...":"수업 참여"}</button></form>{joinMessage&&<div className={joinMessage.includes("참여했습니다")?"success-box":"inline-error"}>{joinMessage}</div>}</section>}

      {isEnrolledStudent && <section className="enrollment-summary">{studentEnrollments.map(e=><div className="card enrolled-course-card" key={e.course_id}><div><span className="eyebrow">수강 중인 수업</span><h2>{e.courses?.title||"수업"}</h2><p className="muted">{e.courses?.semester||"학기 정보 없음"}</p></div><span className="status-chip">참여 중</span></div>)}</section>}

      {dataError && <div className="card" style={{color:"#b91c1c"}}>데이터를 불러오지 못했습니다: {dataError}</div>}
      {loading ? <div className="card">불러오는 중...</div> : papers.length===0 ? <div className="card"><h3>아직 표시할 수 있는 논문이 없습니다.</h3><p className="muted">수업 참여 상태와 공개일을 확인해 주세요.</p></div> :
        <div className="course-reading-list">
          {grouped.map(({course,weeks})=><section className="course-block" key={course.id}>
            {grouped.length>1 && <div className="course-block-head"><div><span className="eyebrow">수업</span><h2>{course.title}</h2></div><span className="muted">{course.semester||""}</span></div>}
            <div className="week-sections">
              {weeks.map(({week,papers})=>{
                const locked = role !== "instructor" && !!week.opens_at && new Date(week.opens_at).getTime() > Date.now();
                return <section className={`card week-section ${locked?"week-locked":""}`} key={week.id}>
                <div className="week-section-head">
                  <div><span className="week-kicker">Week {week.week_no}</span><h2>{week.title || `Week ${week.week_no}`}</h2></div>
                  <div className="week-meta">
                    {locked && week.opens_at && <span className="locked-chip">공개 예정 · {new Date(week.opens_at).toLocaleString()}</span>}
                    {!locked && week.due_at && <span>마감 {new Date(week.due_at).toLocaleString()}</span>}
                    <span>{papers.length}편</span>
                  </div>
                </div>
                <div className="week-paper-list">
                  {papers.map((p,i)=> locked ?
                    <div key={p.id} className="paper-list-item paper-list-item-locked" aria-disabled="true">
                      <span className="paper-list-number">{i+1}</span>
                      <div className="paper-list-copy"><h3>{p.title}</h3><p className="muted">{p.authors||"저자 정보 없음"}</p></div>
                      <span className="paper-list-lock">공개 전</span>
                    </div>
                    :
                    <Link key={p.id} href={`/paper/${p.id}`} className="paper-list-item">
                      <span className="paper-list-number">{i+1}</span>
                      <div className="paper-list-copy"><h3>{p.title}</h3><p className="muted">{p.authors||"저자 정보 없음"}</p></div>
                      <span className="paper-list-arrow">→</span>
                    </Link>)}
                </div>
              </section>})}
            </div>
          </section>)}
        </div>}
    </main>
  );
}
