import { NextResponse } from 'next/server';
import ExcelJS from 'exceljs';

export async function GET() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Template_eMK');
  ws.addRow([
    'KOD_KURSUS',
    'NAMA_KURSUS',
    'KOMPONEN',
    'JABATAN_OWNER',
    'KRT',
    'FZ_JAM',
    'DT_JAM',
    'EP_JAM',
    'JENIS_BILIK',
    'TAG_PENATARAN',
    'TAG_PAIRING_BIDANG',
  ]);
  ws.getRow(1).font = { bold: true };
  ws.addRow(['EDUP3143', 'SOSIOLOGI DALAM PENDIDIKAN', 'ASAS PENDIDIKAN', 'JIP', 3, 37, 0, 5, 'BILIK_KULIAH', '', '']);
  ws.addRow(['PKUK7043', 'PENGAJIAN PENDIDIKAN INKLUSIF', 'TERAS', 'JIP', 3, 40, 0, 5, 'BILIK_KULIAH', 'PENATARAN_PKUK7043', '']);
  ws.addRow(['PAKK1122', 'ASAS KELESTARIAN ALAM DALAM PAKK', 'TERAS', 'JIP', 2, 24, 0, 4, 'BILIK_KULIAH', '', 'PAKK']);
  ws.addRow(['RBTS6043', 'AMALAN REKA BENTUK DAN TEKNOLOGI', 'TERAS', 'JSTEM', 3, 69, 0, 1, 'BENGKEL_RBT', '', '']);
  ws.addRow(['EDUP7013', 'SEJARAH PENDIDIKAN DI MALAYSIA (PDPP COS)', 'ASAS PENDIDIKAN', 'JIP', 3, 24, 11, 7, 'BILIK_KULIAH', '', '']);

  ws.columns.forEach((c) => { c.width = 22; });
  ws.getColumn(2).width = 40;

  const buf = await wb.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buf), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="SJW-IPG-Template-eMK.xlsx"',
    },
  });
}
