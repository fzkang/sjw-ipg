import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SJW-IPG | Sistem Jadual Waktu & Agihan Mengajar IPG',
  description: 'Platform pengurusan agihan mengajar dan penjanaan jadual waktu automatik berasaskan OR-Tools CP-SAT untuk Institut Pendidikan Guru Malaysia.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ms">
      <body className="min-h-screen bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
