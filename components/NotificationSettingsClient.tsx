'use client';

import { useActionState, useState } from 'react';
import { BellRing, CalendarPlus, Smartphone } from 'lucide-react';
import { saveNotificationPreferencesAction } from '@/app/notification-actions';
import type { NotificationPreferences } from '@/lib/notifications';

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

export function NotificationSettingsClient({
  initial,
  migrationMissing,
  personalSpaceId,
  vapidPublicKey,
}: {
  initial: NotificationPreferences;
  migrationMissing: boolean;
  personalSpaceId: string;
  vapidPublicKey: string;
}) {
  const [state, action, pending] = useActionState(saveNotificationPreferencesAction, { error: '' });
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const enablePhonePush = async () => {
    setStatusMsg('');
    if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
      setStatusMsg('This browser does not support Web Push notifications. On iPhone, add Spaces to your Home Screen first (iOS 16.4+).');
      return;
    }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setStatusMsg(`Permission is "${perm}". Allow notifications in your browser or phone settings.`);
        return;
      }
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (!vapidPublicKey) {
        setStatusMsg('Browser permission granted. Add NEXT_PUBLIC_VAPID_PUBLIC_KEY in .env.local to register background push when Spaces is closed.');
        return;
      }
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
      const res = await fetch('/api/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...sub.toJSON(),
          deviceLabel: navigator.userAgent.slice(0, 60),
        }),
      });
      if (!res.ok) {
        setStatusMsg('Could not save device subscription. Check migration 006_notifications.sql.');
        return;
      }
      setStatusMsg('Phone notifications enabled for this device.');
    } catch {
      setStatusMsg('Could not enable push notifications on this device.');
    } finally {
      setBusy(false);
    }
  };

  const runBrowserTest = async () => {
    setStatusMsg('');
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setStatusMsg('This browser does not support notifications.');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      setStatusMsg(`Notification permission is "${perm}". Enable it in browser settings.`);
      return;
    }
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('/sw.js');
        await reg.showNotification('Spaces', {
          body: 'Test notification delivered with your phone’s normal sound and vibration.',
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: 'spaces-test',
        });
        setStatusMsg('Test notification delivered via Service Worker.');
        return;
      } catch {
        // Fallback below
      }
    }
    new Notification('Spaces', { body: 'Test notification delivered on this device.' });
    setStatusMsg('Test notification delivered.');
  };

  return (
    <>
      {/* Primary Phone Notifications Card */}
      <section className="stitch-card liquid-glass" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Smartphone size={18} style={{ color: 'var(--crystal-white)' }} aria-hidden="true" />
          <h2 style={{ fontSize: 15.5 }}>Phone Notifications</h2>
        </div>
        <p className="muted small">
          Uses your phone&apos;s normal lock-screen notification sound, vibration, silent mode, and Do Not Disturb settings. Browser-based Spaces cannot guarantee native Clock alarms or custom ringtones.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={enablePhonePush}>
            {busy ? 'Enabling…' : 'Enable Phone Notifications'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={runBrowserTest}>
            <BellRing size={15} aria-hidden="true" /> Test Notification
          </button>
        </div>
        <a href={`/spaces/${personalSpaceId}/calendar/export`} className="btn btn-secondary btn-full">
          <CalendarPlus size={16} aria-hidden="true" /> Add Important Reminders to Phone Calendar (.ics)
        </a>
        {statusMsg && <p className="notice" role="status">{statusMsg}</p>}
      </section>

      {/* Preferences Form */}
      <form action={action} className="stitch-card liquid-glass form-card">
        <h2 style={{ fontSize: 15.5 }}>Notification Preferences</h2>

        {[
          { name: 'push_enabled', label: 'Phone / Web Push alerts', checked: initial.push_enabled },
          { name: 'in_app_enabled', label: 'In-app alerts', checked: initial.in_app_enabled },
          { name: 'document_expiry_alerts', label: 'Document expiry alerts', checked: initial.document_expiry_alerts },
          { name: 'upcoming_event_alerts', label: 'Upcoming event alerts', checked: initial.upcoming_event_alerts },
          { name: 'hide_sensitive_content', label: 'Hide sensitive content in previews', checked: initial.hide_sensitive_content },
          { name: 'email_enabled', label: 'Email reminders (optional, not required)', checked: initial.email_enabled },
        ].map(item => (
          <label key={item.name} className="stitch-row" style={{ cursor: 'pointer', padding: '8px 0' }}>
            <span style={{ fontSize: 13.5 }}>{item.label}</span>
            <input type="checkbox" name={item.name} defaultChecked={item.checked} />
          </label>
        ))}

        <div className="field-row">
          <label className="field">
            <span>Summary frequency</span>
            <select name="summary_frequency" defaultValue={initial.summary_frequency}>
              <option value="none">Off</option>
              <option value="daily">Daily summary</option>
              <option value="weekly">Weekly summary</option>
            </select>
          </label>
          <label className="field">
            <span>Default reminder timing</span>
            <select name="default_offset" defaultValue={initial.default_offset}>
              <option value="on_day">On the day</option>
              <option value="1d_before">1 day before</option>
              <option value="3d_before">3 days before</option>
              <option value="1w_before">1 week before</option>
            </select>
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span>Quiet hours start</span>
            <input type="time" name="quiet_hours_start" className="mono" defaultValue={initial.quiet_hours_start} />
          </label>
          <label className="field">
            <span>Quiet hours end</span>
            <input type="time" name="quiet_hours_end" className="mono" defaultValue={initial.quiet_hours_end} />
          </label>
        </div>

        {state.error && <p className="error-box" role="alert">{state.error}</p>}
        {state.ok && <p className="notice" role="status"><strong>Preferences saved</strong></p>}

        <button type="submit" className="btn btn-primary btn-full" disabled={pending || migrationMissing}>
          {pending ? 'Saving…' : 'Save Preferences'}
        </button>
      </form>
    </>
  );
}
