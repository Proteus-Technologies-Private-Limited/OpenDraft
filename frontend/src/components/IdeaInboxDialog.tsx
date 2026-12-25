/** Tools → Idea Inbox…: the project's inbox over the open script. */
import React from 'react';
import type { Editor } from '@tiptap/react';
import { useTranslation } from 'react-i18next';
import IdeaInbox from './IdeaInbox';
import { ModalOverlay } from './ModalOverlay';

const IdeaInboxDialog: React.FC<{
  editor: Editor;
  projectId: string;
  scriptId: string | null;
  onClose: () => void;
}> = ({ editor, projectId, scriptId, onClose }) => {
  const { t } = useTranslation(['story', 'common']);
  return (
    <ModalOverlay className="dialog-overlay" onClick={onClose}>
      <div className="dialog-box idea-inbox-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="idea-inbox-title">
        <div className="dialog-header" id="idea-inbox-title">{t('ideas.title')}</div>
        <div className="dialog-body">
          <IdeaInbox projectId={projectId} editor={editor} scriptId={scriptId} />
        </div>
        <div className="dialog-actions">
          <button onClick={onClose}>{t('common:close')}</button>
        </div>
      </div>
    </ModalOverlay>
  );
};

export default IdeaInboxDialog;
