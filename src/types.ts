export type AssignmentType = 'Individu' | 'Kelompok'

export interface Task {
  id: string
  title: string
  course_name: string
  due_date: string
  assignment_type: AssignmentType
  guide_label: string | null
  guide_url: string | null
  submission_label: string | null
  submission_url: string | null
  is_published: number
  created_at: string
  updated_at: string
}

export interface Admin {
  nim: string
  name: string
  isOwner: boolean
}

export interface AdministratorSummary {
  nim: string
  name: string
  isOwner: boolean
}

export interface StudentOption {
  nim: string
  name: string
}

export interface AdminInvitation {
  id: string
  nim: string
  name: string
  created_at: string
  expires_at: string
  used_at: string | null
  revoked_at: string | null
}

export interface AdminInvitationCreated {
  id: string
  nim: string
  name: string
  createdAt: string
  expiresAt: string
  activationUrl: string
}

export interface TaskPayload {
  title: string
  course_name: string
  due_date: string
  assignment_type: AssignmentType
  guide_label: string | null
  guide_url: string | null
  submission_label: string | null
  submission_url: string | null
  is_published: boolean
}
