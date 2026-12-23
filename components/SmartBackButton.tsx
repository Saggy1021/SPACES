'use client';

import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

/**
 * Smart back navigation for mobile/TWA:
 * - If the user has an in-app previous screen, pop history (router.back()) so
 *   Android's hardware/gesture Back never loops back to the screen they just left.
 * - Otherwise (deep link / notification / cold open), replace to the safe fallback route.
 */
export function SmartBackButton({
  fallbackHref,
  label = 'Back',
}: {
  fallbackHref: string;
  label?: string;
}) {
  const router = useRouter();

  const handleBack = () => {
    try {
      const sameOriginReferrer =
        typeof document !== 'undefined' &&
        document.referrer &&
        new URL(document.referrer).origin === window.location.origin;

      if (window.history.length > 1 && (sameOriginReferrer || !document.referrer)) {
        router.back();
        return;
      }
    } catch {
      // Fall through to safe fallback
    }
    router.replace(fallbackHref);
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className="stitch-icon-btn"
      aria-label={label}
    >
      <ArrowLeft size={18} aria-hidden="true" />
    </button>
  );
}
