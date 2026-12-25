/** A group of Script Health checks the writer can turn off on this device; on until then. */
export function healthSwitch(key: string) {
  return {
    isOn(): boolean {
      try {
        return localStorage.getItem(key) !== 'off';
      } catch {
        return true;
      }
    },
    set(on: boolean): void {
      try {
        if (on) localStorage.removeItem(key);
        else localStorage.setItem(key, 'off');
      } catch {
        // Private mode: the choice lasts until the dialog closes.
      }
    },
  };
}
