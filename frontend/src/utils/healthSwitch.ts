/** A group of Script Health checks the writer turns on or off on this device; `byDefault` until then. */
export function healthSwitch(key: string, byDefault = true) {
  return {
    isOn(): boolean {
      try {
        const chosen = localStorage.getItem(key);
        return chosen === null ? byDefault : chosen !== 'off';
      } catch {
        return byDefault;
      }
    },
    set(on: boolean): void {
      try {
        if (on === byDefault) localStorage.removeItem(key);
        else localStorage.setItem(key, on ? 'on' : 'off');
      } catch {
        // Private mode: the choice lasts until the dialog closes.
      }
    },
  };
}
