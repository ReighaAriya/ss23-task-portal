import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import {
  ArrowDownUp, ArrowLeft, ArrowUpRight, BookOpen, CalendarDays, Check, CheckCircle2,
  ChevronDown, CircleAlert, Clock3, ExternalLink, FileText, Filter, GraduationCap,
  LayoutDashboard, ListTodo, LoaderCircle, LogOut, Plus, Search, ShieldCheck,
  Sparkles, Trash2, Users, X, Copy, UserPlus, UserMinus, KeyRound,
} from 'lucide-react'
import { api } from './lib/api'
import type { Admin, AdminInvitation, AdministratorSummary, StudentOption, Task, TaskPayload } from './types'
import { ThemeProvider, ThemeSelector } from './components/ThemeProvider'

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}

function daysLeft(value: string): number {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const deadline = new Date(`${value}T00:00:00`)
  return Math.round((deadline.getTime() - today.getTime()) / 86_400_000)
}

function deadlineInfo(value: string) {
  const days = daysLeft(value)
  if (days < 0) return { label: `Terlambat ${Math.abs(days)} hari`, tone: 'danger', icon: CircleAlert }
  if (days === 0) return { label: 'Deadline hari ini', tone: 'danger', icon: Clock3 }
  if (days === 1) return { label: 'Besok', tone: 'warning', icon: Clock3 }
  if (days <= 3) return { label: `${days} hari lagi`, tone: 'warning', icon: Clock3 }
  return { label: `${days} hari lagi`, tone: 'neutral', icon: CalendarDays }
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <div className="brand-mark">23</div>
      {!compact && <div><strong>Ruang Tugas</strong><span>Portal kelas SS23</span></div>}
    </div>
  )
}

function PublicPage() {
  const checklistStorageKey = 'ss23-task-portal:finished-tasks'
  const [finishedTaskIds, setFinishedTaskIds] = useState<string[]>(() => {
    try {
      const saved = window.localStorage.getItem(checklistStorageKey)
      const parsed: unknown = saved ? JSON.parse(saved) : []
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
    } catch {
      return []
    }
  })
  const [tasks, setTasks] = useState<Task[]>([])
  const [courses, setCourses] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [course, setCourse] = useState('Semua mata kuliah')
  const [type, setType] = useState('Semua jenis')
  const [loading, setLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [completedPanelOpen, setCompletedPanelOpen] = useState(false)

  useEffect(() => {
    Promise.all([api.tasks(), api.courses()])
      .then(([taskResult, courseResult]) => {
        setTasks(taskResult.tasks)
        setCourses(courseResult.courses)
      })
      .catch((error: Error) => setErrorMessage(error.message))
      .finally(() => setLoading(false))
  }, [])

  const filteredTasks = useMemo(() => tasks.filter((task) => {
    const matchesSearch = `${task.title} ${task.course_name}`.toLowerCase().includes(search.toLowerCase())
    const matchesCourse = course === 'Semua mata kuliah' || task.course_name === course
    const matchesType = type === 'Semua jenis' || task.assignment_type === type
    return matchesSearch && matchesCourse && matchesType
  }), [tasks, search, course, type])
  const completedTasks = tasks.filter((task) => finishedTaskIds.includes(task.id))
  const completedTaskGroups = Object.entries(completedTasks.reduce<Record<string, Task[]>>((groups, task) => {
    ;(groups[task.course_name] ||= []).push(task)
    return groups
  }, {})).sort(([courseA], [courseB]) => courseA.localeCompare(courseB, 'id'))
  const visibleTasks = filteredTasks.filter((task) => !finishedTaskIds.includes(task.id))

  const overdue = tasks.filter((task) => daysLeft(task.due_date) < 0).length
  const dueSoon = tasks.filter((task) => daysLeft(task.due_date) >= 0 && daysLeft(task.due_date) <= 3).length

  function toggleFinished(taskId: string) {
    setFinishedTaskIds((current) => {
      const next = current.includes(taskId)
        ? current.filter((id) => id !== taskId)
        : [...current, taskId]
      try {
        window.localStorage.setItem(checklistStorageKey, JSON.stringify(next))
      } catch {
        // Keep the current session usable if browser storage is unavailable.
      }
      return next
    })
  }

  return (
    <div className="public-shell">
      <header className="topbar public-topbar">
        <div className="container topbar-inner">
          <Link to="/" className="brand-link"><Brand /></Link>
          <div className="topbar-right">
            <span className="semester-pill"><span className="live-dot" /> KELAS SS23</span>
            <ThemeSelector />
            <Link to="/admin" className="button button-quiet button-small"><ShieldCheck size={16} /> Admin</Link>
          </div>
        </div>
      </header>

      <main className="container public-main">
        <section className="hero-section">
          <div className="hero-copy">
            <div className="eyebrow"><Sparkles size={14} /> PUSAT INFORMASI TUGAS</div>
            <h1>Semua tugas kelas,<br /><span>dalam satu tempat.</span></h1>
            <p>Temukan tugas, cek tenggat waktu, dan akses panduan maupun link pengumpulan dengan lebih mudah.</p>
            <div className="hero-note"><CheckCircle2 size={16} /> Informasi tugas diperbarui oleh admin kelas.</div>
          </div>
          <div className="hero-visual" aria-hidden="true">
            <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
            <div className="hero-paper paper-back"><span /><span /><span /></div>
            <div className="hero-paper paper-front">
              <div className="paper-icon"><ListTodo size={25} /></div>
              <div className="paper-line long" /><div className="paper-line medium" /><div className="paper-line short" />
              <div className="paper-check"><Check size={14} /></div>
            </div>
            <div className="floating-chip chip-deadline"><Clock3 size={15} /> Deadline tracker</div>
            <div className="floating-chip chip-done"><CheckCircle2 size={15} /> Tetap terorganisir</div>
          </div>
        </section>

        <section className="stats-grid" aria-label="Ringkasan tugas">
          <StatCard icon={<ListTodo size={19} />} label="Total tugas" value={tasks.length} note="Tugas yang dipublikasikan" tone="teal" />
          <StatCard icon={<Clock3 size={19} />} label="Segera dikumpulkan" value={dueSoon} note="Deadline dalam 3 hari" tone="amber" />
          <StatCard icon={<CircleAlert size={19} />} label="Melewati deadline" value={overdue} note="Periksa instruksi dosen" tone="rose" />
        </section>

        <section className="task-section" id="daftar-tugas">
          <div className="section-heading">
            <div><div className="eyebrow">DAFTAR PEKERJAAN</div><h2>Tugas kelas SS23</h2><p>Pilih tugas untuk melihat detail dan tautan yang tersedia.</p></div>
            <div className="task-heading-actions">
              <button className="button button-quiet completed-toggle" onClick={() => setCompletedPanelOpen(true)}><CheckCircle2 size={16} /> Tugas selesai <span className="completed-count">{completedTasks.length}</span></button>
              <div className="task-count"><strong>{visibleTasks.length}</strong><span>tugas ditemukan</span></div>
            </div>
          </div>

          <div className="filter-panel">
            <label className="search-field"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama tugas atau mata kuliah..." /></label>
            <label className="select-field"><Filter size={16} /><select value={course} onChange={(event) => setCourse(event.target.value)}><option>Semua mata kuliah</option>{courses.map((item) => <option key={item}>{item}</option>)}</select><ChevronDown size={15} /></label>
            <label className="select-field type-select"><Users size={16} /><select value={type} onChange={(event) => setType(event.target.value)}><option>Semua jenis</option><option>Individu</option><option>Kelompok</option></select><ChevronDown size={15} /></label>
          </div>

          {loading ? <div className="loading-state"><LoaderCircle className="spin" size={24} /> Memuat daftar tugas...</div> : null}
          {errorMessage && <div className="empty-state error-state"><CircleAlert size={22} /><strong>Daftar tugas belum dapat dimuat.</strong><span>{errorMessage}</span></div>}
          {!loading && !errorMessage && visibleTasks.length === 0 && <div className="empty-state"><Search size={24} /><strong>{completedTasks.length && filteredTasks.length ? 'Semua tugas pada daftar ini sudah selesai.' : 'Tugas tidak ditemukan.'}</strong><span>{completedTasks.length && filteredTasks.length ? 'Buka daftar tugas selesai jika ingin mengembalikan tugas.' : 'Coba ubah kata kunci atau filter pencarian.'}</span></div>}
          {!loading && !errorMessage && visibleTasks.length > 0 && (
            <div className="task-grid">
<<<<<<< HEAD
              {visibleTasks.map((task) => <TaskCard key={task.id} task={task} finished={false} onToggleFinished={toggleFinished} />)}
=======
              {filteredTasks.map((task) => <TaskCard key={task.id} task={task} finished={finishedTaskIds.includes(task.id)} onToggleFinished={toggleFinished} />)}
>>>>>>> 419c10ac544b5e270d7ab18d7ad0abb9493d8453
            </div>
          )}
        </section>
      </main>
      <footer className="public-footer"><div className="container footer-inner"><Brand compact /><span>Ruang Tugas SS23 · Informasi tugas kelas</span><span>© {new Date().getFullYear()}</span></div></footer>
      {completedPanelOpen && <div className="completed-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCompletedPanelOpen(false) }}>
        <aside className="completed-panel" role="dialog" aria-modal="true" aria-labelledby="completed-panel-title">
          <div className="completed-panel-header"><div><div className="eyebrow"><CheckCircle2 size={14} /> DAFTAR PRIBADI</div><h2 id="completed-panel-title">Tugas selesai</h2><p>{completedTasks.length} tugas ditandai selesai di browser ini.</p></div><button className="icon-button" onClick={() => setCompletedPanelOpen(false)} aria-label="Tutup daftar tugas selesai"><X size={19} /></button></div>
          {completedTasks.length ? <div className="completed-list">{completedTaskGroups.map(([courseName, courseTasks]) => <section className="completed-group" key={courseName} aria-label={`Tugas selesai mata kuliah ${courseName}`}><div className="completed-group-heading"><h3>{courseName}</h3><span>{courseTasks.length} tugas</span></div>{courseTasks.map((task) => <div className="completed-item" key={task.id}><div className="completed-item-copy"><strong>{task.title}</strong><span className="completed-item-date"><CalendarDays size={13} /> {formatDate(task.due_date)}</span></div><label className="task-checklist completed-uncheck"><input type="checkbox" checked onChange={() => toggleFinished(task.id)} /><span className="task-checkmark" aria-hidden="true"><Check size={13} /></span><span>Kembalikan</span></label></div>)}</section>)}</div> : <div className="empty-state completed-empty"><CheckCircle2 size={24} /><strong>Belum ada tugas selesai.</strong><span>Tugas yang kamu centang akan muncul di sini.</span></div>}
        </aside>
      </div>}
    </div>
  )
}

function StatCard({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: number; note: string; tone: string }) {
  return <div className="stat-card"><div className={`stat-icon ${tone}`}>{icon}</div><div className="stat-copy"><span>{label}</span><strong>{value}</strong><small>{note}</small></div></div>
}

function TaskCard({ task, finished, onToggleFinished }: { task: Task; finished: boolean; onToggleFinished: (taskId: string) => void }) {
  const info = deadlineInfo(task.due_date)
  const DeadlineIcon = info.icon
  return (
    <article className={`task-card${finished ? ' task-card-finished' : ''}`}>
      <div className="task-card-top"><span className="course-tag">{task.course_name}</span><span className={`deadline-tag ${info.tone}`}><DeadlineIcon size={13} /> {info.label}</span></div>
      <div className="task-title-row"><h3>{task.title}</h3>{finished && <span className="finished-badge"><CheckCircle2 size={13} /> Selesai</span>}</div>
      <div className="task-meta"><span><CalendarDays size={15} /> {formatDate(task.due_date)}</span><span className="type-meta"><Users size={15} /> {task.assignment_type}</span></div>
      <label className="task-checklist"><input type="checkbox" checked={finished} onChange={() => onToggleFinished(task.id)} /><span className="task-checkmark" aria-hidden="true"><Check size={13} /></span><span>{finished ? 'Tandai belum selesai' : 'Tandai sebagai selesai'}</span></label>
      <div className="task-card-links">
        {task.guide_url && <a className="task-link guide-link" href={task.guide_url} target="_blank" rel="noopener noreferrer"><BookOpen size={15} /> {task.guide_label || 'Panduan pengerjaan'} <ExternalLink size={13} /></a>}
        {!task.guide_url && <span className="task-link unavailable"><BookOpen size={15} /> Panduan belum tersedia</span>}
        {task.submission_url ? <a className="task-link submit-link" href={task.submission_url} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={15} /> {task.submission_label || 'Link pengumpulan'} <ExternalLink size={13} /></a> : <span className="task-link unavailable"><ArrowUpRight size={15} /> {task.submission_label || 'Link pengumpulan belum tersedia'}</span>}
      </div>
    </article>
  )
}

function AdminPage() {
  const navigate = useNavigate()
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [setupRequired, setSetupRequired] = useState(false)
  const [checking, setChecking] = useState(true)
  const [nim, setNim] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)
  const [tasks, setTasks] = useState<Task[]>([])
  const [loadingTasks, setLoadingTasks] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<Task | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  async function loadAdminData() {
    const [me, taskResult] = await Promise.all([api.adminMe(), api.adminTasks()])
    setAdmin(me.admin)
    setTasks(taskResult.tasks)
  }

  useEffect(() => {
    Promise.all([api.setupStatus(), api.adminMe()])
      .then(async ([status, me]) => {
        setSetupRequired(status.setupRequired)
        setAdmin(me.admin)
        const taskResult = await api.adminTasks()
        setTasks(taskResult.tasks)
      })
      .catch(async () => {
        try { const status = await api.setupStatus(); setSetupRequired(status.setupRequired) } catch { /* API belum siap */ }
      })
      .finally(() => setChecking(false))
  }, [])

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    setLoginError('')
    setLoggingIn(true)
    try {
      await api.login(nim.trim().toUpperCase(), password)
      await loadAdminData()
      setPassword('')
    } catch (error) {
      setLoginError((error as Error).message)
    } finally {
      setLoggingIn(false)
    }
  }

  async function handleLogout() {
    await api.logout()
    setAdmin(null)
    setTasks([])
    navigate('/admin')
  }

  async function saveTask(payload: TaskPayload, taskId?: string) {
    setSaving(true)
    setNotice('')
    try {
      if (taskId) await api.updateTask(taskId, payload)
      else await api.createTask(payload)
      const taskResult = await api.adminTasks()
      setTasks(taskResult.tasks)
      setModalOpen(false)
      setEditingTask(null)
      setNotice(taskId ? 'Perubahan tugas berhasil disimpan.' : 'Tugas baru berhasil ditambahkan.')
    } catch (error) {
      setNotice((error as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(task: Task) {
    if (!window.confirm(`Hapus tugas "${task.title}"? Tindakan ini tidak dapat dibatalkan.`)) return
    try {
      await api.deleteTask(task.id)
      setTasks((current) => current.filter((item) => item.id !== task.id))
      setNotice('Tugas berhasil dihapus.')
    } catch (error) { setNotice((error as Error).message) }
  }

  if (checking) return <div className="admin-screen"><div className="admin-screen-tools"><ThemeSelector /></div><div className="loading-state"><LoaderCircle className="spin" size={24} /> Memeriksa akses admin...</div></div>

  if (!admin) {
    return (
      <div className="admin-screen">
        <div className="admin-screen-tools"><ThemeSelector /></div>
        <Link to="/" className="back-home"><ArrowLeft size={16} /> Kembali ke halaman publik</Link>
        <div className="login-card">
          <div className="login-logo"><Brand compact /></div>
          <div className="eyebrow">AREA ADMINISTRATOR</div>
          <h1>Selamat datang kembali.</h1>
          <p>Masuk untuk mengelola informasi tugas kelas SS23.</p>
          {setupRequired && <div className="setup-callout"><ShieldCheck size={18} /><span>Akun admin belum diaktifkan.</span><Link to="/admin/setup">Aktifkan akun sekarang <ArrowUpRight size={13} /></Link></div>}
          <form onSubmit={handleLogin} className="login-form">
            <label>NIM administrator<input value={nim} onChange={(event) => setNim(event.target.value)} placeholder="Masukkan NIM" autoComplete="username" required /></label>
            <label>Password<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="Masukkan password" autoComplete="current-password" required /></label>
            {loginError && <div className="form-error"><CircleAlert size={15} /> {loginError}</div>}
            <button className="button button-primary button-full" disabled={loggingIn}>{loggingIn ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />} Masuk ke dashboard</button>
          </form>
          <div className="login-security"><ShieldCheck size={14} /> Akses terbatas untuk administrator yang terdaftar.</div>
        </div>
        <div className="admin-screen-footer">RUANG TUGAS SS23 · ADMINISTRATOR</div>
      </div>
    )
  }

  const overdue = tasks.filter((task) => daysLeft(task.due_date) < 0).length
  const published = tasks.filter((task) => task.is_published === 1).length
  const unpublished = tasks.length - published

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link to="/" className="brand-link"><Brand /></Link>
        <div className="sidebar-label">WORKSPACE</div>
        <div className="sidebar-active"><LayoutDashboard size={17} /> Dashboard</div>
        {admin.isOwner && <Link to="/admin/administrators" className="sidebar-link owner-sidebar-link"><Users size={17} /> Kelola administrator</Link>}
        <Link to="/" className="sidebar-link"><GraduationCap size={17} /> Lihat halaman publik <ArrowUpRight size={13} /></Link>
        <div className="sidebar-bottom"><div className="sidebar-profile"><div className="avatar">{admin.name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div><strong>{admin.name}</strong><span>{admin.nim}</span></div></div><button className="sidebar-logout" onClick={handleLogout}><LogOut size={16} /> Keluar</button></div>
      </aside>
      <main className="admin-content">
        <header className="admin-topbar"><div><span className="breadcrumb">Workspace <span>/</span> Dashboard</span><h1>Dashboard tugas</h1></div><div className="admin-top-actions"><ThemeSelector /><span className="admin-status"><span className="live-dot" /> Admin aktif</span>{admin.isOwner && <Link className="button button-quiet button-small owner-manage-shortcut" to="/admin/administrators"><Users size={15} /> Admin</Link>}<button className="button button-primary" onClick={() => { setEditingTask(null); setModalOpen(true) }}><Plus size={17} /> Tambah tugas</button></div></header>
        {notice && <div className="notice-bar"><CheckCircle2 size={16} /> {notice}<button onClick={() => setNotice('')} aria-label="Tutup"><X size={15} /></button></div>}
        <section className="admin-welcome"><div><div className="eyebrow">PENGELOLAAN KELAS SS23</div><h2>Halo, {admin.name.split(' ')[0]} 👋</h2><p>Kelola daftar tugas dan pastikan informasi deadline selalu diperbarui.</p></div><div className="welcome-decoration"><BookOpen size={42} /></div></section>
        <section className="admin-stats"><AdminStat label="Total tugas" value={tasks.length} icon={<ListTodo size={19} />} /><AdminStat label="Dipublikasikan" value={published} icon={<CheckCircle2 size={19} />} /><AdminStat label="Belum dipublikasikan" value={unpublished} icon={<FileText size={19} />} /><AdminStat label="Terlambat" value={overdue} icon={<Clock3 size={19} />} /></section>
        <section className="admin-table-section">
          <div className="admin-table-heading"><div><h2>Daftar tugas</h2><p>Kelola detail, publikasi, dan dokumen setiap tugas.</p></div><span className="table-total">{tasks.length} data</span></div>
          {loadingTasks ? <div className="loading-state"><LoaderCircle className="spin" size={22} /> Memuat...</div> : tasks.length === 0 ? <div className="empty-state"><ListTodo size={24} /><strong>Belum ada tugas.</strong><span>Tambahkan tugas pertama untuk kelas SS23.</span></div> : (
            <div className="table-wrap"><table className="admin-table"><thead><tr><th>NAMA TUGAS</th><th>MATA KULIAH</th><th>DEADLINE</th><th>JENIS</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>{tasks.map((task) => {
              const info = deadlineInfo(task.due_date)
              return <tr key={task.id}><td><div className="table-task-title">{task.title}</div><div className="table-task-sub">{task.guide_url ? <><ExternalLink size={12} /> Tautan panduan</> : 'Belum ada panduan'}</div></td><td><span className="course-tag">{task.course_name}</span></td><td><div className="table-date">{formatDate(task.due_date)}</div><span className={`table-deadline ${info.tone}`}>{info.label}</span></td><td>{task.assignment_type}</td><td><span className={`publish-badge ${task.is_published ? 'published' : 'draft'}`}>{task.is_published ? 'Dipublikasikan' : 'Draft'}</span></td><td><div className="row-actions"><button title="Edit tugas" onClick={() => { setEditingTask(task); setModalOpen(true) }}><FileText size={16} /></button><button className="delete-action" title="Hapus tugas" onClick={() => handleDelete(task)}><Trash2 size={16} /></button></div></td></tr>
            })}</tbody></table></div>
          )}
        </section>
        <div className="admin-content-footer">Ruang Tugas SS23 <span>·</span> Data tersimpan di Cloudflare D1</div>
      </main>
      {modalOpen && <TaskModal task={editingTask} saving={saving} onClose={() => { if (!saving) { setModalOpen(false); setEditingTask(null) } }} onSave={saveTask} />}
    </div>
  )
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function AdminManagementPage() {
  const navigate = useNavigate()
  const [admin, setAdmin] = useState<Admin | null>(null)
  const [administrators, setAdministrators] = useState<AdministratorSummary[]>([])
  const [invitations, setInvitations] = useState<AdminInvitation[]>([])
  const [query, setQuery] = useState('')
  const [students, setStudents] = useState<StudentOption[]>([])
  const [searching, setSearching] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [notice, setNotice] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [issuedUrl, setIssuedUrl] = useState('')

  async function refresh() {
    const result = await api.administrators()
    setAdministrators(result.administrators)
    setInvitations(result.invitations)
  }

  useEffect(() => {
    async function loadManagement() {
      try {
        const me = await api.adminMe()
        setAdmin(me.admin)
        if (!me.admin.isOwner) return
        const result = await api.administrators()
        setAdministrators(result.administrators)
        setInvitations(result.invitations)
      } catch (error) {
        const message = (error as Error).message
        if (/login|sesi|belum login/i.test(message)) navigate('/admin', { replace: true })
        else setErrorMessage(message)
      } finally {
        setLoading(false)
      }
    }
    void loadManagement()
  }, [navigate])

  async function search(event: FormEvent) {
    event.preventDefault()
    setErrorMessage('')
    setNotice('')
    if (query.trim().length < 2) { setErrorMessage('Masukkan minimal dua karakter untuk mencari mahasiswa.'); return }
    setSearching(true)
    try {
      const result = await api.searchStudents(query.trim())
      setStudents(result.students)
      if (result.students.length === 0) setNotice('Tidak ada mahasiswa yang cocok dengan pencarian.')
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setSearching(false) }
  }

  async function invite(student: StudentOption) {
    setIssuedUrl('')
    setBusyId(student.nim)
    setErrorMessage('')
    setNotice('')
    try {
      const result = await api.createAdministratorInvitation(student.nim)
      setIssuedUrl(result.activationUrl)
      setNotice(`Undangan untuk ${student.name} berhasil dibuat. Salin tautan aktivasi dan kirimkan secara pribadi.`)
      setStudents((current) => current.filter((item) => item.nim !== student.nim))
      await refresh()
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setBusyId('') }
  }

  async function copyInvitation() {
    if (!issuedUrl) return
    try {
      await navigator.clipboard.writeText(issuedUrl)
      setNotice('Tautan aktivasi berhasil disalin. Tautan ini hanya ditampilkan sekali.')
    } catch { setErrorMessage('Clipboard tidak tersedia. Salin tautan yang ditampilkan secara manual.') }
  }

  async function revokeInvitation(invitation: AdminInvitation) {
    if (!window.confirm(`Batalkan undangan untuk ${invitation.name} (${invitation.nim})? Tautan aktivasi tidak akan dapat digunakan lagi.`)) return
    setBusyId(invitation.id)
    try {
      await api.revokeAdministratorInvitation(invitation.id)
      setNotice('Undangan berhasil dibatalkan.')
      await refresh()
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setBusyId('') }
  }

  async function revokeAdmin(target: AdministratorSummary) {
    if (!window.confirm(`Nonaktifkan akses admin ${target.name} (${target.nim})? Akun akan kembali menjadi mahasiswa, password admin dihapus, dan semua sesi aktif dikeluarkan.`)) return
    setBusyId(target.nim)
    try {
      await api.revokeAdministrator(target.nim)
      setNotice(`Akses administrator ${target.name} berhasil dicabut.`)
      await refresh()
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setBusyId('') }
  }

  if (loading) return <div className="admin-screen"><div className="admin-screen-tools"><ThemeSelector /></div><div className="loading-state"><LoaderCircle className="spin" size={24} /> Memuat pengelolaan administrator...</div></div>
  if (!admin?.isOwner) return <div className="admin-screen"><div className="admin-screen-tools"><ThemeSelector /></div><div className="login-card"><div className="login-logo"><Brand compact /></div><div className="eyebrow">AKSES DITOLAK</div><h1>Halaman khusus administrator utama.</h1><p>Hanya pemilik portal yang dapat mengelola hak akses administrator.</p><button className="button button-primary button-full" onClick={() => navigate('/admin')}>Kembali ke dashboard</button></div></div>

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <Link to="/" className="brand-link"><Brand /></Link>
        <div className="sidebar-label">WORKSPACE</div>
        <Link to="/admin" className="sidebar-link"><LayoutDashboard size={17} /> Dashboard</Link>
        <div className="sidebar-active"><Users size={17} /> Kelola administrator</div>
        <Link to="/" className="sidebar-link"><GraduationCap size={17} /> Lihat halaman publik <ArrowUpRight size={13} /></Link>
        <div className="sidebar-bottom"><div className="sidebar-profile"><div className="avatar">{admin.name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div><strong>{admin.name}</strong><span>{admin.nim} · Owner</span></div></div><Link className="sidebar-logout" to="/admin"><ArrowLeft size={16} /> Dashboard</Link></div>
      </aside>
      <main className="admin-content">
        <header className="admin-topbar"><div><span className="breadcrumb">Workspace <span>/</span> Administrators</span><h1>Kelola administrator</h1></div><div className="admin-top-actions"><ThemeSelector /><span className="admin-status"><span className="live-dot" /> Owner aktif</span><Link className="button button-quiet button-small" to="/admin"><ArrowLeft size={15} /> Dashboard</Link></div></header>
        {notice && <div className="notice-bar"><CheckCircle2 size={16} /> {notice}<button onClick={() => setNotice('')} aria-label="Tutup"><X size={15} /></button></div>}
        {errorMessage && <div className="form-error management-error"><CircleAlert size={15} /> {errorMessage}</div>}
        <section className="admin-welcome"><div><div className="eyebrow">KONTROL AKSES PORTAL</div><h2>Administrator kelas SS23</h2><p>Undang mahasiswa menjadi admin dan kelola akses yang sudah diberikan.</p></div><div className="welcome-decoration"><ShieldCheck size={42} /></div></section>
        <section className="admin-table-section management-panel">
          <div className="admin-table-heading"><div><h2><UserPlus size={17} /> Undang administrator baru</h2><p>Cari mahasiswa berdasarkan nama atau NIM.</p></div></div>
          <form className="student-search-form" onSubmit={search}><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau NIM mahasiswa..." aria-label="Cari mahasiswa" /><button className="button button-primary" disabled={searching}>{searching ? <LoaderCircle className="spin" size={16} /> : <Search size={16} />} Cari</button></form>
          {students.length > 0 && <div className="management-list student-results">{students.map((student) => <div className="management-row" key={student.nim}><div className="management-person"><strong>{student.name}</strong><span>{student.nim}</span></div><button className="button button-quiet button-small" onClick={() => invite(student)} disabled={busyId === student.nim}>{busyId === student.nim ? <LoaderCircle className="spin" size={15} /> : <UserPlus size={15} />} Undang</button></div>)}</div>}
          {issuedUrl && <div className="issued-invitation"><div><strong><KeyRound size={16} /> Tautan aktivasi (ditampilkan sekali)</strong><p>Kirim tautan ini kepada mahasiswa yang diundang. Tautan kedaluwarsa dalam 24 jam.</p><code>{issuedUrl}</code></div><button className="button button-primary button-small" onClick={copyInvitation}><Copy size={15} /> Salin</button></div>}
        </section>
        <section className="admin-table-section management-panel">
          <div className="admin-table-heading"><div><h2><ShieldCheck size={17} /> Administrator aktif</h2><p>Administrator tambahan dapat mengelola tugas, tetapi tidak dapat mengelola akses admin.</p></div><span className="table-total">{administrators.length} akun</span></div>
          <div className="management-list">{administrators.map((item) => <div className="management-row" key={item.nim}><div className="management-person"><strong>{item.name}</strong><span>{item.nim}</span></div><div className="management-actions">{item.isOwner ? <span className="role-pill owner">Primary owner</span> : <><span className="role-pill admin">Administrator</span><button className="row-icon-danger" title={`Cabut akses ${item.name}`} disabled={busyId === item.nim} onClick={() => revokeAdmin(item)}>{busyId === item.nim ? <LoaderCircle className="spin" size={15} /> : <UserMinus size={16} />}</button></>}</div></div>)}</div>
        </section>
        <section className="admin-table-section management-panel">
          <div className="admin-table-heading"><div><h2><KeyRound size={17} /> Undangan administrator</h2><p>Tautan undangan hanya dapat digunakan sekali dan berlaku 24 jam.</p></div><span className="table-total">{invitations.filter((item) => !item.used_at && !item.revoked_at && new Date(item.expires_at).getTime() > Date.now()).length} aktif</span></div>
          {invitations.length === 0 ? <div className="management-empty">Belum ada undangan administrator.</div> : <div className="management-list">{invitations.map((item) => {
            const active = !item.used_at && !item.revoked_at && new Date(item.expires_at).getTime() > Date.now()
            const status = item.used_at ? 'Digunakan' : item.revoked_at ? 'Dibatalkan' : active ? 'Menunggu aktivasi' : 'Kedaluwarsa'
            return <div className="management-row invitation-row" key={item.id}><div className="management-person"><strong>{item.name}</strong><span>{item.nim} · dibuat {formatTimestamp(item.created_at)} · berakhir {formatTimestamp(item.expires_at)}</span></div><div className="management-actions"><span className={`role-pill ${active ? 'pending' : 'inactive'}`}>{status}</span>{active && <button className="row-icon-danger" title="Batalkan undangan" disabled={busyId === item.id} onClick={() => revokeInvitation(item)}><Trash2 size={15} /></button>}</div></div>
          })}</div>}
        </section>
        <div className="admin-content-footer">Ruang Tugas SS23 <span>·</span> Kontrol administrator hanya untuk primary owner</div>
      </main>
    </div>
  )
}

function InvitationActivationPage() {
  const navigate = useNavigate()
  const [token, setToken] = useState('')
  const [student, setStudent] = useState<StudentOption | null>(null)
  const [loading, setLoading] = useState(true)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const activationStarted = useRef(false)

  useEffect(() => {
    if (activationStarted.current) return
    activationStarted.current = true
    const invitationToken = window.location.hash.slice(1)
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    if (!/^[a-f0-9]{64}$/i.test(invitationToken)) {
      setErrorMessage('Tautan aktivasi tidak valid. Minta administrator utama mengirimkan undangan baru.')
      setLoading(false)
      return
    }
    setToken(invitationToken)
    api.previewAdministratorInvitation(invitationToken)
      .then((result) => setStudent(result.student))
      .catch((error: Error) => setErrorMessage(error.message))
      .finally(() => setLoading(false))
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setErrorMessage('')
    if (password.length < 12) { setErrorMessage('Password minimal 12 karakter.'); return }
    if (password !== confirm) { setErrorMessage('Konfirmasi password tidak sama.'); return }
    setBusy(true)
    try {
      await api.activateAdministratorInvitation(token, password)
      setDone(true)
      setPassword('')
      setConfirm('')
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  return <div className="admin-screen"><div className="admin-screen-tools"><ThemeSelector /></div><Link to="/admin" className="back-home"><ArrowLeft size={16} /> Kembali ke login admin</Link><div className="login-card setup-card"><div className="login-logo"><Brand compact /></div><div className="eyebrow">UNDANGAN ADMINISTRATOR</div><h1>Aktifkan akses admin.</h1>{loading ? <div className="loading-state"><LoaderCircle className="spin" size={22} /> Memeriksa undangan...</div> : done ? <div className="setup-success"><CheckCircle2 size={28} /><strong>Akun administrator berhasil diaktifkan.</strong><span>Silakan masuk menggunakan NIM dan password yang baru dibuat.</span><button className="button button-primary button-full" onClick={() => navigate('/admin')}>Lanjut ke login</button></div> : student ? <><p>Undangan ini ditujukan kepada:</p><div className="invited-student"><strong>{student.name}</strong><span>{student.nim}</span></div><form className="login-form" onSubmit={submit}><label>Password baru<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="new-password" minLength={12} required /><small className="field-help">Minimal 12 karakter.</small></label><label>Konfirmasi password<input value={confirm} onChange={(event) => setConfirm(event.target.value)} type="password" autoComplete="new-password" required /></label>{errorMessage && <div className="form-error"><CircleAlert size={15} /> {errorMessage}</div>}<button className="button button-primary button-full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />} Aktifkan akun admin</button></form></> : <div className="form-error"><CircleAlert size={15} /> {errorMessage || 'Undangan tidak dapat digunakan.'}</div>}</div><div className="admin-screen-footer">RUANG TUGAS SS23 · AKTIVASI ADMIN</div></div>
}

function AdminStat({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return <div className="admin-stat"><div>{icon}</div><span>{label}</span><strong>{value}</strong></div>
}

function TaskModal({ task, saving, onClose, onSave }: {
  task: Task | null
  saving: boolean
  onClose: () => void
  onSave: (payload: TaskPayload, taskId?: string) => Promise<void>
}) {
  const [title, setTitle] = useState(task?.title || '')
  const [courseName, setCourseName] = useState(task?.course_name || '')
  const [dueDate, setDueDate] = useState(task?.due_date || '')
  const [assignmentType, setAssignmentType] = useState<'Individu' | 'Kelompok'>(task?.assignment_type || 'Individu')
  const [guideLabel, setGuideLabel] = useState(task?.guide_label || '')
  const [guideUrl, setGuideUrl] = useState(task?.guide_url || '')
  const [submissionLabel, setSubmissionLabel] = useState(task?.submission_label || '')
  const [submissionUrl, setSubmissionUrl] = useState(task?.submission_url || '')
  const [published, setPublished] = useState(task ? task.is_published === 1 : true)
  const [formError, setFormError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setFormError('')
    if (!title.trim() || !courseName.trim() || !dueDate) { setFormError('Nama tugas, mata kuliah, dan deadline wajib diisi.'); return }
    const payload: TaskPayload = {
      title: title.trim(), course_name: courseName.trim(), due_date: dueDate,
      assignment_type: assignmentType, guide_label: guideLabel.trim() || null,
      guide_url: guideUrl.trim() || null, submission_label: submissionLabel.trim() || null,
      submission_url: submissionUrl.trim() || null, is_published: published,
    }
    await onSave(payload, task?.id)
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose() }}>
      <div className="task-modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
        <div className="modal-header"><div><div className="eyebrow">MANAJEMEN TUGAS</div><h2 id="task-modal-title">{task ? 'Edit tugas' : 'Tambah tugas baru'}</h2><p>Lengkapi informasi yang akan dilihat mahasiswa.</p></div><button className="icon-button" onClick={onClose} disabled={saving} aria-label="Tutup"><X size={19} /></button></div>
        <form onSubmit={submit} className="task-form">
          <div className="form-grid"><label className="span-2">Nama tugas *<input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Contoh: Laporan praktikum" required maxLength={160} /></label><label>Mata kuliah *<input value={courseName} onChange={(event) => setCourseName(event.target.value)} placeholder="Contoh: PI" required maxLength={100} /></label><label>Deadline *<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} required /></label><label>Jenis tugas<select value={assignmentType} onChange={(event) => setAssignmentType(event.target.value as 'Individu' | 'Kelompok')}><option>Individu</option><option>Kelompok</option></select></label><label className="publish-toggle"><span>Status publikasi</span><span className="toggle-wrap"><input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} /><span>{published ? 'Dipublikasikan' : 'Draft'}</span></span></label></div>
          <div className="form-divider"><span>Materi dan pengumpulan</span></div>
          <div className="form-grid"><label>Nama panduan<input value={guideLabel} onChange={(event) => setGuideLabel(event.target.value)} placeholder="Contoh: Pedoman pengerjaan" /></label><label>URL panduan<input type="url" value={guideUrl} onChange={(event) => setGuideUrl(event.target.value)} placeholder="https://drive.google.com/..." /></label><label>Nama link pengumpulan<input value={submissionLabel} onChange={(event) => setSubmissionLabel(event.target.value)} placeholder="Contoh: Pengumpulan laporan" /></label><label>URL pengumpulan<input type="url" value={submissionUrl} onChange={(event) => setSubmissionUrl(event.target.value)} placeholder="https://forms.gle/..." /></label></div>
          <div className="link-info"><div className="link-info-icon"><ExternalLink size={18} /></div><div className="link-info-copy"><strong>Tidak perlu upload file ke website</strong><span>Simpan dokumen di Google Drive, atur akses berbagi agar mahasiswa dapat membukanya, lalu tempel tautannya pada kolom URL panduan. Link akan disimpan di Cloudflare D1.</span></div></div>
          {formError && <div className="form-error"><CircleAlert size={15} /> {formError}</div>}
          <div className="modal-actions"><button type="button" className="button button-quiet" onClick={onClose} disabled={saving}>Batal</button><button type="submit" className="button button-primary" disabled={saving}>{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}{task ? 'Simpan perubahan' : 'Simpan tugas'}</button></div>
        </form>
      </div>
    </div>
  )
}

function SetupPage() {
  const navigate = useNavigate()
  const [nim, setNim] = useState('M0403261071')
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [done, setDone] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setErrorMessage('')
    if (password.length < 12) { setErrorMessage('Password minimal 12 karakter.'); return }
    if (password !== confirm) { setErrorMessage('Konfirmasi password tidak sama.'); return }
    setBusy(true)
    try {
      await api.setup(nim.trim().toUpperCase(), token.trim(), password)
      setDone(true)
      setToken('')
      setPassword('')
      setConfirm('')
    } catch (error) { setErrorMessage((error as Error).message) }
    finally { setBusy(false) }
  }

  return <div className="admin-screen"><div className="admin-screen-tools"><ThemeSelector /></div><Link to="/admin" className="back-home"><ArrowLeft size={16} /> Kembali ke login admin</Link><div className="login-card setup-card"><div className="login-logo"><Brand compact /></div><div className="eyebrow">KONFIGURASI AWAL</div><h1>Aktifkan akun admin.</h1><p>Buat password administrator untuk pertama kalinya. Proses ini hanya dapat dilakukan satu kali.</p>{done ? <div className="setup-success"><CheckCircle2 size={28} /><strong>Password berhasil dibuat.</strong><span>Hapus secret ADMIN_SETUP_TOKEN dari Cloudflare. Jangan hapus PASSWORD_PEPPER karena diperlukan untuk login berikutnya.</span><button className="button button-primary button-full" onClick={() => navigate('/admin')}>Lanjut ke login</button></div> : <form className="login-form" onSubmit={submit}><label>NIM administrator<input value={nim} onChange={(event) => setNim(event.target.value)} required /></label><label>Token aktivasi<input value={token} onChange={(event) => setToken(event.target.value)} type="password" placeholder="Masukkan token dari Cloudflare" required /></label><label>Password baru<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="new-password" minLength={12} required /><small className="field-help">Minimal 12 karakter. Gunakan kombinasi huruf dan angka.</small></label><label>Konfirmasi password<input value={confirm} onChange={(event) => setConfirm(event.target.value)} type="password" autoComplete="new-password" required /></label>{errorMessage && <div className="form-error"><CircleAlert size={15} /> {errorMessage}</div>}<button className="button button-primary button-full" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />} Buat password admin</button></form>}</div><div className="admin-screen-footer">RUANG TUGAS SS23 · AKTIVASI ADMIN</div></div>
}

export default function App() {
  return <ThemeProvider><Routes><Route path="/" element={<PublicPage />} /><Route path="/admin" element={<AdminPage />} /><Route path="/admin/setup" element={<SetupPage />} /><Route path="/admin/administrators" element={<AdminManagementPage />} /><Route path="/admin/activate" element={<InvitationActivationPage />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></ThemeProvider>
}
