import { useEffect, useState } from "react";
import { subscribeState, type Snapshot } from "./state";
export function useSnapshot() {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    let off: (() => void) | undefined;
    void subscribeState(setSnapshot)
      .then((stop) => {
        if (disposed) stop();
        else off = stop;
      })
      .catch((e) => setError(String(e)));
    return () => {
      disposed = true;
      off?.();
    };
  }, []);
  return { snapshot, error };
}
