import { addAudit, database } from './db.js'
import { applyLearningCourseChanges, type LearningCourseChanges, type LearningCourseProgress } from './learning-course-policy.js'
import { ProjectError } from './projects.js'

export const LEARNING_COURSES_PROJECT_ID = 'curso-certificaciones-ia'
export const LEARNING_COURSES = [
  { id: 'anthropic-ai-fluency', title: 'Anthropic - AI Fluency', sortOrder: 1 },
  { id: 'openai-ai-foundations', title: 'OpenAI Academy - AI Foundations', sortOrder: 2 },
  { id: 'google-generative-ai-fundamentals', title: 'Google - Generative AI Fundamentals', sortOrder: 3 },
  { id: 'ibm-artificial-intelligence-fundamentals', title: 'IBM SkillsBuild - Artificial Intelligence Fundamentals', sortOrder: 4 },
] as const

export type LearningCourse = LearningCourseProgress & {
  id: string
  title: string
  sortOrder: number
  updatedAt: string
}

const db = database()
db.exec(`
  CREATE TABLE IF NOT EXISTS learning_courses (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    title TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
    progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
    started_at TEXT,
    lessons_completed INTEGER NOT NULL DEFAULT 0 CHECK (lessons_completed IN (0, 1)),
    evaluation_applicable INTEGER CHECK (evaluation_applicable IN (0, 1) OR evaluation_applicable IS NULL),
    evaluation_passed INTEGER CHECK (evaluation_passed IN (0, 1) OR evaluation_passed IS NULL),
    credential TEXT,
    completed_at TEXT,
    practical_application TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(project_id, sort_order)
  );
`)

function seedCoursePlan(): void {
  const existing = db.prepare('SELECT id, code, name, domain, owner_agent_id, status, next_action, deleted_at FROM projects WHERE id = ?').get(LEARNING_COURSES_PROJECT_ID) as { id: string; code: string | null; name: string; domain: string; owner_agent_id: string; status: string; next_action: string | null; deleted_at: string | null } | undefined
  if (existing?.deleted_at) return
  const now = new Date().toISOString()
  if (!existing) {
    const codeOwner = db.prepare('SELECT id FROM projects WHERE code = ? AND deleted_at IS NULL').get('IA-CURSOS')
    if (codeOwner) return
    db.prepare(`INSERT OR IGNORE INTO projects (id, code, name, client_id, domain, owner_agent_id, status, starts_at, due_at, next_action, source_path, source_drive_folder, obsidian_note, origin, created_at, updated_at)
      VALUES (?, 'IA-CURSOS', 'Cursos IA - Seguimiento', NULL, 'learning', 'educacion-aprendizaje', 'en_curso', NULL, NULL, ?, NULL, NULL, NULL, 'manual', ?, ?)`)
      .run(LEARNING_COURSES_PROJECT_ID, 'Iniciar AI Fluency de Anthropic y registrar fecha de inicio, avance, evaluación y evidencia. Después continuar con OpenAI, Google e IBM en ese orden.', now, now)
  } else {
    const codeOwner = db.prepare('SELECT id FROM projects WHERE code = ? AND deleted_at IS NULL AND id <> ?').get('IA-CURSOS', LEARNING_COURSES_PROJECT_ID)
    const code = codeOwner ? existing.code : 'IA-CURSOS'
    const nextAction = 'Iniciar AI Fluency de Anthropic y registrar fecha de inicio, avance, evaluación y evidencia. Después continuar con OpenAI, Google e IBM en ese orden.'
    const changed = existing.code !== code || existing.name !== 'Cursos IA - Seguimiento' || existing.domain !== 'learning' || existing.owner_agent_id !== 'educacion-aprendizaje' || existing.status !== 'en_curso' || existing.next_action !== nextAction
    if (changed) {
      db.prepare('UPDATE projects SET code = ?, name = ?, domain = ?, owner_agent_id = ?, status = ?, next_action = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
        .run(code, 'Cursos IA - Seguimiento', 'learning', 'educacion-aprendizaje', 'en_curso', nextAction, now, LEARNING_COURSES_PROJECT_ID)
      addAudit({ action: 'project_updated', summary: `${LEARNING_COURSES_PROJECT_ID}: plan de cursos IA`, source: 'synapse-seed' })
    }
  }
  const insert = db.prepare(`INSERT OR IGNORE INTO learning_courses (id, project_id, title, sort_order, updated_at) VALUES (?, ?, ?, ?, ?)`)
  for (const course of LEARNING_COURSES) insert.run(course.id, LEARNING_COURSES_PROJECT_ID, course.title, course.sortOrder, now)
}

seedCoursePlan()

function boolOrNull(value: unknown): boolean | null {
  return value === null || value === undefined ? null : Number(value) === 1
}

function courseFromRow(row: Record<string, unknown>): LearningCourse {
  return {
    id: String(row.id), title: String(row.title), sortOrder: Number(row.sort_order),
    status: row.status as LearningCourse['status'], progress: Number(row.progress),
    startedAt: row.started_at === null ? null : String(row.started_at),
    lessonsCompleted: Number(row.lessons_completed) === 1,
    evaluationApplicable: boolOrNull(row.evaluation_applicable), evaluationPassed: boolOrNull(row.evaluation_passed),
    credential: row.credential === null ? null : String(row.credential), completedAt: row.completed_at === null ? null : String(row.completed_at),
    practicalApplication: row.practical_application === null ? null : String(row.practical_application), updatedAt: String(row.updated_at),
  }
}

export function listLearningCourses(): LearningCourse[] {
  return (db.prepare('SELECT * FROM learning_courses WHERE project_id = ? ORDER BY sort_order').all(LEARNING_COURSES_PROJECT_ID) as Record<string, unknown>[]).map(courseFromRow)
}

export function updateLearningCourse(courseId: string, changes: LearningCourseChanges, actorId: string): LearningCourse {
  const current = db.prepare('SELECT * FROM learning_courses WHERE id = ? AND project_id = ?').get(courseId, LEARNING_COURSES_PROJECT_ID) as Record<string, unknown> | undefined
  if (!current) throw new ProjectError('Curso no encontrado.', 404)
  const allowed = ['status', 'progress', 'startedAt', 'lessonsCompleted', 'evaluationApplicable', 'evaluationPassed', 'credential', 'completedAt', 'practicalApplication']
  const unknown = Object.keys(changes).find((key) => !allowed.includes(key))
  if (unknown) throw new ProjectError(`Campo no permitido: ${unknown}.`)
  const textFields = ['startedAt', 'credential', 'completedAt', 'practicalApplication'] as const
  for (const key of textFields) {
    const value = changes[key]
    if (value !== undefined && value !== null && typeof value !== 'string') throw new ProjectError(`${key} debe ser texto o null.`)
    if (typeof value === 'string' && value.length > (key === 'practicalApplication' ? 2000 : key === 'credential' ? 1000 : 10)) throw new ProjectError(`${key} excede el máximo permitido.`)
  }
  if (changes.status !== undefined && !['pending', 'in_progress', 'completed'].includes(changes.status)) throw new ProjectError('Estado de curso no válido.')
  if (changes.progress !== undefined && (typeof changes.progress !== 'number' || !Number.isInteger(changes.progress))) throw new ProjectError('El avance debe ser un número entero.')
  for (const key of ['lessonsCompleted', 'evaluationApplicable', 'evaluationPassed'] as const) {
    const value = changes[key]
    if (value !== undefined && value !== null && typeof value !== 'boolean') throw new ProjectError(`${key} debe ser verdadero, falso o null.`)
  }
  const previous = db.prepare('SELECT title, status FROM learning_courses WHERE project_id = ? AND sort_order < ? ORDER BY sort_order DESC LIMIT 1').get(LEARNING_COURSES_PROJECT_ID, Number(current.sort_order)) as { title: string; status: string } | undefined
  if (previous && previous.status !== 'completed') throw new ProjectError(`Sigue el orden del plan. Primero completa: ${previous.title}.`)
  const currentProgress = courseFromRow(current)
  const next = applyLearningCourseChanges(currentProgress, changes)
  const now = new Date().toISOString()
  db.prepare(`UPDATE learning_courses SET status = ?, progress = ?, started_at = ?, lessons_completed = ?, evaluation_applicable = ?, evaluation_passed = ?, credential = ?, completed_at = ?, practical_application = ?, updated_at = ? WHERE id = ? AND project_id = ?`)
    .run(next.status, next.progress, next.startedAt, next.lessonsCompleted ? 1 : 0, next.evaluationApplicable === null ? null : next.evaluationApplicable ? 1 : 0, next.evaluationPassed === null ? null : next.evaluationPassed ? 1 : 0, next.credential?.trim() || null, next.completedAt, next.practicalApplication?.trim() || null, now, courseId, LEARNING_COURSES_PROJECT_ID)
  addAudit({ action: 'learning_course_updated', summary: `${courseId}: ${next.status}`, source: 'manual', actorId })
  return courseFromRow(db.prepare('SELECT * FROM learning_courses WHERE id = ?').get(courseId) as Record<string, unknown>)
}
