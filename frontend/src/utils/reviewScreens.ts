import { matchPath } from 'react-router-dom';

/** The screens that list projects and scripts, where a rating request may follow a writing session. */
export function isProjectsScreen(path: string): boolean {
  return !!(matchPath('/projects', path) || matchPath('/project/:projectId', path));
}

/** The screens where the screenplay editor is open. */
export function isEditorScreen(path: string): boolean {
  return path === '/'
    || !!(matchPath('/project/:projectId/edit/:scriptId', path) || matchPath('/collab/:collabToken', path));
}
