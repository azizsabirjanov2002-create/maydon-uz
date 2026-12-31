'use client';

import Link from 'next/link';
import { Empty } from '@/components/ui';
import { useLang } from '@/lib/i18n';

export default function NotFound() {
  const { t } = useLang();
  return (
    <Empty title={t.notFound}>
      <Link href="/" className="btn btn-main">
        {t.find}
      </Link>
    </Empty>
  );
}
