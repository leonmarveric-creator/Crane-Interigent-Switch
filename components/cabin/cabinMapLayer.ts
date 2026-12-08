type MapMode = "photo" | "dark";

/** Keep the invisible guest map out of memory on phones until the guest trip starts. */
export function createCabinMapLayer<T>(options: {
  phone: boolean;
  mode: MapMode;
  add: (mode: MapMode) => T;
  remove: (layer: T) => void;
}) {
  let mode = options.mode;
  let active = !options.phone;
  let layer: T | null = active ? options.add(mode) : null;
  return {
    setMode(next: MapMode) {
      if (mode === next && layer !== null) return;
      mode = next;
      if (layer !== null) { options.remove(layer); layer = null; }
      if (active) layer = options.add(mode);
    },
    start() {
      active = true;
      if (layer === null) layer = options.add(mode);
    },
    stop() {
      if (!options.phone) return;
      active = false;
      if (layer !== null) { options.remove(layer); layer = null; }
    },
  };
}
