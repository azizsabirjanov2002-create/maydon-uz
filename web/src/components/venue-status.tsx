import { useLang } from '@/lib/i18n';
import type { OwnerVenue } from '@/lib/types';
import { Badge } from './ui';

const TONE = {
  DRAFT: 'calm',
  SUBMITTED: 'wait',
  UNDER_REVIEW: 'wait',
  APPROVED: 'good',
  REJECTED: 'bad',
  NEEDS_REVISION: 'bad',
} as const;

export function VenueStatus({ venue }: { venue: Pick<OwnerVenue, 'status' | 'isActive'> }) {
  const { t } = useLang();
  if (venue.status === 'APPROVED' && !venue.isActive) return <Badge tone="bad">{t.hidden}</Badge>;
  return <Badge tone={TONE[venue.status]}>{t[venue.status]}</Badge>;
}
