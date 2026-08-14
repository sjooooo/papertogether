"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

type Course={id:string;title:string;semester:string|null};
type Week={id:string;course_id:string;week_no:number;title:string|null};
type Paper={id:string;week_id:string;title:string;authors:string|null;sort_order:number};
type Enrollment={user_id:string;role:string;profiles?:{display_name?:string|null}|null};
type H={id:string;user_id:string;paper_id:string;quote:string;comment:string;annotation_type:string;created_at:string};
type R={id:string;user_id:string;highlight_id:string;body:string;created_at:string};
type A={user_id:string;paper_id:string;seconds_spent:number};

function annotationLabel(value?:string|null){
  return value==="question"?"질문":value==="critique"?"비판":value==="support"?"지지":value==="key_claim"?"핵심 주장":"일반 의견";
}
function normQuote(v:string){ return (v||"").replace(/\s+/g," ").trim(); }
function fmt(v:string){
  const d=new Date(v);
  return Number.isNaN(d.getTime())?"-":d.toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
}

function csvCell(value:unknown){
  const s=value==null?"":String(value);
  return `"${s.replace(/"/g,'""')}"`;
}
function safeFilename(value:string){
  return (value||"PaperTogether").replace(/[\\/:*?"<>|]/g,"_").trim()||"PaperTogether";
}
function downloadText(filename:string,text:string,type:string){
  const blob=new Blob([text],{type});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=filename;
  document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url);
}
function downloadCsv(filename:string,rows:unknown[][]){
  const csv="\uFEFF"+rows.map(row=>row.map(csvCell).join(",")).join("\r\n");
  downloadText(filename,csv,"text/csv;charset=utf-8");
}

export default function DiscussionPrep(){
  const supabase=createClient();
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [courses,setCourses]=useState<Course[]>([]);
  const [courseId,setCourseId]=useState("");
  const [weeks,setWeeks]=useState<Week[]>([]);
  const [weekId,setWeekId]=useState("");
  const [papers,setPapers]=useState<Paper[]>([]);
  const [paperId,setPaperId]=useState("");
  const [enrollments,setEnrollments]=useState<Enrollment[]>([]);
  const [highlights,setHighlights]=useState<H[]>([]);
  const [replies,setReplies]=useState<R[]>([]);
  const [activity,setActivity]=useState<A[]>([]);
  const [backupBusy,setBackupBusy]=useState(false);

  useEffect(()=>{(async()=>{
    setLoading(true);
    const {data:{user}}=await supabase.auth.getUser();
    if(!user){setError("로그인이 필요합니다.");setLoading(false);return}
    const {data:profile}=await supabase.from("profiles").select("role").eq("id",user.id).single();
    if(profile?.role!=="instructor"){setError("교수자만 사용할 수 있는 화면입니다.");setLoading(false);return}
    const {data,error:e}=await supabase.from("courses").select("id,title,semester").eq("created_by",user.id).order("created_at");
    if(e){setError(e.message);setLoading(false);return}
    const cs=(data||[]) as Course[]; setCourses(cs);
    if(cs[0]) await chooseCourse(cs[0].id);
    setLoading(false);
  })()},[]);

  async function chooseCourse(id:string){
    setCourseId(id);setWeekId("");setPaperId("");setError("");
    const [{data:w,error:we},{data:en,error:ee}]=await Promise.all([
      supabase.from("weeks").select("id,course_id,week_no,title").eq("course_id",id).order("week_no"),
      supabase.from("enrollments").select("user_id,role,profiles(display_name)").eq("course_id",id).order("joined_at")
    ]);
    if(we||ee){setError(we?.message||ee?.message||"데이터를 불러오지 못했습니다.");return}
    const ws=(w||[]) as Week[];setWeeks(ws);setEnrollments((en||[]) as Enrollment[]);
    if(ws[0]) await chooseWeek(ws[0].id);
    else {setPapers([]);setHighlights([]);setReplies([]);setActivity([])}
  }

  async function chooseWeek(id:string){
    setWeekId(id);setPaperId("");setError("");
    const {data,error:e}=await supabase.from("papers").select("id,week_id,title,authors,sort_order").eq("week_id",id).order("sort_order");
    if(e){setError(e.message);return}
    const ps=(data||[]) as Paper[];setPapers(ps);
    if(ps[0]) await choosePaper(ps[0].id);
    else {setHighlights([]);setReplies([]);setActivity([])}
  }

  async function choosePaper(id:string){
    setPaperId(id);setError("");
    const {data:h,error:he}=await supabase.from("highlights").select("id,user_id,paper_id,quote,comment,annotation_type,created_at").eq("paper_id",id).order("created_at");
    if(he){setError(he.message);return}
    const hs=(h||[]) as H[];setHighlights(hs);
    const hids=hs.map(x=>x.id);
    const [{data:r,error:re},{data:a,error:ae}]=await Promise.all([
      hids.length ? supabase.from("replies").select("id,user_id,highlight_id,body,created_at").in("highlight_id",hids).order("created_at") : Promise.resolve({data:[]} as any),
      supabase.from("reading_activity").select("user_id,paper_id,seconds_spent").eq("paper_id",id)
    ]);
    if(re||ae){setError(re?.message||ae?.message||"데이터를 불러오지 못했습니다.");return}
    setReplies((r||[]) as R[]);setActivity((a||[]) as A[]);
  }


  async function fetchCourseBackup(){
    if(!courseId) throw new Error("백업할 수업을 선택해 주세요.");
    const course=courses.find(c=>c.id===courseId);
    const {data:allWeeks,error:we}=await supabase.from("weeks").select("id,course_id,week_no,title,opens_at,due_at").eq("course_id",courseId).order("week_no");
    if(we) throw we;
    const weekIds=(allWeeks||[]).map((w:any)=>w.id);
    const {data:allPapers,error:pe}=weekIds.length
      ? await supabase.from("papers").select("id,week_id,title,authors,citation,sort_order,created_at").in("week_id",weekIds).order("sort_order")
      : {data:[],error:null} as any;
    if(pe) throw pe;
    const paperIds=(allPapers||[]).map((x:any)=>x.id);
    const [{data:allEnrollments,error:ee},{data:allHighlights,error:he},{data:allActivity,error:ae}]=await Promise.all([
      supabase.from("enrollments").select("user_id,role,joined_at,profiles(display_name)").eq("course_id",courseId).order("joined_at"),
      paperIds.length ? supabase.from("highlights").select("id,user_id,paper_id,quote,comment,annotation_type,created_at").in("paper_id",paperIds).order("created_at") : Promise.resolve({data:[],error:null} as any),
      paperIds.length ? supabase.from("reading_activity").select("user_id,paper_id,seconds_spent").in("paper_id",paperIds) : Promise.resolve({data:[],error:null} as any)
    ]);
    if(ee||he||ae) throw (ee||he||ae);
    const highlightIds=(allHighlights||[]).map((x:any)=>x.id);
    const {data:allReplies,error:re}=highlightIds.length
      ? await supabase.from("replies").select("id,user_id,highlight_id,body,created_at").in("highlight_id",highlightIds).order("created_at")
      : {data:[],error:null} as any;
    if(re) throw re;
    return {
      exported_at:new Date().toISOString(),
      course:course||{id:courseId},
      weeks:allWeeks||[],
      papers:allPapers||[],
      enrollments:allEnrollments||[],
      highlights:allHighlights||[],
      replies:allReplies||[],
      reading_activity:allActivity||[]
    };
  }

  async function downloadCourseBackup(){
    setBackupBusy(true);setError("");
    try{
      const data=await fetchCourseBackup();
      const title=safeFilename((data.course as any)?.title||"PaperTogether");
      downloadText(`${title}_전체백업_${new Date().toISOString().slice(0,10)}.json`,JSON.stringify(data,null,2),"application/json;charset=utf-8");
    }catch(e:any){setError(e?.message||"수업 전체 백업에 실패했습니다.");}
    finally{setBackupBusy(false);}
  }

  async function downloadCourseCsvSet(){
    setBackupBusy(true);setError("");
    try{
      const data=await fetchCourseBackup();
      const title=safeFilename((data.course as any)?.title||"PaperTogether");
      const weekMap=new Map((data.weeks as any[]).map(w=>[w.id,w]));
      const paperMap=new Map((data.papers as any[]).map(p=>[p.id,p]));
      const profileMap=new Map((data.enrollments as any[]).map(e=>[e.user_id,e.profiles?.display_name||"학생"]));
      const highlightMap=new Map((data.highlights as any[]).map(h=>[h.id,h]));

      downloadCsv(`${title}_01_수강생.csv`,[
        ["course_id","course_title","semester","user_id","student_name","role","joined_at"],
        ...(data.enrollments as any[]).map(e=>[(data.course as any)?.id,(data.course as any)?.title,(data.course as any)?.semester,e.user_id,e.profiles?.display_name||"",e.role,e.joined_at])
      ]);
      downloadCsv(`${title}_02_주석.csv`,[
        ["course_id","week_no","week_title","paper_id","paper_title","user_id","student_name","annotation_type","quote","comment","created_at"],
        ...(data.highlights as any[]).map(h=>{const p:any=paperMap.get(h.paper_id);const w:any=weekMap.get(p?.week_id);return[(data.course as any)?.id,w?.week_no,w?.title,p?.id,p?.title,h.user_id,profileMap.get(h.user_id)||"",annotationLabel(h.annotation_type),h.quote,h.comment,h.created_at]})
      ]);
      downloadCsv(`${title}_03_답글.csv`,[
        ["course_id","week_no","paper_id","paper_title","highlight_id","highlight_author","reply_user_id","reply_author","reply_body","created_at"],
        ...(data.replies as any[]).map(r=>{const h:any=highlightMap.get(r.highlight_id);const p:any=paperMap.get(h?.paper_id);const w:any=weekMap.get(p?.week_id);return[(data.course as any)?.id,w?.week_no,p?.id,p?.title,r.highlight_id,profileMap.get(h?.user_id)||"",r.user_id,profileMap.get(r.user_id)||"",r.body,r.created_at]})
      ]);
      downloadCsv(`${title}_04_읽기기록.csv`,[
        ["course_id","week_no","paper_id","paper_title","user_id","student_name","seconds_spent","minutes_spent"],
        ...(data.reading_activity as any[]).map(a=>{const p:any=paperMap.get(a.paper_id);const w:any=weekMap.get(p?.week_id);return[(data.course as any)?.id,w?.week_no,p?.id,p?.title,a.user_id,profileMap.get(a.user_id)||"",a.seconds_spent,Math.round((a.seconds_spent||0)/60)]})
      ]);
    }catch(e:any){setError(e?.message||"CSV 다운로드에 실패했습니다.");}
    finally{setBackupBusy(false);}
  }

  const students=useMemo(()=>enrollments.filter(e=>e.role==="student"),[enrollments]);
  const nameMap=useMemo(()=>new Map(enrollments.map(e=>[e.user_id,e.profiles?.display_name||"참여자"])),[enrollments]);
  const studentIds=useMemo(()=>new Set(students.map(s=>s.user_id)),[students]);
  const studentHighlights=useMemo(()=>highlights.filter(h=>studentIds.has(h.user_id)),[highlights,studentIds]);
  const studentReplies=useMemo(()=>replies.filter(r=>studentIds.has(r.user_id)),[replies,studentIds]);

  const replyMap=useMemo(()=>{
    const m=new Map<string,R[]>();
    for(const r of replies){const xs=m.get(r.highlight_id)||[];xs.push(r);m.set(r.highlight_id,xs)}
    return m;
  },[replies]);

  const activeStudentIds=useMemo(()=>{
    const s=new Set<string>();
    studentHighlights.forEach(h=>s.add(h.user_id));studentReplies.forEach(r=>s.add(r.user_id));
    return s;
  },[studentHighlights,studentReplies]);

  const readStudentIds=useMemo(()=>new Set(activity.filter(a=>studentIds.has(a.user_id)).map(a=>a.user_id)),[activity,studentIds]);

  const activityByStudent=useMemo(()=>{
    const m=new Map<string,number>();
    for(const a of activity){
      if(!studentIds.has(a.user_id)) continue;
      m.set(a.user_id,(m.get(a.user_id)||0)+(a.seconds_spent||0));
    }
    return m;
  },[activity,studentIds]);

  const participationRows=useMemo(()=>students.map(s=>{
    const hs=studentHighlights.filter(h=>h.user_id===s.user_id);
    const rs=studentReplies.filter(r=>r.user_id===s.user_id);
    const seconds=activityByStudent.get(s.user_id)||0;
    return {
      userId:s.user_id,
      name:s.profiles?.display_name||"학생",
      highlights:hs.length,
      replies:rs.length,
      minutes:Math.round(seconds/60),
      types:new Set(hs.map(h=>h.annotation_type||"comment")).size,
      participated:hs.length>0||rs.length>0
    };
  }).sort((a,b)=>(Number(b.participated)-Number(a.participated))||(b.highlights+b.replies)-(a.highlights+a.replies)||a.name.localeCompare(b.name,"ko")),[students,studentHighlights,studentReplies,activityByStudent]);

  const avgHighlights=students.length?studentHighlights.length/students.length:0;
  const avgReplies=students.length?studentReplies.length/students.length:0;
  const participationRate=students.length?Math.round(activeStudentIds.size/students.length*100):0;
  const readingRate=students.length?Math.round(readStudentIds.size/students.length*100):0;
  const totalReadingMinutes=Math.round(Array.from(activityByStudent.values()).reduce((a,b)=>a+b,0)/60);
  const avgReadingMinutes=students.length?Math.round(totalReadingMinutes/students.length):0;

  const annotationCounts=useMemo(()=>{
    const base:{[key:string]:number}={question:0,critique:0,support:0,key_claim:0,comment:0};
    for(const h of studentHighlights){
      const key=h.annotation_type||"comment";
      base[key]=(base[key]||0)+1;
    }
    return base;
  },[studentHighlights]);

  const quoteGroups=useMemo(()=>{
    const m=new Map<string,{quote:string;items:H[];users:Set<string>}>();
    for(const h of studentHighlights){
      const key=normQuote(h.quote);
      if(!key)continue;
      const g=m.get(key)||{quote:h.quote,items:[],users:new Set<string>()};
      g.items.push(h);g.users.add(h.user_id);m.set(key,g);
    }
    return Array.from(m.values()).sort((a,b)=>b.users.size-a.users.size || b.items.length-a.items.length).slice(0,10);
  },[studentHighlights]);

  const selectedCourse=courses.find(c=>c.id===courseId);
  const selectedWeek=weeks.find(w=>w.id===weekId);
  const selectedPaper=papers.find(p=>p.id===paperId);

  if(loading)return <main className="shell"><div className="card">토론 준비 화면을 불러오는 중...</div></main>;

  return <main className="shell discussion-prep-shell">
    <div className="topbar">
      <div><div className="brand">수업 토론 준비</div><div className="muted">학생들이 어디를 읽고 어떤 의견을 남겼는지 논문별로 통합해서 확인합니다.</div></div>
      <div className="manage-nav discussion-top-actions"><Link className="btn secondary" href="/manage">수업 관리</Link><div className="discussion-nav-pair"><Link className="btn secondary" href="/dashboard">참여 통계</Link><Link className="btn secondary" href="/">논문 목록</Link></div></div>
    </div>
    {error&&<div className="error-box">{error}</div>}

    <section className="card prep-selector">
      <label>수업
        <select className="input" value={courseId} onChange={e=>chooseCourse(e.target.value)}>
          {courses.map(c=><option key={c.id} value={c.id}>{c.title}{c.semester?` · ${c.semester}`:""}</option>)}
        </select>
      </label>
      <label>주차
        <select className="input" value={weekId} onChange={e=>chooseWeek(e.target.value)}>
          {weeks.map(w=><option key={w.id} value={w.id}>Week {w.week_no} · {w.title||`Week ${w.week_no}`}</option>)}
        </select>
      </label>
      <label>논문
        <select className="input" value={paperId} onChange={e=>choosePaper(e.target.value)}>
          {papers.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </label>
    </section>

    <section className="card course-backup-bar">
      <div>
        <h3>수업 데이터 백업</h3>
        <p className="muted">선택한 수업의 수강생·주차·논문·주석·답글·읽기 기록을 보관하거나 분석용 CSV로 내려받습니다.</p>
      </div>
      <div className="course-backup-actions">
        <button className="btn secondary" disabled={backupBusy||!courseId} onClick={downloadCourseBackup}>{backupBusy?"준비 중...":"전체 백업(JSON)"}</button>
        <button className="btn secondary" disabled={backupBusy||!courseId} onClick={downloadCourseCsvSet}>{backupBusy?"준비 중...":"분석용 CSV 4종"}</button>
      </div>
    </section>

    {!selectedPaper ? <div className="card empty-box">선택한 주차에 등록된 논문이 없습니다.</div> : <>
      <section className="card prep-paper-head">
        <div>
          <span className="eyebrow">{selectedCourse?.title} · Week {selectedWeek?.week_no}</span>
          <h2>{selectedPaper.title}</h2>
          <p className="muted">{selectedPaper.authors||"저자 정보 없음"}</p>
        </div>
        <Link href={`/paper/${selectedPaper.id}`} className="btn secondary">논문과 주석 열기</Link>
      </section>

      <div className="stats five paper-summary-stats">
        <div className="stat"><b>{participationRate}%</b><span>참여율 · {activeStudentIds.size}/{students.length}명</span></div>
        <div className="stat"><b>{studentHighlights.length}</b><span>학생 주석 · 1인 평균 {avgHighlights.toFixed(1)}</span></div>
        <div className="stat"><b>{studentReplies.length}</b><span>학생 답글 · 1인 평균 {avgReplies.toFixed(1)}</span></div>
        <div className="stat"><b>{readingRate}%</b><span>읽기 기록 · {readStudentIds.size}/{students.length}명</span></div>
        <div className="stat"><b>{avgReadingMinutes}분</b><span>1인 평균 읽기 · 총 {totalReadingMinutes}분</span></div>
      </div>

      <section className="card dashboard-section paper-participation-summary">
        <div className="section-head">
          <div>
            <h3>학생별 참여 요약</h3>
            <p className="muted">이 논문에서 각 학생의 읽기·주석·답글 참여를 한 화면에서 비교합니다.</p>
          </div>
          <span className="count-badge">{students.length}명</span>
        </div>
        <div className="paper-participation-table-wrap">
          <table className="paper-participation-table">
            <thead><tr><th>학생</th><th>참여</th><th>주석</th><th>답글</th><th>주석 유형</th><th>읽기 시간</th></tr></thead>
            <tbody>
              {participationRows.map(row=><tr key={row.userId}>
                <td><b>{row.name}</b></td>
                <td><span className={`participation-status ${row.participated?"on":"off"}`}>{row.participated?"참여":"미참여"}</span></td>
                <td>{row.highlights}</td>
                <td>{row.replies}</td>
                <td>{row.types}</td>
                <td>{row.minutes}분</td>
              </tr>)}
            </tbody>
          </table>
          {students.length===0&&<div className="empty-box">등록된 학생이 없습니다.</div>}
        </div>
      </section>

      <section className="card annotation-type-summary">
        <div className="section-head">
          <div><h3>주석 유형 분포</h3><p className="muted">학생들이 남긴 주석을 유형별로 요약합니다.</p></div>
        </div>
        <div className="annotation-type-stats">
          <div><b>{annotationCounts.question}</b><span>질문</span></div>
          <div><b>{annotationCounts.critique}</b><span>비판</span></div>
          <div><b>{annotationCounts.support}</b><span>지지</span></div>
          <div><b>{annotationCounts.key_claim}</b><span>핵심 주장</span></div>
          <div><b>{annotationCounts.comment}</b><span>일반 의견</span></div>
        </div>
      </section>

      <section className="card dashboard-section">
        <div className="section-head">
          <div><h3>많이 표시된 구절</h3><p className="muted">동일한 구절을 여러 학생이 하이라이트한 경우 참여 학생 수가 많은 순서로 표시합니다.</p></div>
          <span className="count-badge">{quoteGroups.length}</span>
        </div>
        <div className="prep-quote-groups">
          {quoteGroups.map((g,i)=><article className="prep-quote-group" key={`${i}-${normQuote(g.quote).slice(0,60)}`}>
            <div className="prep-quote-rank">{i+1}</div>
            <div className="prep-quote-content">
              <div className="prep-quote-bar"><span>{g.users.size}명 표시</span><span>{g.items.length}개 의견</span></div>
              <div className="prep-quote-text">“{g.quote}”</div>
              <div className="prep-quote-comments">
                {g.items.map(h=><div className="prep-comment" key={h.id}>
                  <div className="prep-comment-meta"><span className={`annotation-type-badge type-${h.annotation_type||"comment"}`}>{annotationLabel(h.annotation_type)}</span><b>{nameMap.get(h.user_id)||"학생"}</b><span>{fmt(h.created_at)}</span></div>
                  <div>{h.comment}</div>
                  {(replyMap.get(h.id)||[]).length>0&&<div className="prep-replies">
                    {(replyMap.get(h.id)||[]).map(r=><div key={r.id}><b>↳ {nameMap.get(r.user_id)||"참여자"}</b> {r.body}</div>)}
                  </div>}
                </div>)}
              </div>
            </div>
          </article>)}
          {quoteGroups.length===0&&<div className="empty-box">아직 학생 하이라이트가 없습니다.</div>}
        </div>
      </section>

      <section className="card dashboard-section">
        <div className="section-head">
          <div><h3>전체 주석 통합 보기</h3><p className="muted">이 논문에 남겨진 학생 주석과 그에 달린 답글을 작성 순서대로 확인합니다.</p></div>
          <span className="count-badge">{studentHighlights.length}개</span>
        </div>
        <div className="prep-all-comments">
          {studentHighlights.map(h=><article className="student-opinion-item" key={h.id}>
            <div className="opinion-meta"><span className={`annotation-type-badge type-${h.annotation_type||"comment"}`}>{annotationLabel(h.annotation_type)}</span><b>{nameMap.get(h.user_id)||"학생"}</b><span>{fmt(h.created_at)}</span></div>
            <div className="opinion-quote">“{h.quote}”</div>
            <div className="opinion-body">{h.comment}</div>
            {(replyMap.get(h.id)||[]).length>0&&<div className="prep-replies full">
              {(replyMap.get(h.id)||[]).map(r=><div key={r.id}><b>↳ {nameMap.get(r.user_id)||"참여자"}</b><span>{r.body}</span><small>{fmt(r.created_at)}</small></div>)}
            </div>}
          </article>)}
          {studentHighlights.length===0&&<div className="empty-box">아직 학생 주석이 없습니다.</div>}
        </div>
      </section>
    </>}
  </main>
}
