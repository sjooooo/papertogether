"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import PdfDiscussion from "@/components/PdfDiscussion";
import { createClient } from "@/lib/supabase/client";

export default function PaperPage() {
  const { id } = useParams<{id:string}>();
  const router = useRouter();
  const supabase = createClient();
  const [paper, setPaper] = useState<any>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [annotationLocked, setAnnotationLocked] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/");
        return;
      }
      const { data, error: paperError } = await supabase.from("papers").select("*,weeks(due_at)").eq("id", id).single();
      if (paperError || !data) {
        setError(paperError?.message || "논문을 찾을 수 없습니다.");
        return;
      }
      setPaper(data);
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", session.user.id).single();
      const dueAt = (data as any).weeks?.due_at;
      setAnnotationLocked(profile?.role !== "instructor" && !!dueAt && new Date(dueAt).getTime() < Date.now());
      const { data: signed, error: signedError } = await supabase.storage.from("papers").createSignedUrl(data.storage_path, 60 * 60);
      if (signedError || !signed?.signedUrl) {
        setError(signedError?.message || "PDF 접근 URL을 만들 수 없습니다.");
        return;
      }
      setPdfUrl(signed.signedUrl);
    })();
  }, [id]);

  if (error) return <main className="shell"><div className="card" style={{color:"#b91c1c"}}>{error}</div></main>;
  if (!paper || !pdfUrl) return <main className="shell"><div className="card">논문 불러오는 중...</div></main>;

  return (
    <main className="paper-reader-page">
      <div className="topbar paper-reader-topbar">
        <div className="paper-reader-title">
          <Link href="/" className="muted paper-reader-back">← 목록</Link>
          <b>{paper.title}</b>
        </div>
        <Link href="/dashboard" className="btn secondary">통계</Link>
      </div>
      <PdfDiscussion paperId={id} pdfUrl={pdfUrl} paperTitle={paper.title} annotationLocked={annotationLocked} dueAt={(paper as any).weeks?.due_at || null} />
    </main>
  );
}
