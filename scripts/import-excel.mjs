import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import * as XLSX from 'xlsx'

const [tasksPath, usersPath] = process.argv.slice(2)
if (!tasksPath || !usersPath) {
  console.error('Pemakaian: node scripts/import-excel.mjs "Rekap Tugas Mingguan SS23.xlsx" "Copy of user_ss23.xlsx"')
  process.exit(1)
}

const ADMIN_NIM = 'M0403261071'
const tasksWorkbook = XLSX.readFile(path.resolve(tasksPath), { cellDates: true })
const usersWorkbook = XLSX.readFile(path.resolve(usersPath), { cellDates: true })
const taskSheet = tasksWorkbook.Sheets['Sheet2']
const studentSheet = usersWorkbook.Sheets['Sheet1']
if (!taskSheet || !studentSheet) throw new Error('Sheet yang diperlukan tidak ditemukan. Periksa nama Sheet2 dan Sheet1 pada file Excel.')

function cell(sheet, address) { return sheet[address] || null }
function value(sheet, address) {
  const item = cell(sheet, address)
  return item?.v === undefined || item?.v === null ? null : String(item.v).trim()
}
function hyperlink(sheet, address) {
  const item = cell(sheet, address)
  return item?.l?.Target || item?.l?.target || null
}
function dateValue(sheet, address) {
  const item = cell(sheet, address)
  if (!item || item.v === undefined || item.v === null || item.v === '') return null
  if (item.v instanceof Date && !Number.isNaN(item.v.getTime())) return item.v.toISOString().slice(0, 10)
  if (typeof item.v === 'number') {
    const parsed = XLSX.SSF.parse_date_code(item.v)
    if (parsed) return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
  }
  const parsed = new Date(item.v)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
}
function sql(value) {
  if (value === null || value === undefined) return 'NULL'
  return `'${String(value).replaceAll("'", "''")}'`
}

const studentRange = XLSX.utils.decode_range(studentSheet['!ref'] || 'A1:B1')
const students = []
for (let row = studentRange.s.r + 1; row <= studentRange.e.r; row += 1) {
  const name = value(studentSheet, `A${row + 1}`)
  const nim = value(studentSheet, `B${row + 1}`)?.toUpperCase()
  if (name && nim) students.push({ name, nim, role: nim === ADMIN_NIM ? 'admin' : 'student' })
}

const taskRange = XLSX.utils.decode_range(taskSheet['!ref'] || 'A1:G1')
const tasks = []
for (let row = 3; row <= taskRange.e.r; row += 1) {
  const excelRow = row + 1
  const title = value(taskSheet, `A${excelRow}`)
  if (!title) continue
  const course = value(taskSheet, `B${excelRow}`)
  const dueDate = dateValue(taskSheet, `C${excelRow}`)
  const assignmentType = value(taskSheet, `E${excelRow}`)
  if (!course || !dueDate || !['Individu', 'Kelompok'].includes(assignmentType)) {
    console.warn(`Baris ${excelRow} dilewati: mata kuliah, deadline, atau jenis tugas belum lengkap.`)
    continue
  }
  tasks.push({
    id: `excel-${excelRow}`,
    title,
    course,
    dueDate,
    assignmentType,
    guideLabel: value(taskSheet, `F${excelRow}`),
    guideUrl: hyperlink(taskSheet, `F${excelRow}`),
    submissionLabel: value(taskSheet, `G${excelRow}`),
    submissionUrl: hyperlink(taskSheet, `G${excelRow}`),
  })
}

if (!students.some((student) => student.nim === ADMIN_NIM)) {
  throw new Error(`NIM admin ${ADMIN_NIM} tidak ditemukan pada Sheet1. Impor dibatalkan.`)
}

const lines = [
  '-- Generated from the SS23 Excel workbooks. Keep this file private: it contains student names and NIMs.',
  `-- Students: ${students.length}; tasks: ${tasks.length}; admin: ${ADMIN_NIM}`,
  'BEGIN TRANSACTION;',
]
for (const student of students) {
  lines.push(`INSERT INTO users (nim, name, role) VALUES (${sql(student.nim)}, ${sql(student.name)}, ${sql(student.role)}) ON CONFLICT(nim) DO UPDATE SET name = excluded.name, role = CASE WHEN users.nim = ${sql(ADMIN_NIM)} THEN 'admin' ELSE 'student' END;`)
}
for (const task of tasks) {
  lines.push(`INSERT INTO tasks (id, title, course_name, due_date, assignment_type, guide_label, guide_url, submission_label, submission_url, is_published, created_by_nim) VALUES (${sql(task.id)}, ${sql(task.title)}, ${sql(task.course)}, ${sql(task.dueDate)}, ${sql(task.assignmentType)}, ${sql(task.guideLabel)}, ${sql(task.guideUrl)}, ${sql(task.submissionLabel)}, ${sql(task.submissionUrl)}, 1, ${sql(ADMIN_NIM)}) ON CONFLICT(id) DO UPDATE SET title = excluded.title, course_name = excluded.course_name, due_date = excluded.due_date, assignment_type = excluded.assignment_type, guide_label = excluded.guide_label, guide_url = excluded.guide_url, submission_label = excluded.submission_label, submission_url = excluded.submission_url, is_published = excluded.is_published, updated_at = datetime('now');`)
}
lines.push('COMMIT;')

const outputPath = path.resolve('data/seed.sql')
fs.mkdirSync(path.dirname(outputPath), { recursive: true })
fs.writeFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8')
console.log(`Berhasil membuat ${outputPath}`)
console.log(`Mahasiswa: ${students.length}`)
console.log(`Tugas lengkap: ${tasks.length}`)
console.log(`Admin: ${ADMIN_NIM}`)
