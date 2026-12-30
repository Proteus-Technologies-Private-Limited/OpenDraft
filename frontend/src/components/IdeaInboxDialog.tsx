/** Tools → Idea Inbox…: the project's inbox over the open script, with its writers' room notes on a second tab. */
import React, { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import IdeaInbox from './IdeaInbox';
import { ModalOverlay } from './ModalOverlay';
import RoomNotes from './RoomNotes';
import { StoryPanelTabs } from './StoryPanelParts';

const IdeaInboxDialog: React.FC<{
  editor: Editor;
  projectId: string;
  scriptId: string | null;
  onClose: () => void;
}> = ({ editor, projectId, scriptId, onClose }) => {
  const { t } = useTranslation(['story', 'common', 'projects']);
  const [tab, setTab] = useState<'ideas' | 'room'>('ideas');
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box idea-inbox-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="idea-inbox-title">
        <div className="dialog-header" id="idea-inbox-title">{t('ideas.title')}</div>
        <StoryPanelTabs value={tab} onChange={setTab} label={t('ideas.title')}
          tabs={[{ id: 'ideas', label: t('projects:view.tab.ideas') }, { id: 'room', label: t('projects:view.tab.room') }]} />
        <div className="dialog-body">
          {tab === 'ideas'
            ? <IdeaInbox projectId={projectId} editor={editor} scriptId={scriptId} />
            : <RoomNotes projectId={projectId} editor={editor} scriptId={scriptId} />}
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default IdeaInboxDialog;
