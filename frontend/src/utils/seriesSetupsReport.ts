/**
 * Setups and Payoffs across a series: every setup with where it is planted and
 * where it pays off, in the project's order, then the payoffs with no setup.
 */
import type { ReportTable } from '../plugins/registry';
import { noteAnchors } from './noteAnchors';
import { collectReportScript, sceneAtNode } from './scriptReports';
import { episodeLabels, type Episode, type UnreadEpisode } from './seriesReports';
import { findOutsideSetup, savedStoryNotes, storyLinkLabel, storyLinks, type StoryLinkNote, type StoryScript } from './setupPayoff';
import { t } from '../i18n';

interface Placed {
  note: StoryLinkNote;
  script: number;
  /** Top-level node its text is in; null when its text is gone. */
  at: number | null;
}

/** `unread` episodes could not be read, so a link that may end in one is not known rather than missing. */
export function seriesSetupsReport(episodes: Episode[], unread: readonly UnreadEpisode[] = []): ReportTable {
  const labels = episodeLabels(episodes.map((e) => e.title));
  const read = episodes.map((e) => ({
    notes: savedStoryNotes(e.doc as Record<string, unknown>),
    anchors: noteAnchors(e.doc),
    scenes: collectReportScript(e.doc, e.timing).scenes,
  }));
  const scripts = [
    ...episodes.map((e, i): StoryScript => ({ id: e.id ?? `#${i}`, title: e.title, notes: read[i].notes })),
    ...unread.map((e): StoryScript => ({ ...e, notes: null })),
  ];
  const place = (note: StoryLinkNote, script: number): Placed => ({ note, script, at: read[script].anchors.get(note.id)?.nodeIndex ?? null });
  // A note whose text is gone goes after those that have a place.
  const inOrder = (a: Placed, b: Placed) => a.script - b.script || (a.at ?? Infinity) - (b.at ?? Infinity) || 0;

  const payoffsOf = new Map<StoryLinkNote, Placed[]>();
  const orphans: Placed[] = [];
  const notKnown = new Set<StoryLinkNote>();
  read.forEach(({ notes }, script) => {
    const links = storyLinks(notes);
    for (const setup of links.setups) {
      const own = (links.payoffsOf.get(setup.id) ?? []).map((n) => place(n, script));
      payoffsOf.set(setup, [...own, ...(payoffsOf.get(setup) ?? [])]);
    }
    orphans.push(...links.orphanPayoffs.map((n) => place(n, script)));
    for (const payoff of notes.filter((n) => links.setupElsewhere.has(n.id))) {
      const found = findOutsideSetup(payoff, script, scripts, false);
      if (typeof found === 'string') {
        orphans.push(place(payoff, script));
        if (found === 'unknown') notKnown.add(payoff);
      } else payoffsOf.set(found.note, [...(payoffsOf.get(found.note) ?? []), place(payoff, script)]);
    }
  });

  const cells = (p: Placed) => [
    storyLinkLabel(p.note), labels[p.script], p.at === null ? '' : sceneAtNode(read[p.script].scenes, p.at)?.number ?? '',
  ];
  const setups = read.flatMap(({ notes }, script) => notes.filter((n) => n.storyRole === 'setup').map((n) => place(n, script))).sort(inOrder);
  let across = 0;
  let unpaid = 0;
  const rows = setups.flatMap((setup) => {
    const payoffs = (payoffsOf.get(setup.note) ?? []).sort(inOrder);
    if (!payoffs.length) {
      // One of the unread episodes may pay it off.
      if (unread.length) return [[...cells(setup), '', '', '', t('projects:seriesReports.setups.payoffNotKnown')]];
      unpaid++;
      return [[...cells(setup), '', '', '', t('projects:seriesReports.setups.unpaid')]];
    }
    return payoffs.map((payoff) => {
      if (payoff.script !== setup.script) across++;
      const early = payoff.script < setup.script
        || (payoff.script === setup.script && payoff.at !== null && setup.at !== null && payoff.at < setup.at);
      return [...cells(setup), ...cells(payoff), early ? t('projects:seriesReports.setups.early') : ''];
    });
  });
  const orphanStatus = (note: StoryLinkNote) => (notKnown.has(note)
    ? t('projects:seriesReports.setups.setupNotKnown', { script: note.setupScript || t('collab:notes.storyLinkUntitled') })
    : t('projects:seriesReports.setups.noSetup'));
  rows.push(...orphans.sort(inOrder).map((payoff) => ['', '', '', ...cells(payoff), orphanStatus(payoff.note)]));

  const setupColumn = t('projects:seriesReports.setups.setup');
  const payoffColumn = t('projects:seriesReports.setups.payoff');
  const episodeColumn = t('projects:seriesReports.columns.episode');
  const sceneColumn = t('messages:reports.notes.columns.scene');
  return {
    title: t('projects:seriesReports.setups.label'),
    summary: t('projects:seriesReports.setups.summary', { setups: setups.length, unpaid, across }),
    columns: [
      setupColumn, `${setupColumn} · ${episodeColumn}`, `${setupColumn} · ${sceneColumn}`,
      payoffColumn, `${payoffColumn} · ${episodeColumn}`, `${payoffColumn} · ${sceneColumn}`,
      t('messages:reports.notes.columns.status'),
    ],
    rows,
  };
}
