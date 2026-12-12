'use client';

import { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Globe, Calendar, Copy, Check } from 'lucide-react';

interface ReportsContext {
  campus: { code: string; name: string; publicToken: string; isoDocCode: string };
  activeRun: { id: number; name: string; isPublished: boolean } | null;
  studentGroups: Array<{ id: number; code: string; name: string }>;
  lecturers: Array<{ id: number; code: string; fullName: string }>;
  rooms: Array<{ id: number; code: string; name: string }>;
}

export default function ReportsPage() {
  const [ctx, setCtx] = useState<ReportsContext | null>(null);
  const [pdfType, setPdfType] = useState<'group' | 'lecturer' | 'room'>('group');
  const [pdfTargetId, setPdfTargetId] = useState<number>(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/timetable')
      .then((r) => r.json())
      .then((d) => {
        setCtx(d);
        if (d.studentGroups?.length) setPdfTargetId(d.studentGroups[0].id);
      });
  }, []);

  if (!ctx) return <div className="p-8 text-sm text-slate-500">Memuatkan pusat laporan...</div>;

  const publicUrl = typeof window !== 'undefined' ? `${window.location.origin}/p/${ctx.campus.publicToken}` : `/p/${ctx.campus.publicToken}`;
  const icalUrl = `/api/ical/${ctx.campus.publicToken}/${pdfType}/${pdfTargetId}`;

  function copyLink() {
    navigator.clipboard.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Laporan Rasmi, Eksport LAM-PT & Kalendar</h1>
        <p className="text-sm text-slate-600">
          Muat turun laporan analisis Excel (bebas ralat kod pensyarah), PDF rasmi format ISO ({ctx.campus.isoDocCode}), serta pautan Portal Awam & suapan .ics.
        </p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        {/* Excel Report Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between space-y-4">
          <div>
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-3">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">Buku Kerja Excel Analisis Rasmi (.xlsx)</h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              Menggantikan tab <b>ANALISIS</b>, <b>ANALISIS KREDIT JABATAN</b> dan menambah <b>Penggunaan Bilik</b> secara automatik dengan 0 ralat <code>KOD TIDAK DIKENALI</code>, termasuk pengiraan jam setara PRKA dan status had beban.
            </p>
          </div>
          <a
            href="/api/export/excel"
            className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold"
          >
            <FileSpreadsheet className="w-4 h-4" /> Muat Turun Analisis Excel (.xlsx)
          </a>
        </div>

        {/* Official LAM-PT PDF Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Eksport PDF Rasmi LAM-PT / ISO (A4 Landskap)</h2>
            <p className="text-xs text-slate-600 mt-1">
              Lengkap dengan kepala surat IPG, kod dokumen ISO, petunjuk kursus & baki Jam Luar JW, serta ruang tandatangan pengesahan.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(['group', 'lecturer', 'room'] as const).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setPdfType(t);
                  if (t === 'group' && ctx.studentGroups[0]) setPdfTargetId(ctx.studentGroups[0].id);
                  if (t === 'lecturer' && ctx.lecturers[0]) setPdfTargetId(ctx.lecturers[0].id);
                  if (t === 'room' && ctx.rooms[0]) setPdfTargetId(ctx.rooms[0].id);
                }}
                className={`py-1.5 rounded-lg text-xs font-semibold ${pdfType === t ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-700'}`}
              >
                {t === 'group' ? 'Kelas' : t === 'lecturer' ? 'Pensyarah' : 'Bilik'}
              </button>
            ))}
          </div>

          <select
            value={pdfTargetId}
            onChange={(e) => setPdfTargetId(Number(e.target.value))}
            className="w-full px-3 py-2 text-xs border rounded-lg bg-white"
          >
            {pdfType === 'group' && ctx.studentGroups.map((g) => <option key={g.id} value={g.id}>{g.code} — {g.name}</option>)}
            {pdfType === 'lecturer' && ctx.lecturers.map((l) => <option key={l.id} value={l.id}>{l.code} — {l.fullName}</option>)}
            {pdfType === 'room' && ctx.rooms.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name}</option>)}
          </select>

          <div className="flex gap-2">
            <a
              href={`/api/export/pdf?type=${pdfType}&id=${pdfTargetId}`}
              className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              <FileText className="w-4 h-4" /> Muat Turun PDF
            </a>
            <a
              href={icalUrl}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold"
            >
              <Calendar className="w-4 h-4 text-blue-700" /> .ics
            </a>
          </div>
        </div>
      </div>

      {/* Shareable Public Portal Box */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-bold text-base">
            <Globe className="w-5 h-5 text-emerald-400" /> Pautan Portal Jadual Waktu Awam (Baca Sahaja)
          </div>
          <p className="text-xs text-slate-300">
            Kongsi pautan ini kepada semua pelajar dan pensyarah untuk menyemak jadual waktu rasmi pada telefon atau melanggan kalendar Google/Apple.
          </p>
          <div className="font-mono text-xs text-emerald-300 pt-1">{publicUrl}</div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={copyLink}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Disalin!' : 'Salin Pautan'}
          </button>
          <a
            href={`/p/${ctx.campus.publicToken}`}
            target="_blank"
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold"
          >
            Buka Portal
          </a>
        </div>
      </div>
    </div>
  );
}
