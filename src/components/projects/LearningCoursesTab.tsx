import { useEffect, useState } from 'react'
import { BookOpenCheck, CircleCheck, Save } from 'lucide-react'
import { call, type Role } from './model'
import './LearningCoursesTab.css'

type CourseStatus = 'pending' | 'in_progress' | 'completed'
type Course = {
  id: string
  title: string
  sortOrder: number
  status: CourseStatus
  progress: number
  startedAt: string | null
  lessonsCompleted: boolean
  evaluationApplicable: boolean | null
  evaluationPassed: boolean | null
  credential: string | null
  completedAt: string | null
  practicalApplication: string | null
  updatedAt: string
}
type CourseDraft = Partial<Omit<Course, 'id' | 'title' | 'sortOrder' | 'updatedAt'>>

const statusLabel: Record<CourseStatus, string> = { pending: 'Pendiente', in_progress: 'En curso', completed: 'Completado' }

export function LearningCoursesTab({ role }: { role?: Role }) {
  const [courses, setCourses] = useState<Course[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const writer = role === 'admin' || role === 'operator' || role === 'approver'

  useEffect(() => {
    const controller = new AbortController()
    call<{ courses: Course[] }>('/api/projects/curso-certificaciones-ia/courses', 'GET', undefined, controller.signal)
      .then((data) => setCourses(data.courses))
      .catch((cause: unknown) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'No se pudo cargar el plan de cursos.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  async function save(courseId: string, form: HTMLFormElement) {
    const data = new FormData(form)
    const evaluation = String(data.get('evaluationApplicable') ?? '')
    const passed = data.get('evaluationPassed') === 'on'
    const markCompleted = data.get('markCompleted') === 'on'
    const changes: CourseDraft = {
      status: markCompleted ? 'completed' : courses.find((item) => item.id === courseId)?.status === 'completed' ? 'in_progress' : undefined,
      progress: Number(data.get('progress')),
      startedAt: String(data.get('startedAt') ?? '') || null,
      lessonsCompleted: data.get('lessonsCompleted') === 'on',
      evaluationApplicable: evaluation === '' ? null : evaluation === 'yes',
      evaluationPassed: evaluation === 'yes' ? passed : null,
      credential: String(data.get('credential') ?? '').trim() || null,
      completedAt: String(data.get('completedAt') ?? '') || null,
      practicalApplication: String(data.get('practicalApplication') ?? '').trim() || null,
    }
    setBusyId(courseId)
    setError('')
    try {
      const result = await call<{ course: Course }>(`/api/projects/curso-certificaciones-ia/courses/${encodeURIComponent(courseId)}`, 'PATCH', changes)
      setCourses((current) => current.map((course) => course.id === courseId ? result.course : course))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el seguimiento.')
    } finally { setBusyId(null) }
  }

  return <section className="project-tab learning-courses" aria-label="Seguimiento de cursos de inteligencia artificial">
    <div className="project-exceptions-heading"><div><span className="eyebrow">PLAN DE APRENDIZAJE</span><h3>Certificaciones de inteligencia artificial</h3><p>Avanza en este orden. Cada curso empieza pendiente y conserva su evidencia.</p></div><BookOpenCheck size={24} aria-hidden="true" /></div>
    {error && <div className="agenda-error" role="alert">{error}</div>}
    {loading ? <p role="status">Cargando cursos.</p> : <ol className="learning-course-list">{courses.map((course, index) => {
      const previous = index > 0 ? courses[index - 1] : null
      const locked = Boolean(previous && previous.status !== 'completed')
      return <li className={`learning-course-card${locked ? ' is-locked' : ''}`} key={course.id}>
      <div className="learning-course-heading"><span className="learning-course-order">{course.sortOrder}</span><div><h4>{course.title}</h4><span className={`learning-course-status ${course.status}`}>{statusLabel[course.status]}</span>{locked && <small>Disponible al completar: {previous?.title}</small>}</div>{course.status === 'completed' && <CircleCheck size={20} aria-label="Curso completado" />}</div>
      <form className="learning-course-form" onSubmit={(event) => { event.preventDefault(); void save(course.id, event.currentTarget) }}>
        <label className="agenda-field">Avance <span>{course.progress}%</span><input name="progress" type="range" min="0" max="100" step="1" defaultValue={course.progress} disabled={!writer || locked || busyId === course.id} /></label>
        <label className="agenda-field">Fecha de inicio<input name="startedAt" type="date" defaultValue={course.startedAt ?? ''} disabled={!writer || locked || busyId === course.id} /></label>
        <label className="learning-course-check"><input name="lessonsCompleted" type="checkbox" defaultChecked={course.lessonsCompleted} disabled={!writer || locked || busyId === course.id} />Lecciones terminadas</label>
        <label className="agenda-field">¿Tiene evaluación?<select name="evaluationApplicable" defaultValue={course.evaluationApplicable === null ? '' : course.evaluationApplicable ? 'yes' : 'no'} disabled={!writer || locked || busyId === course.id}><option value="">Sin definir</option><option value="yes">Sí</option><option value="no">No aplica</option></select></label>
        {course.evaluationApplicable === true && <label className="learning-course-check"><input name="evaluationPassed" type="checkbox" defaultChecked={course.evaluationPassed === true} disabled={!writer || locked || busyId === course.id} />Evaluación aprobada</label>}
        <label className="agenda-field learning-course-wide">Certificado, badge o credencial<input name="credential" type="text" maxLength={1000} defaultValue={course.credential ?? ''} placeholder="Enlace o referencia de la credencial" disabled={!writer || locked || busyId === course.id} /></label>
        <label className="agenda-field">Fecha de finalización<input name="completedAt" type="date" defaultValue={course.completedAt ?? ''} disabled={!writer || locked || busyId === course.id} /></label>
        <label className="agenda-field learning-course-wide">Aplicación práctica en Dmente Digital<textarea name="practicalApplication" rows={2} maxLength={2000} defaultValue={course.practicalApplication ?? ''} placeholder="Describe dónde y cómo aplicaste lo aprendido" disabled={!writer || locked || busyId === course.id} /></label>
        {writer && <label className="learning-course-check learning-course-wide"><input name="markCompleted" type="checkbox" defaultChecked={course.status === 'completed'} disabled={locked || busyId === course.id} />Marcar como completado</label>}
        {writer && <button type="submit" className="agenda-new-task learning-course-save" disabled={locked || busyId === course.id}><Save size={14} />{busyId === course.id ? 'Guardando.' : 'Guardar seguimiento'}</button>}
      </form>
    </li>
    })}</ol>}
    <p className="learning-course-rule">Un curso solo se marca como completado cuando sus lecciones están terminadas, se registra si aplica evaluación y su resultado, se añade la credencial, la fecha de finalización y una aplicación práctica documentada.</p>
  </section>
}
