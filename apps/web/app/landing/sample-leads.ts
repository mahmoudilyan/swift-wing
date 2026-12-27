export const sourceCredits = [2, 3, 4] as const;

export const sourceNames = ['First source', 'Second source', 'Third source'] as const;

export type AttemptResult = 'missed' | 'matched' | 'skipped';

type SampleLead = {
  name: string;
  company: string;
  attempts: readonly [AttemptResult, AttemptResult, AttemptResult];
  email: string | null;
  outcome: string;
};

export const sampleLeads: readonly SampleLead[] = [
  {
    name: 'Judith Whitlock',
    company: 'Alder & Rowe',
    attempts: ['missed', 'matched', 'skipped'],
    email: 'j.whitlock@alderrowe.example',
    outcome: 'Finished',
  },
  {
    name: 'Sanaa Rahimi',
    company: 'Fennimore Clinics',
    attempts: ['matched', 'skipped', 'skipped'],
    email: 'sanaa@fennimore.example',
    outcome: 'Finished',
  },
  {
    name: 'Oriol Casals',
    company: 'Port Vell Marine',
    attempts: ['missed', 'missed', 'missed'],
    email: null,
    outcome: 'Finished, nobody had it',
  },
  {
    name: 'Tunde Abara',
    company: 'Cinderpark',
    attempts: ['missed', 'matched', 'skipped'],
    email: 't.abara@cinderpark.example',
    outcome: 'Crashed, then resumed',
  },
  {
    name: 'Ruth Okafor',
    company: 'Osprey Tile',
    attempts: ['missed', 'missed', 'matched'],
    email: 'ruth@ospreytile.example',
    outcome: 'Finished after one retry',
  },
  {
    name: 'Erik Lind',
    company: 'Lindqvist Foods',
    attempts: ['matched', 'skipped', 'skipped'],
    email: 'e.lind@lindqvist.example',
    outcome: 'Finished',
  },
];

export const waitingLead = { name: 'Priya Nair', company: 'Harrow Street Gym' } as const;

export function countCredits(attempts: readonly AttemptResult[]) {
  return sourceCredits.reduce(
    (total, credits, index) => (attempts[index] === 'skipped' ? total : total + credits),
    0,
  );
}

export function findAnsweringSource(attempts: readonly AttemptResult[]) {
  return sourceNames[attempts.indexOf('matched')] ?? 'Nobody';
}
