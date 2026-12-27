import { FileUtils, PluginManager } from 'sn-plugin-lib';

// Plugins cannot write text files without native code, so the one setting is an
// empty folder in the plugin's own directory: there when left-handed.
const FOLDER = 'left-handed';

export const settings = { leftHanded: false };
const listeners = new Set();
let changed = false;

export function onSettingsChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function folder() {
  const base = await PluginManager.getPluginDirPath();
  if (!base) {
    throw new Error('no plugin directory');
  }
  return `${base}/${FOLDER}`;
}

function set(leftHanded) {
  settings.leftHanded = leftHanded;
  listeners.forEach(listener => listener());
}

export async function loadSettings() {
  const saved = await FileUtils.exists(await folder());
  if (!changed) {
    set(saved);
  }
}

// Applies at once. Returns whether it was also saved for the next start.
export async function setLeftHanded(leftHanded) {
  changed = true;
  set(leftHanded);
  try {
    const path = await folder();
    if (leftHanded) {
      await FileUtils.makeDir(path);
    } else {
      await FileUtils.deleteDir(path);
    }
    return (await FileUtils.exists(path)) === leftHanded;
  } catch {
    return false;
  }
}
