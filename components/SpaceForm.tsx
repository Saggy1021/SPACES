'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Box, LockKeyhole } from 'lucide-react';
import { saveSpace } from '@/app/actions';
import { COLORS, CURRENCIES, ICONS, budgetInput, money, parseBudget, type SpaceView } from '@/lib/spaces';
import { COLOR_META, SPACE_PRESETS, getAccentGlow, getRoomImage } from '@/lib/rooms';

export function SpaceForm({ space }: { space?: SpaceView }) {
  const isPersonal = space?.kind === 'personal';
  const [state, action, pending] = useActionState(saveSpace, { error: '' });

  const [name, setName] = useState(isPersonal ? 'Personal Space' : space?.name || '');
  const [icon, setIcon] = useState(
    isPersonal
      ? '🔒'
      : space?.icon && (ICONS as readonly string[]).includes(space.icon)
        ? space.icon
        : ICONS[0]
  );
  const [color, setColor] = useState(space?.color || COLORS[0]);
  const [currency, setCurrency] = useState(space?.currency || 'INR');
  const [budget, setBudget] = useState(budgetInput(space?.budget_minor ?? 0));

  const previewMinor = parseBudget(budget);
  const previewImg = getRoomImage({
    kind: isPersonal ? 'personal' : 'shared',
    name: name || 'New Space',
    icon,
  });
  const glow = isPersonal ? '#E5E9EF' : getAccentGlow(color);
  const backHref = space ? `/spaces/${space.id}` : '/';

  return (
    <section className="form-wrap">
      <div className="back-row">
        <Link href={backHref} className="icon-btn" aria-label="Back">
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <div>
          <h1>{space ? 'Space settings' : 'Create Space'}</h1>
          <p className="muted small">
            {isPersonal
              ? 'Personal Space is permanently owner-only and cannot be shared.'
              : space
                ? 'Update name, icon, colour, currency and monthly budget.'
                : 'Only you can see this space until invitations are added in a later slice.'}
          </p>
        </div>
      </div>

      {/* Live 3D Room Preview */}
      <article
        className={`room-card${isPersonal ? ' personal' : ''}`}
        style={{ minHeight: 158, '--room-glow': glow } as React.CSSProperties}
        aria-label="Live room preview"
      >
        <img src={previewImg} alt="" className="room-card-img" />
        <div className="room-card-scrim" aria-hidden="true" />
        <div className="room-card-duo-light" aria-hidden="true" />
        <div className="room-card-rim" aria-hidden="true" />
        <div className="room-card-top">
          <span className={`badge liquid-glass-chip ${isPersonal ? 'badge-champagne' : 'badge-platinum'}`}>
            <Box size={12} aria-hidden="true" />
            <span>{isPersonal ? 'Private Vault · Locked' : 'Live room preview'}</span>
          </span>
          <span className="beacon" style={{ color: glow }} aria-hidden="true">
            <span className="beacon-ring" />
            <span className="beacon-dot" style={{ backgroundColor: glow }} />
          </span>
        </div>
        <div className="room-card-bottom">
          <div style={{ minWidth: 0 }}>
            <div className="room-card-title">
              {!isPersonal && <span aria-hidden="true" style={{ fontSize: 18 }}>{icon}</span>}
              <h3>{name.trim() || 'Untitled Space'}</h3>
            </div>
            <p className="room-card-sub">
              {currency} ·{' '}
              {previewMinor && previewMinor > 0
                ? `${money(previewMinor, currency)} monthly budget`
                : 'No monthly budget set'}
            </p>
          </div>
          {isPersonal && <LockKeyhole size={18} style={{ color: 'var(--champagne)', flex: 'none' }} aria-hidden="true" />}
        </div>
      </article>

      {!space && !isPersonal && (
        <section className="section-block" style={{ gap: 8 }}>
          <span className="small muted" style={{ fontWeight: 600 }}>Suggested presets</span>
          <div className="preset-row">
            {SPACE_PRESETS.map(preset => {
              const selected = preset.label === 'Custom' ? name === '' : name === preset.name;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setName(preset.name);
                    setIcon(preset.icon);
                    setColor(preset.color);
                  }}
                  className={`chip ${selected ? 'chip-active' : 'chip-default'}`}
                >
                  {preset.label !== 'Custom' && <span aria-hidden="true">{preset.icon}</span>}
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <form className="liquid-glass glass-card form-card" action={action}>
        {space && <input type="hidden" name="id" value={space.id} />}

        {isPersonal ? (
          <>
            <div className="banner" style={{ padding: 0 }}>
              <LockKeyhole size={20} aria-hidden="true" />
              <div>
                <strong>Personal Space identity is locked</strong>
                <p>The name and lock icon cannot be changed, and no member can ever be added here.</p>
              </div>
            </div>
            <input type="hidden" name="name" value="Personal Space" />
            <input type="hidden" name="icon" value="🔒" />
          </>
        ) : (
          <>
            <label className="field">
              <span>Space name</span>
              <input
                name="name"
                maxLength={40}
                required
                placeholder="e.g. Home, Family, Office, Trip"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </label>

            <fieldset>
              <legend>Icon</legend>
              <div className="icon-grid">
                {ICONS.map(item => (
                  <label key={item} className="icon-option">
                    <input
                      type="radio"
                      name="icon"
                      value={item}
                      checked={icon === item}
                      onChange={() => setIcon(item)}
                    />
                    <span>{item}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}

        <fieldset>
          <legend>Space accent colour</legend>
          <div className="icon-grid" style={{ gap: 10 }}>
            {COLORS.map(c => {
              const meta = COLOR_META[c];
              return (
                <label key={c} className="swatch-option" title={meta?.label || c}>
                  <input
                    type="radio"
                    name="color"
                    value={c}
                    checked={color === c}
                    onChange={() => setColor(c)}
                  />
                  <span
                    className="swatch-dot"
                    style={{ background: meta?.swatch || c }}
                    aria-hidden="true"
                  />
                  <span className="sr-only">{meta?.label || c}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="field-row">
          <label className="field">
            <span>Default currency</span>
            <select name="currency" value={currency} onChange={e => setCurrency(e.target.value)}>
              {CURRENCIES.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Monthly budget (optional)</span>
            <input
              type="text"
              name="budget"
              inputMode="decimal"
              placeholder="0 = no budget"
              className="mono"
              value={budget}
              onChange={e => setBudget(e.target.value)}
            />
          </label>
        </div>

        {state.error && (
          <p className="error-box" role="alert">
            {state.error}
          </p>
        )}

        <div className="form-actions">
          <Link href={backHref} className="btn btn-secondary">
            Cancel
          </Link>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? 'Saving…' : space ? 'Save changes' : 'Create space'}
          </button>
        </div>
      </form>

      {space && !isPersonal && (
        <div className="liquid-glass glass-card compact muted small">
          Space archiving, deletion, Google Drive folder sync and member rules will be added in later slices once safe lifecycle rules are verified.
        </div>
      )}
    </section>
  );
}
