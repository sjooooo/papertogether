"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
type Week={id:string;course_id:string;week_no:number;title:string|null;opens_at:string|null;due_at:string|null};
type Paper={id:string;week_id:string;title:string;authors:string|null;citation:string|null;storage_path:string;sort_order:number};
type RosterRow={user_id:string;role:string;profiles:{display_name:string|null}|null};
type Course={id:string;title:string;semester:string|null;code:string|null;created_by:string};
const toLocal=(v:string|null)=>v?new Date(v).toLocaleString("sv-SE",{hour12:false}).replace(" ","T").slice(0,16):"";
const toIso=(v:string)=>v?new Date(v).toISOString():null;
const safe=(s:string)=>s.replace(/[\\/]/g,"-");
export default function ManagePage(){
 const supabase=createClient(),router=useRouter();
 const [courseId,setCourseId]=useState(""),[courseTitle,setCourseTitle]=useState(""),[courseCode,setCourseCode]=useState(""),[userId,setUserId]=useState("");
 const [courses,setCourses]=useState<Course[]>([]),[newCourseTitle,setNewCourseTitle]=useState(""),[newCourseSemester,setNewCourseSemester]=useState("");
 const [editCourseTitle,setEditCourseTitle]=useState(""),[editCourseSemester,setEditCourseSemester]=useState("");
 const [roster,setRoster]=useState<RosterRow[]>([]);
 const [weeks,setWeeks]=useState<Week[]>([]),[papers,setPapers]=useState<Paper[]>([]); const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [newWeekNo,setNewWeekNo]=useState(1),[newWeekTitle,setNewWeekTitle]=useState("");
 const [deletePlan,setDeletePlan]=useState<null|{kind:"course"|"week"|"paper";title:string;details:string[];confirmText:string;run:()=>Promise<void>}>(null);
 const [deleteConfirm,setDeleteConfirm]=useState("");
 async function load(cid?:string){const target=cid||courseId;if(!target)return;const [{data:w,error:we},{data:p,error:pe}]=await Promise.all([supabase.from("weeks").select("id,course_id,week_no,title,opens_at,due_at").eq("course_id",target).order("week_no"),supabase.from("papers").select("id,week_id,title,authors,citation,storage_path,sort_order").order("sort_order")]);if(we||pe){setError(we?.message||pe?.message||"불러오기 실패");return;}const ww=(w||[]) as Week[];setWeeks(ww);const ids=new Set(ww.map(x=>x.id));setPapers(((p||[]) as Paper[]).filter(x=>ids.has(x.week_id)));setNewWeekNo(ww.length?Math.max(...ww.map(x=>x.week_no))+1:1)}
 useEffect(()=>{(async()=>{const {data:{user}}=await supabase.auth.getUser();if(!user){router.replace("/");return}setUserId(user.id);const {data:profile}=await supabase.from("profiles").select("role").eq("id",user.id).single();if(profile?.role!=="instructor"){router.replace("/");return}const {data:owned,error:ce}=await supabase.from("courses").select("id,title,semester,code,created_by").eq("created_by",user.id).order("created_at");if(ce){setError(ce.message);setLoading(false);return}const list=(owned||[]) as Course[];setCourses(list);if(!list.length){setLoading(false);return}await selectCourse(list[0]);setLoading(false)})()},[]);
 async function selectCourse(c:Course){setCourseId(c.id);setCourseTitle(c.title);setCourseCode(c.code||"");setEditCourseTitle(c.title);setEditCourseSemester(c.semester||"");setError("");await Promise.all([load(c.id),loadRoster(c.id)])}
 async function refreshCourses(selectId?:string){const {data,error:e}=await supabase.from("courses").select("id,title,semester,code,created_by").eq("created_by",userId).order("created_at");if(e){setError(e.message);return}const list=(data||[]) as Course[];setCourses(list);const chosen=list.find(c=>c.id===selectId)||list.find(c=>c.id===courseId)||list[0];if(chosen)await selectCourse(chosen)}
 async function saveCourseInfo(){
   if(!courseId)return;
   if(!editCourseTitle.trim()){setError("수업명을 입력하세요.");return}
   setBusy(true);setError("");
   const {error:e}=await supabase.from("courses").update({
     title:editCourseTitle.trim(),
     semester:editCourseSemester.trim()||null
   }).eq("id",courseId);
   setBusy(false);
   if(e){setError(e.message);return}
   setCourseTitle(editCourseTitle.trim());
   setCourses(xs=>xs.map(c=>c.id===courseId?{...c,title:editCourseTitle.trim(),semester:editCourseSemester.trim()||null}:c));
 }
 async function createCourse(){if(!newCourseTitle.trim()){setError("수업명을 입력하세요.");return}setBusy(true);setError("");const {data,error:e}=await supabase.rpc("create_course_for_instructor",{_title:newCourseTitle.trim(),_semester:newCourseSemester.trim()||null});setBusy(false);if(e){setError(e.message);return}const row=Array.isArray(data)?data[0]:data;setNewCourseTitle("");setNewCourseSemester("");await refreshCourses(row?.course_id)}
 const byWeek=useMemo(()=>{const m=new Map<string,Paper[]>();weeks.forEach(w=>m.set(w.id,[]));papers.forEach(p=>m.get(p.week_id)?.push(p));m.forEach(a=>a.sort((x,y)=>x.sort_order-y.sort_order));return m},[weeks,papers]);

 async function loadRoster(cid?:string){const target=cid||courseId;if(!target)return;const {data,error:e}=await supabase.from("enrollments").select("user_id,role,profiles(display_name)").eq("course_id",target).order("role");if(e){setError(e.message);return}setRoster((data||[]) as unknown as RosterRow[])}
 async function saveCourseCode(){const code=courseCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g,"");if(code.length<4){setError("수업 코드는 영문/숫자 4자 이상으로 입력하세요.");return}setBusy(true);setError("");const {error:e}=await supabase.from("courses").update({code}).eq("id",courseId);setBusy(false);if(e)setError(e.message);else setCourseCode(code)}
 async function removeStudent(r:RosterRow){if(r.role!=="student")return;if(!confirm(`${r.profiles?.display_name||"이 학생"}을 수강생 명단에서 제외할까요? 학생의 기존 주석 기록은 삭제되지 않습니다.`))return;setBusy(true);const {error:e}=await supabase.from("enrollments").delete().eq("course_id",courseId).eq("user_id",r.user_id);setBusy(false);if(e)setError(e.message);else await loadRoster()}
 async function createWeek(){setBusy(true);setError("");const {error:e}=await supabase.from("weeks").insert({course_id:courseId,week_no:newWeekNo,title:newWeekTitle.trim()||null});setBusy(false);if(e)setError(e.message);else{setNewWeekTitle("");await load()}}
 async function saveWeek(w:Week){setBusy(true);const {error:e}=await supabase.from("weeks").update({week_no:w.week_no,title:w.title||null,opens_at:w.opens_at,due_at:w.due_at}).eq("id",w.id);setBusy(false);if(e)setError(e.message);else await load()}
 async function countPaperData(paperIds:string[]){
   if(!paperIds.length)return {highlights:0,replies:0,reading:0};
   const {data:hs,error:he}=await supabase.from("highlights").select("id").in("paper_id",paperIds);
   if(he)throw he;
   const hids=(hs||[]).map((x:any)=>x.id);
   const [{count:reading,error:ae},{count:replies,error:re}]=await Promise.all([
     supabase.from("reading_activity").select("*",{count:"exact",head:true}).in("paper_id",paperIds),
     hids.length?supabase.from("replies").select("*",{count:"exact",head:true}).in("highlight_id",hids):Promise.resolve({count:0,error:null} as any)
   ]);
   if(ae||re)throw(ae||re);
   return {highlights:hids.length,replies:replies||0,reading:reading||0};
 }
 async function requestDeleteWeek(w:Week){
   try{
     const ps=byWeek.get(w.id)||[],stats=await countPaperData(ps.map(p=>p.id));
     setDeleteConfirm("");
     setDeletePlan({kind:"week",title:`Week ${w.week_no} 삭제`,confirmText:`Week ${w.week_no}`,details:[`논문 ${ps.length}편`,`주석 ${stats.highlights}개`,`답글 ${stats.replies}개`,`읽기 기록 ${stats.reading}건`],run:async()=>{setBusy(true);const paths=ps.map(p=>p.storage_path);if(paths.length)await supabase.storage.from("papers").remove(paths);const {error:e}=await supabase.from("weeks").delete().eq("id",w.id);setBusy(false);if(e)throw e;await load();}});
   }catch(e:any){setError(e?.message||"삭제 영향 범위를 확인하지 못했습니다.");}
 }
 async function uploadPaper(w:Week,form:HTMLFormElement){const fd=new FormData(form),file=fd.get("pdf") as File,title=String(fd.get("title")||"").trim();if(!file?.size||!title){setError("논문 제목과 PDF 파일을 모두 입력하세요.");return}if(file.type&&file.type!=="application/pdf"){setError("PDF 파일만 업로드할 수 있습니다.");return}setBusy(true);setError("");const list=byWeek.get(w.id)||[],order=list.length?Math.max(...list.map(x=>x.sort_order))+1:1,path=`${w.id}/${Date.now()}_${safe(file.name)}`;const {error:ue}=await supabase.storage.from("papers").upload(path,file,{contentType:"application/pdf",upsert:false});if(ue){setBusy(false);setError(`PDF 업로드 실패: ${ue.message}`);return}const {error:ie}=await supabase.from("papers").insert({week_id:w.id,title,authors:String(fd.get("authors")||"").trim()||null,citation:String(fd.get("citation")||"").trim()||null,storage_path:path,sort_order:order,created_by:userId});if(ie){await supabase.storage.from("papers").remove([path]);setBusy(false);setError(`논문 등록 실패: ${ie.message}`);return}form.reset();setBusy(false);await load()}
 async function requestDeletePaper(p:Paper){
   try{
     const stats=await countPaperData([p.id]);setDeleteConfirm("");
     setDeletePlan({kind:"paper",title:"논문 삭제",confirmText:p.title,details:[`논문: ${p.title}`,`주석 ${stats.highlights}개`,`답글 ${stats.replies}개`,`읽기 기록 ${stats.reading}건`],run:async()=>{setBusy(true);const {error:e}=await supabase.from("papers").delete().eq("id",p.id);if(!e)await supabase.storage.from("papers").remove([p.storage_path]);setBusy(false);if(e)throw e;await load();}});
   }catch(e:any){setError(e?.message||"삭제 영향 범위를 확인하지 못했습니다.");}
 }
 async function requestDeleteCourse(){
   if(!courseId)return;
   try{
     const ps=papers,stats=await countPaperData(ps.map(p=>p.id));
     const students=roster.filter(r=>r.role==="student").length;
     setDeleteConfirm("");
     setDeletePlan({kind:"course",title:"수업 전체 삭제",confirmText:courseTitle,details:[`수업: ${courseTitle}`,`수강생 ${students}명`,`주차 ${weeks.length}개`,`논문 ${ps.length}편`,`주석 ${stats.highlights}개`,`답글 ${stats.replies}개`,`읽기 기록 ${stats.reading}건`],run:async()=>{setBusy(true);const paths=ps.map(p=>p.storage_path);if(paths.length)await supabase.storage.from("papers").remove(paths);const {error:e}=await supabase.from("courses").delete().eq("id",courseId);setBusy(false);if(e)throw e;setCourseId("");setWeeks([]);setPapers([]);setRoster([]);await refreshCourses();}});
   }catch(e:any){setError(e?.message||"삭제 영향 범위를 확인하지 못했습니다.");}
 }
 async function executeDelete(){
   if(!deletePlan||deleteConfirm.trim()!==deletePlan.confirmText)return;
   try{await deletePlan.run();setDeletePlan(null);setDeleteConfirm("");}
   catch(e:any){setBusy(false);setError(e?.message||"삭제하지 못했습니다.");}
 }
 async function movePaper(p:Paper,d:-1|1){const list=byWeek.get(p.week_id)||[],i=list.findIndex(x=>x.id===p.id),j=i+d;if(j<0||j>=list.length)return;setBusy(true);const o=list[j],[r1,r2]=await Promise.all([supabase.from("papers").update({sort_order:o.sort_order}).eq("id",p.id),supabase.from("papers").update({sort_order:p.sort_order}).eq("id",o.id)]);setBusy(false);if(r1.error||r2.error)setError(r1.error?.message||r2.error?.message||"");else await load()}
 if(loading)return <main className="shell"><div className="card">관리 화면을 불러오는 중...</div></main>;
 return <main className="shell manage-shell"><div className="topbar"><div><div className="brand">수업 콘텐츠 관리</div><div className="muted">여러 수업을 개설하고 수업별 주차·논문·수강생을 관리합니다.</div></div><div className="manage-nav"><Link href="/" className="btn secondary">논문 목록</Link><Link href="/discussion" className="btn secondary">토론 준비</Link><Link href="/dashboard" className="btn secondary">참여 통계</Link></div></div>{error&&<div className="error-box">{error}</div>}
 <section className="card course-manager"><div className="section-head"><div><h3>내 수업</h3><p className="muted">관리할 수업을 선택하거나 새 수업을 개설하세요. 새 수업에는 고유 참여코드가 자동으로 부여됩니다.</p></div><span className="count-badge">{courses.length}</span></div><div className="course-tabs">{courses.map(c=><button key={c.id} className={`course-tab ${courseId===c.id?"active":""}`} onClick={()=>selectCourse(c)}><b>{c.title}</b><span>{c.semester||"학기 미지정"}</span><small>코드 {c.code||"-"}</small></button>)}</div><div className="new-course-row"><label>새 수업명<input className="input" value={newCourseTitle} onChange={e=>setNewCourseTitle(e.target.value)} placeholder="예: Public Personnel Administration"/></label><label>학기<input className="input" value={newCourseSemester} onChange={e=>setNewCourseSemester(e.target.value)} placeholder="예: 2026-2"/></label><button className="btn" disabled={busy} onClick={createCourse}>새 수업 개설</button></div></section>
 {courseId ? <><section className="card active-course-banner">
  <div className="active-course-edit">
    <span className="eyebrow">현재 관리 중인 수업</span>
    <div className="active-course-edit-grid">
      <label>수업명<input className="input" value={editCourseTitle} onChange={e=>setEditCourseTitle(e.target.value)}/></label>
      <label>학기<input className="input" value={editCourseSemester} onChange={e=>setEditCourseSemester(e.target.value)}/></label>
      <button className="btn secondary" disabled={busy} onClick={saveCourseInfo}>수업 정보 저장</button><button className="btn secondary danger-outline" disabled={busy} onClick={requestDeleteCourse}>수업 삭제</button>
    </div>
  </div>
  <div className="active-course-code"><span>학생 참여코드</span><b>{courseCode||"미설정"}</b></div>
</section><section className="card manage-create"><div><h3>새 주차 만들기</h3><p className="muted">주차를 만든 뒤 공개일·마감일과 PDF를 설정할 수 있습니다.</p></div><div className="manage-create-fields"><label>Week<input className="input" type="number" min="1" value={newWeekNo} onChange={e=>setNewWeekNo(Number(e.target.value))}/></label><label>주차 제목<input className="input" value={newWeekTitle} onChange={e=>setNewWeekTitle(e.target.value)} placeholder="예: Public and Private Management"/></label><button className="btn" disabled={busy} onClick={createWeek}>주차 추가</button></div></section><section className="card roster-card"><div className="section-head"><div><h3>수강생 관리</h3><p className="muted">학생에게 수업 코드를 알려주세요. 학생이 직접 참여하면 아래 명단에 자동으로 추가됩니다.</p></div><span className="count-badge">{roster.filter(r=>r.role==="student").length}</span></div><div className="course-code-row"><label>수업 코드<input className="input course-code-input" value={courseCode} onChange={e=>setCourseCode(e.target.value.toUpperCase())} placeholder="예: PAPERTOGETHER"/></label><button className="btn secondary" disabled={busy} onClick={saveCourseCode}>코드 저장</button></div><div className="roster-list">{roster.filter(r=>r.role==="student").map((r,i)=><div className="roster-row" key={r.user_id}><span className="paper-order">{i+1}</span><div><b>{r.profiles?.display_name||"이름 없음"}</b><div className="muted">학생</div></div><button className="text-btn danger" disabled={busy} onClick={()=>removeStudent(r)}>수강 제외</button></div>)}{!roster.some(r=>r.role==="student")&&<p className="muted">아직 참여한 학생이 없습니다.</p>}</div></section>

<div className="manage-weeks">{weeks.map(w=><WeekEditor key={w.id} week={w} papers={byWeek.get(w.id)||[]} busy={busy} onChange={n=>setWeeks(xs=>xs.map(x=>x.id===n.id?n:x))} onSave={()=>saveWeek(w)} onDelete={()=>requestDeleteWeek(w)} onUpload={uploadPaper} onDeletePaper={requestDeletePaper} onMovePaper={movePaper}/>)}</div>{!weeks.length&&<div className="card muted">아직 주차가 없습니다. 위에서 첫 주차를 만들어 주세요.</div>}</> : <div className="card"><h3>첫 수업을 개설하세요.</h3><p className="muted">위의 새 수업 개설에서 수업명과 학기를 입력하면 고유 참여코드가 자동 생성됩니다.</p></div>}{deletePlan&&<div className="delete-modal-backdrop" role="presentation"><div className="delete-modal card" role="dialog" aria-modal="true" aria-labelledby="delete-title"><h3 id="delete-title">{deletePlan.title}</h3><p>아래 연결 데이터도 함께 삭제됩니다. 이 작업은 되돌릴 수 없습니다.</p><div className="delete-impact-list">{deletePlan.details.map((x,i)=><div key={i}>{x}</div>)}</div><label className="delete-confirm-label">계속하려면 <b>{deletePlan.confirmText}</b> 을(를) 정확히 입력하세요.<input className="input" autoFocus value={deleteConfirm} onChange={e=>setDeleteConfirm(e.target.value)}/></label><div className="delete-modal-actions"><button className="btn secondary" disabled={busy} onClick={()=>{setDeletePlan(null);setDeleteConfirm("")}}>취소</button><button className="btn danger-btn" disabled={busy||deleteConfirm.trim()!==deletePlan.confirmText} onClick={executeDelete}>{busy?"삭제 중...":"영구 삭제"}</button></div></div></div>}</main>
}
function WeekEditor({week,papers,busy,onChange,onSave,onDelete,onUpload,onDeletePaper,onMovePaper}:{week:Week;papers:Paper[];busy:boolean;onChange:(w:Week)=>void;onSave:()=>void;onDelete:()=>void;onUpload:(w:Week,f:HTMLFormElement)=>void;onDeletePaper:(p:Paper)=>void;onMovePaper:(p:Paper,d:-1|1)=>void}){return <section className="card manage-week"><div className="manage-week-head"><div><span className="week-pill">Week {week.week_no}</span><h3>{week.title||"제목 없음"}</h3></div><div className="owner-actions"><button className="btn secondary compact" disabled={busy} onClick={onSave}>변경 저장</button><button className="btn secondary compact danger-outline" disabled={busy} onClick={onDelete}>주차 삭제</button></div></div><div className="manage-week-fields"><label>주차 번호<input className="input" type="number" min="1" value={week.week_no} onChange={e=>onChange({...week,week_no:Number(e.target.value)})}/></label><label>제목<input className="input" value={week.title||""} onChange={e=>onChange({...week,title:e.target.value})}/></label><label>공개일<input className="input" type="datetime-local" value={toLocal(week.opens_at)} onChange={e=>onChange({...week,opens_at:toIso(e.target.value)})}/></label><label>마감일<input className="input" type="datetime-local" value={toLocal(week.due_at)} onChange={e=>onChange({...week,due_at:toIso(e.target.value)})}/></label></div><div className="paper-admin"><h4>등록 논문 <span className="count-badge">{papers.length}</span></h4>{papers.map((p,i)=><div className="paper-admin-row" key={p.id}><div className="paper-order">{i+1}</div><div className="paper-admin-main"><Link href={`/paper/${p.id}`}><b>{p.title}</b></Link><div className="muted">{p.authors||"저자 정보 없음"}</div></div><div className="paper-admin-actions"><button className="text-btn" disabled={busy||i===0} onClick={()=>onMovePaper(p,-1)}>↑ 위</button><button className="text-btn" disabled={busy||i===papers.length-1} onClick={()=>onMovePaper(p,1)}>↓ 아래</button><button className="text-btn danger" disabled={busy} onClick={()=>onDeletePaper(p)}>삭제</button></div></div>)}{!papers.length&&<p className="muted">등록된 논문이 없습니다.</p>}</div><form className="paper-upload" onSubmit={e=>{e.preventDefault();onUpload(week,e.currentTarget)}}><h4>논문 추가</h4><div className="paper-upload-grid"><label>논문 제목<input className="input" name="title" required placeholder="논문 제목"/></label><label>저자<input className="input" name="authors" placeholder="저자명"/></label><label className="wide">서지정보<input className="input" name="citation" placeholder="Journal, volume, issue, pages 등"/></label><label className="wide">PDF 파일<input className="input file-input" name="pdf" type="file" accept="application/pdf,.pdf" required/></label></div><button className="btn" type="submit" disabled={busy}>{busy?"처리 중...":"PDF 업로드 및 논문 등록"}</button></form></section>}
