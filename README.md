# Sistem Jadual Waktu IPG (SJW-IPG)

Web application for **Institut Pendidikan Guru (IPG)** campuses across Malaysia to manage complex academic course allocation (*Agihan Mengajar*) and automated, clash-free timetable generation powered by **Google OR-Tools CP-SAT**.

## Key Features

- **Self-Managed Authentication & Super Admin Console (`/super-admin`)**: Built-in email/password auth with `scrypt` hashing and HTTP-only database sessions. Super Admin can register new IPG campuses, provision Campus Admin accounts, toggle active status, reset passwords, and switch into any campus workspace.
- **Multi-Campus Configurable Time Grids (`/settings`)**: Supports regional IPG presets (Sabah/Sarawak Mon–Fri with early Friday prayer 11:30–14:00, Semenanjung Mon–Fri, and Kedah/Kelantan/Terengganu Sun–Thu), custom lunch/prayer windows, institutional reserved blocks, role-based workload caps, and configurable PRKA supervision weight formulas.
- **e-MK Course Catalog & Bulk Importer (`/catalog`)**: Auto-calculates weekly timetabled hours (`ROUND((FZ + DT + EP) / 14)`), tracks residual *Jam Luar Jadual Waktu*, separates *Fizikal (FZ)* vs *Dalam Talian (DT)* sessions, and imports `.xlsx`/`.csv` e-MK templates.
- **Stage 1: Agihan Mengajar Workbench & Real-Time Guardrails (`/agihan`)**: First-class support for *Gabungan* (combined classes without spreadsheet apostrophe errors), *Sync Pools* (5-way Unit Beruniform, PAI/PM religion splits, Elektif Teras/Terbuka pools), team-teaching splits, *PRKA* supervision tracking, and live alerts for workload overload, *Kursus Penataran* (`PKUK7043`), and cross-field pairing (`PAKK1122`).
- **Stage 2: Google OR-Tools CP-SAT Solver Service (`services/solver`)**: Two-phase Cumulative CP-SAT + Stability-Aware Interval Graph Coloring with ITC-2019 week-bitmask overlap checking, pre-flight bottleneck diagnostics, and an independent post-solve hard-constraint validator.
- **Interactive Drag-and-Drop Timetable & Official Exports (`/timetable`, `/reports`, `/p/[token]`)**: 4 views (Kelas, Pensyarah, Bilik, Master Heatmap), live clash validation on drag-and-drop moves, A4 landscape LAM-PT/ISO PDF exports, multi-sheet Excel *Analisis Beban Tugas & Kredit Jabatan*, public read-only shareable portal, and RFC 5545 `.ics` calendar subscriptions.

## Quick Start (Local Development)

```bash
# 1. Start PostgreSQL 16
docker compose up -d

# 2. Push schema & seed IPG Kampus Keningau (Jan-Mei 2027) + IPG Kampus Sultan Abdul Halim
pnpm install
pnpm db:push
pnpm db:seed

# 3. Start Python OR-Tools CP-SAT Solver (port 8001)
cd services/solver && .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8001

# 4. Start Next.js Web App (port 3000)
pnpm dev:web
```

### Default Development Accounts
- **Super Admin**: `superadmin@sjw-ipg.edu.my` / `SuperAdmin@2027!`
- **IPG Kampus Keningau (Sabah, Mon–Fri)**: `penyelaras.keningau@sjw-ipg.edu.my` / `Keningau@2027!`
- **IPG Kampus Sultan Abdul Halim (Kedah, Sun–Thu)**: `penyelaras.kedah@sjw-ipg.edu.my` / `Kedah@2027!`
