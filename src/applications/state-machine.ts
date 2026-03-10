import { ApplicationStatus } from '@prisma/client';

export const transitions: Record<ApplicationStatus, ApplicationStatus[]> = {
  APPLIED: ['INTERVIEWING', 'CLOSED'],
  INTERVIEWING: ['CONTRACTED', 'CLOSED'],
  CONTRACTED: ['COMPLETED'],
  COMPLETED: [],
  CLOSED: [],
};

export function canTransition(
  current: ApplicationStatus,
  next: ApplicationStatus,
) {
  return transitions[current].includes(next);
}
