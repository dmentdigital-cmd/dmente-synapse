export type LearningCourseProgress = {
  status: 'pending' | 'in_progress' | 'completed'
  progress: number
  startedAt: string | null
  lessonsCompleted: boolean
  evaluationApplicable: boolean | null
  evaluationPassed: boolean | null
  credential: string | null
  completedAt: string | null
  practicalApplication: string | null
}

export type LearningCourseChanges = Partial<LearningCourseProgress>

const validDay = (value: string | null): boolean => value === null || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value)

export function applyLearningCourseChanges(current: LearningCourseProgress, changes: LearningCourseChanges): LearningCourseProgress {
  const next = { ...current, ...changes }
  if (!Number.isInteger(next.progress) || next.progress < 0 || next.progress > 100) throw new Error('El avance debe ser un número entre 0 y 100.')
  if (!validDay(next.startedAt) || !validDay(next.completedAt)) throw new Error('Usa fechas válidas en el formato AAAA-MM-DD.')
  if (next.evaluationApplicable === false) next.evaluationPassed = null
  if (next.evaluationApplicable === true && next.evaluationPassed === null) next.evaluationPassed = false
  if (next.status === 'completed') {
    const missing: string[] = []
    if (!next.lessonsCompleted) missing.push('lecciones terminadas')
    if (next.evaluationApplicable === null) missing.push('definir si aplica una evaluación')
    if (next.evaluationApplicable === true && next.evaluationPassed !== true) missing.push('evaluación aprobada')
    if (!next.credential?.trim()) missing.push('certificado, badge o credencial')
    if (!next.completedAt) missing.push('fecha de finalización')
    if (!next.practicalApplication?.trim()) missing.push('aplicación práctica documentada')
    if (missing.length) throw new Error(`No se puede completar el curso. Falta: ${missing.join(', ')}.`)
    next.progress = 100
  } else if (next.startedAt || next.progress > 0 || next.lessonsCompleted) {
    next.status = 'in_progress'
  } else {
    next.status = 'pending'
  }
  return next
}
