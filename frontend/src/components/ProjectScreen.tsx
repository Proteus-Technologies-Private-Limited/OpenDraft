import type { ReactNode } from 'react';
import MenuBar from './MenuBar';
import type { MenuItem } from './MenuBar';

/**
 * A project screen: File, Help and the account in a bar above the page.
 * `fileItems` go at the end of File, for commands that belong to this screen.
 */
export default function ProjectScreen({ children, fileItems }: { children: ReactNode; fileItems?: MenuItem[] }) {
  return (
    <div className="project-screen">
      <MenuBar editor={null} screen="projects" fileItems={fileItems} />
      {children}
    </div>
  );
}
