export default function SpaceLoading() {
  return (
    <div
      style={{
        minHeight: '60dvh',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        padding: '20px 16px 100px',
        maxWidth: '900px',
        margin: '0 auto',
      }}
      aria-live="polite"
      aria-busy="true"
    >
      <div
        className="liquid-glass"
        style={{ height: '72px', borderRadius: '20px', opacity: 0.6 }}
      />
      <div
        className="liquid-glass"
        style={{ height: '140px', borderRadius: '20px', opacity: 0.45 }}
      />
      <div
        className="liquid-glass"
        style={{ height: '110px', borderRadius: '20px', opacity: 0.35 }}
      />
    </div>
  );
}
