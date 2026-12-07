import type { ReactNode } from 'react';
import MenuBar from './MenuBar';
import type { MenuItem, MenuSection } from './MenuBar';

/**
 * A project screen: File, Help and the account in a bar above the page.
 * `fileItems` go at the end of File, for commands that belong to this screen;
 * `importItems` at the end of File › Import; `extraMenus` after File, such as
 * an open project's Project menu.
 */
export default function ProjectScreen({ children, fileItems, importItems, extraMenus }: {
  children: ReactNode;
  fileItems?: MenuItem[];
  importItems?: MenuItem[];
  extraMenus?: MenuSection[];
}) {
  return (
    <div className="project-screen">
      <MenuBar editor={null} screen="projects" fileItems={fileItems} importItems={importItems} extraMenus={extraMenus} />
      {children}
    </div>
  );
}
