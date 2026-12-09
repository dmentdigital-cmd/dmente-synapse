import type { IncomingMessage, ServerResponse } from 'node:http'
import { readJsonBody } from './security.js'
import { listLearningCourses, LEARNING_COURSES_PROJECT_ID, updateLearningCourse } from './learning-courses.js'
import type { Domain, UserRole } from './types.js'

type Session = { userId: string; role: UserRole; domains: Domain[] }
export type LearningCourseRouteContext = {
  send: (res: ServerResponse, status: number, payload: unknown) => void
  requireSession: (req: IncomingMessage, res: ServerResponse, allowedRoles?: UserRole[]) => Session | null
  inDomain: (session: Session, domain: Domain) => boolean
}

export async function handleLearningCourseRoutes(req: IncomingMessage, res: ServerResponse, url: URL, context: LearningCourseRouteContext): Promise<boolean> {
  const prefix = `/api/projects/${LEARNING_COURSES_PROJECT_ID}/courses`
  if (url.pathname !== prefix && !url.pathname.startsWith(`${prefix}/`)) return false
  const session = context.requireSession(req, res, req.method === 'PATCH' ? ['operator', 'approver', 'admin'] : undefined)
  if (!session) return true
  if (!context.inDomain(session, 'learning')) { context.send(res, 403, { error: 'No tienes acceso al dominio de aprendizaje.' }); return true }
  if (url.pathname === prefix && req.method === 'GET') { context.send(res, 200, { courses: listLearningCourses() }); return true }
  const match = url.pathname.match(new RegExp(`^${prefix}/([a-z0-9-]+)$`))
  if (match && req.method === 'PATCH') {
    context.send(res, 200, { course: updateLearningCourse(decodeURIComponent(match[1]), await readJsonBody(req), session.userId) })
    return true
  }
  context.send(res, 405, { error: 'Método no permitido para el seguimiento de cursos.' })
  return true
}
