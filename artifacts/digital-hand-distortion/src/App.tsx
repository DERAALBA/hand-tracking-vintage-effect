import { useCallback, useState } from 'react';
import { Camera } from './components/Camera';
import { StartScreen } from './components/StartScreen';

function App() {
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const begin = useCallback(() => {
    setError(null);
    setBusy(true);
    setStarted(true);
  }, []);

  const cameraError = useCallback((message: string) => {
    setStarted(false);
    setBusy(false);
    setError(message);
  }, []);

  if (!started) return <StartScreen onStart={begin} busy={busy} error={error} />;
  return <Camera onError={cameraError} />;
}

export default App;