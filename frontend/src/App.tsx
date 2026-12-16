import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from 'react';
import ExternalSaveReview from './components/ExternalSaveReview';
import { Routes, Route, useLocation } from 'react-router-dom';
import ScreenplayEditor from './components/ScreenplayEditor';
import { resolveToolFromSearch } from './components/tools/toolRoutes';
const ScreenplayToolsPage = lazy(() => import('./components/ScreenplayToolsPage'));
import TreatmentEditor from './components/TreatmentEditor';
import ProjectList from './components/ProjectList';
import ProjectView from './components/ProjectView';
import SettingsPage from './components/SettingsPage';
import Toast from './components/Toast';
import DemoBanner from './components/DemoBanner';
import UpdateBanner from './components/UpdateBanner';
import AuthGate from './components/AuthGate';
import AuthBootstrap from './components/AuthBootstrap';
import StorageFallbackDialog from './components/StorageFallbackDialog';
import SaveErrorDialog from './components/SaveErrorDialog';
import OneDriveWarningDialog from './components/OneDriveWarningDialog';
import LinkedFileSync from './components/LinkedFileSync';
import PdfImportPreviewHost from './components/PdfImportPreview';
import VerifyEmailRoute from './components/VerifyEmailRoute';
import ResetPasswordRoute from './components/ResetPasswordRoute';
import ReaderPage from './components/ReaderPage';
import { pluginRegistry } from './plugins/registry';
import { installFileDropGuard } from './utils/fileDropGuard';
import { considerReviewOnProjects } from './services/storeReview';
import { isEditorScreen, isProjectsScreen } from './utils/reviewScreens';
// Registers the core add-ons (off until the writer turns them on). Imported
// here rather than in main.tsx so a host app that reuses this App gets them
// too.
import './addons';
import './styles/screenplay.css';
import './styles/avScript.css';
import './styles/tableRead.css';
import { SyncIssuesPanel } from './components/SyncIssues';
import BeatPictureUploads from './components/BeatPictureUploads';

function App() {
  useSyncExternalStore(pluginRegistry.subscribe, pluginRegistry.getRevision, pluginRegistry.getRevision);
  const pluginRoutes = pluginRegistry.getRoutes();
  const { pathname, search } = useLocation();
  const toolParam = pathname === '/' ? resolveToolFromSearch(search) : null;
  const rootElement = toolParam
    ? <Suspense fallback={null}><ScreenplayToolsPage initialMode={toolParam} /></Suspense>
    : <ScreenplayEditor />;
  const wasInEditor = useRef(false);

  // On every screen, a file dropped outside a drop target must not make the
  // web view navigate to it (and lose the app). See utils/fileDropGuard.
  useEffect(() => installFileDropGuard(window), []);
  useEffect(() => {
    if (wasInEditor.current && isProjectsScreen(pathname)) {
      considerReviewOnProjects(() => isProjectsScreen(window.location.pathname));
    }
    wasInEditor.current = isEditorScreen(pathname);
  }, [pathname]);

  // Plugins can swap built-in route components without
  // forking this file. Each lookup returns the registered override or
  // falls back to the core component.
  const ProjectViewC =
    pluginRegistry.getRouteOverride('/project/:projectId') ?? ProjectView;
  const ProjectListC =
    pluginRegistry.getRouteOverride('/projects') ?? ProjectList;
  const SettingsPageC =
    pluginRegistry.getRouteOverride('/settings') ?? SettingsPage;

  return (
    <>
      <DemoBanner />
      <UpdateBanner />
      <Routes>
        <Route path="/" element={rootElement} />
        <Route path="/verify" element={<VerifyEmailRoute />} />
        <Route path="/reset-password" element={<ResetPasswordRoute />} />
        <Route path="/read/:token" element={<ReaderPage />} />
        <Route path="/projects" element={<ProjectListC />} />
        <Route path="/project/:projectId" element={<ProjectViewC />} />
        <Route path="/project/:projectId/edit/:scriptId" element={<ScreenplayEditor />} />
        <Route path="/project/:projectId/treatment/:scriptId" element={<TreatmentEditor />} />
        <Route path="/project/:projectId/history/:scriptId/:commitHash" element={<ScreenplayEditor />} />
        <Route path="/collab/:collabToken" element={<ScreenplayEditor />} />
        <Route path="/convert" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="convert" /></Suspense>} />
        <Route path="/script-timer" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="timer" /></Suspense>} />
        <Route path="/compare" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="compare" /></Suspense>} />
        <Route path="/watermark" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="watermark" /></Suspense>} />
        <Route path="/sides" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="sides" /></Suspense>} />
        <Route path="/reports" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="reports" /></Suspense>} />
        <Route path="/character-names" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="character-names" /></Suspense>} />
        <Route path="/tools" element={<Suspense fallback={null}><ScreenplayToolsPage initialMode="convert" /></Suspense>} />
        <Route path="/settings" element={<SettingsPageC />} />
        {pluginRoutes.map((r) => (
          <Route key={r.path} path={r.path} element={<r.component />} />
        ))}
      </Routes>
      <ExternalSaveReview />
      <Toast />
      <AuthGate />
      <AuthBootstrap />
      <StorageFallbackDialog />
      <SaveErrorDialog />
      <OneDriveWarningDialog />
      <LinkedFileSync />
      <PdfImportPreviewHost />
      <SyncIssuesPanel />
      <BeatPictureUploads />
    </>
  );
}

export default App;
