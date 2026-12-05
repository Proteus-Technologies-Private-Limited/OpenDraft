import type { ReactNode } from 'react';
import MenuBar from './MenuBar';

/** A project screen: File, Help and the account in a bar above the page. */
export default function ProjectScreen({ children }: { children: ReactNode }) {
  return (
    <div className="project-screen">
      <MenuBar editor={null} screen="projects" />
      {children}
    </div>
  );
}
