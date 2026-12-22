'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { checkPersonalDeadlineAction } from '@/app/lock-actions';

// No layout or animation changes while unlocked. On expiry/remote revocation,
// remove rendered room content before navigating to the existing unlock screen.
export function PersonalSessionBoundary({ spaceId, deadline, children }: {
  spaceId: string; deadline: string | null; children: ReactNode;
}) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    let active = true;
    let checking = false;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const lock = () => {
      if (!active) return;
      setBlocked(true);
      window.location.replace('/personal/unlock');
    };
    const schedule = (value: string | null) => {
      clearTimeout(expiryTimer);
      if (!value) return;
      const remaining = Date.parse(value) - Date.now();
      if (!Number.isFinite(remaining) || remaining <= 0) lock();
      else expiryTimer = setTimeout(lock, remaining);
    };
    const check = async () => {
      if (!active || checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const result = await checkPersonalDeadlineAction(spaceId);
        if (!active) return;
        if (!result.ok) lock();
        else schedule(result.deadline);
      } catch {
        lock();
      } finally { checking = false; }
    };
    schedule(deadline);
    const interval = setInterval(() => { void check(); }, 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      active = false;
      clearTimeout(expiryTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [spaceId, deadline]);
  return blocked ? null : children;
}
