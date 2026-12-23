export default function RootLoading() {
  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: '24px',
        background: '#050506',
        color: '#B9C0CA',
      }}
      aria-live="polite"
      aria-busy="true"
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px' }}>
        <div
          style={{
            width: '32px',
            height: '32px',
            borderRadius: '50%',
            border: '2px solid rgba(185, 192, 202, 0.18)',
            borderTopColor: '#F2F4F7',
            animation: 'spin 0.7s linear infinite',
          }}
        />
        <span style={{ fontSize: '13px', letterSpacing: '0.04em' }}>Loading Spaces…</span>
      </div>
    </div>
  );
}
