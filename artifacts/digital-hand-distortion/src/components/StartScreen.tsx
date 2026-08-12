type StartScreenProps = { onStart: () => void; busy: boolean; error: string | null };

export function StartScreen({ onStart, busy, error }: StartScreenProps) {
  return (
    <main className="start-shell" aria-label="Digital Distortion">
      <div className="start-content">
        <h1 className="start-title">DIGITAL DISTORTION</h1>
        <button className="start-button" type="button" onClick={onStart} disabled={busy}>
          {busy ? 'INITIALIZING' : 'START CAMERA'}
        </button>
      </div>
      {error ? <p className="start-error">{error}</p> : null}
    </main>
  );
}