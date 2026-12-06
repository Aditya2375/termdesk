// Saves the desk in this browser only. Nothing leaves the device unless the visitor
// turns on the assistant and picks a model provider.
import { DeskCore } from "./desk-core.js";

export const STORAGE_KEY = "termdesk.v1";

export class DeskStore {
  /** Load the saved desk from a Storage-like object, or start a blank one. */
  static load(storage) {
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      if (raw) {
        const desk = DeskCore.restore(raw);
        if (desk) {
          return desk;
        }
      }
    } catch {
      // A blocked or full storage still leaves the desk usable for this visit.
    }
    return DeskCore.blank();
  }

  /** The saved desk, or null when nothing valid is saved (never a blank desk). */
  static peek(storage) {
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      return raw ? DeskCore.restore(raw) : null;
    } catch {
      return null;
    }
  }

  /** Save the desk. Returns false when the browser refuses. */
  static save(storage, desk) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(desk));
      return true;
    } catch {
      return false;
    }
  }

  static clear(storage) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Nothing to do.
    }
  }
}
