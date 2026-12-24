/** The names of a new notebook: its dated title, its file, the folder of the notes without a project. */
import { safeFileBase } from './file-names.mjs';

/** The Notebooks space keeps its notebooks under one folder; the folder name is not shown. */
export const NOTEBOOK_SPACE_FOLDER = 'Carnets/';
export const notebookSpaceDisplayPath = value => String(value || '').startsWith(NOTEBOOK_SPACE_FOLDER) ? String(value).slice(NOTEBOOK_SPACE_FOLDER.length) : String(value || '');

/** New notebook asks nothing: a fresh file name and a dated title. Online only in v1. */
export function newSpaceNotebook(date = new Date()) {
  const id = crypto.randomUUID(), pad = value => String(value).padStart(2, '0');
  const title = `Note · ${date.getDate()} ${date.toLocaleString('en-GB', { month: 'short' })}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  return { id, path: NOTEBOOK_SPACE_FOLDER + id + '.crnb', title };
}
export const notebookFileName = title => safeFileBase(title, 'Notebook') + '.crnb';
