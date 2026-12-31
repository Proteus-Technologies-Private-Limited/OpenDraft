/**
 * Curated sample screenplays for instant 1-click exploration in the web demo,
 * Welcome dialog, and free web tools (/convert, /script-timer).
 *
 * Each sample includes a laid-out title page, formatted body nodes, beat-board
 * index cards, and character profiles so Scene Navigator, Beat Board,
 * Script Statistics, and Table Read are populated immediately on load.
 */
import type { JSONContent } from '@tiptap/react';
import type { BeatColumn, BeatInfo, CharacterProfile } from '../stores/editorStore';
import { DEFAULT_PAGE_LAYOUT, DEFAULT_TAG_CATEGORIES, useEditorStore } from '../stores/editorStore';
import { spellChecker } from '../editor/spellchecker';
import { useFormattingTemplateStore } from '../stores/formattingTemplateStore';
import { usePluginDataStore } from '../stores/pluginDataStore';
import { STAGE_PLAY_ID } from '../stores/templates/stagePlayTemplate';
import { MULTICAM_SITCOM_ID } from '../stores/templates/multicamSitcomTemplate';
import { buildTitlePageBlocks, type TitlePageFields } from './titlePageBlocks';
import { DEFAULT_SCRIPT_PROFILE } from './scriptProfile';

export type SampleScriptId = 'thriller' | 'short-film' | 'tv-pilot' | 'stage-play';

export interface SampleScript {
  id: SampleScriptId;
  /** Default document title stored when opened in the editor. */
  title: string;
  /** Optional formatting template ID (null = standard screenplay). */
  templateId: string | null;
  doc: JSONContent;
  characterProfiles: CharacterProfile[];
  beatColumns: BeatColumn[];
  beats: BeatInfo[];
}

function makeProfile(
  name: string,
  color: string,
  role: string,
  gender: string,
  age: string,
  description: string,
): CharacterProfile {
  return {
    name,
    color,
    highlighted: false,
    role,
    gender,
    age,
    description,
    backstory: '',
    arc: '',
    speechPattern: '',
    vocabulary: '',
    verbalTics: '',
    sampleDialogue: '',
    images: [],
  };
}

function withTitlePage(fields: TitlePageFields, body: JSONContent[]): JSONContent {
  return {
    type: 'doc',
    content: [
      ...(buildTitlePageBlocks(fields) as JSONContent[]),
      ...body,
    ],
  };
}

// i18n-ignore-start: sample screenplay text is document content, not interface
const THRILLER_SAMPLE: SampleScript = {
  id: 'thriller',
  title: 'Nightfall',
  templateId: null,
  doc: withTitlePage(
    {
      tpTitle: 'NIGHTFALL',
      tpCredit: 'Written by',
      tpWrittenBy: 'OpenDraft Sample Library',
      tpDraft: 'Sample Draft',
      tpDraftDate: 'Thriller Excerpt',
    },
    [
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. COFFEE SHOP - DAY' }] },
      { type: 'action', content: [{ type: 'text', text: 'A busy coffee shop in downtown Los Angeles. Patrons sit at small tables, laptops open, headphones on. The hiss of the espresso machine punctuates the low murmur of conversation. A BARISTA calls out orders while steam curls from ceramic cups.' }] },
      { type: 'action', content: [{ type: 'text', text: 'SARAH CHEN (30s, sharp eyes, worn leather jacket) sits alone at a corner table, nursing a cold coffee. She stares at her phone, waiting. Her leg bounces under the table — the only outward sign of the tension coiled inside her.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(under her breath)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Come on... pick up.' }] },
      { type: 'action', content: [{ type: 'text', text: 'The door SWINGS open. MARCUS WEBB (40s, rumpled suit, easy smile that hides something harder) enters, shaking rain off his umbrella. He spots Sarah and heads her way, weaving between tables with practiced ease.' }] },
      { type: 'character', content: [{ type: 'text', text: 'MARCUS' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'You know, most people just text when they want to meet.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "Most people aren't being followed." }] },
      { type: 'action', content: [{ type: 'text', text: "Marcus's smile fades. He sits down across from her, leaning in close. The ambient noise of the coffee shop seems to recede, leaving them in their own bubble of urgency." }] },
      { type: 'character', content: [{ type: 'text', text: 'MARCUS' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(low)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Tell me everything. From the beginning.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "Three weeks ago I found a file on Reeves' server. Something called NIGHTFALL. It had names, dates, bank accounts — everything. The next day, my access was revoked and someone broke into my apartment." }] },
      { type: 'character', content: [{ type: 'text', text: 'MARCUS' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Did you make a copy?' }] },
      { type: 'action', content: [{ type: 'text', text: 'Sarah reaches into her jacket and slides a USB drive across the table. Marcus stares at it like it might explode.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "That's the only copy. Guard it with your life. I mean that literally." }] },
      { type: 'transition', content: [{ type: 'text', text: 'CUT TO:' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'EXT. CITY STREET - NIGHT' }] },
      { type: 'action', content: [{ type: 'text', text: 'Rain slicks the pavement, reflecting neon signs in shattered patterns. Sarah walks quickly, collar up, glancing over her shoulder every few steps. The city feels hostile — every shadow a threat, every passing car a potential tail.' }] },
      { type: 'action', content: [{ type: 'text', text: 'She turns down an alley. Stops. Listens. Nothing but the patter of rain on dumpsters and the distant wail of a siren. She exhales, allows herself a moment of relief.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Then: FOOTSTEPS. Behind her. Measured. Deliberate.' }] },
      { type: 'action', content: [{ type: 'text', text: "Sarah doesn't run. She turns slowly, hands loose at her sides, ready." }] },
      { type: 'action', content: [{ type: 'text', text: 'A FIGURE emerges from the shadows. Tall, broad-shouldered, face hidden under a dark hood. He stops ten feet away.' }] },
      { type: 'character', content: [{ type: 'text', text: 'HOODED FIGURE' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'You should have left it alone, Sarah.' }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "I tried. Your boss wouldn't let me." }] },
      { type: 'action', content: [{ type: 'text', text: 'The figure takes a step forward. Sarah holds her ground. Rain streams down her face, but her eyes are steady, defiant.' }] },
      { type: 'character', content: [{ type: 'text', text: 'HOODED FIGURE' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "Give me the drive and you walk away. That's the deal. Only deal you're going to get." }] },
      { type: 'character', content: [{ type: 'text', text: 'SARAH' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(smiling)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: "I don't have it anymore." }] },
      { type: 'action', content: [{ type: 'text', text: "The figure's posture shifts. Anger, barely contained." }] },
      { type: 'character', content: [{ type: 'text', text: 'HOODED FIGURE' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Then we have a problem.' }] },
      { type: 'transition', content: [{ type: 'text', text: 'SMASH CUT TO:' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: "INT. MARCUS' APARTMENT - NIGHT" }] },
      { type: 'action', content: [{ type: 'text', text: 'A small, cluttered studio. Stacks of newspapers, half-eaten takeout containers, a wall covered in pinned photos and red string. Marcus sits at his desk, the USB drive plugged into his laptop.' }] },
      { type: 'action', content: [{ type: 'text', text: 'His eyes widen as he scrolls through the files. Page after page of financial records, offshore accounts, wire transfers. Names he recognizes — senators, CEOs, a Supreme Court justice.' }] },
      { type: 'character', content: [{ type: 'text', text: 'MARCUS' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(whispered)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Holy shit.' }] },
      { type: 'action', content: [{ type: 'text', text: 'His phone BUZZES. A text from an unknown number: "CHECK YOUR DOOR."' }] },
      { type: 'action', content: [{ type: 'text', text: 'Marcus freezes. Slowly turns toward his front door. Through the peephole: nothing but the empty hallway. But on his doormat — a manila envelope.' }] },
      { type: 'action', content: [{ type: 'text', text: 'He opens it with trembling hands. Inside: a single photograph of Sarah, taken from above, a red X drawn across her face.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Marcus grabs his phone, dials Sarah. It rings. And rings. And rings.' }] },
      { type: 'character', content: [{ type: 'text', text: 'MARCUS' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(into phone, desperate)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Pick up, Sarah. Pick up...' }] },
      { type: 'action', content: [{ type: 'text', text: 'No answer. Marcus stares at the photograph, then at the laptop screen full of secrets. He makes a decision.' }] },
      { type: 'action', content: [{ type: 'text', text: 'He copies the files to a second drive, tapes it under his desk drawer, grabs his coat and the original drive, and heads for the door.' }] },
      { type: 'transition', content: [{ type: 'text', text: 'CUT TO:' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'EXT. CITY STREET - CONTINUOUS' }] },
      { type: 'action', content: [{ type: 'text', text: 'Marcus bursts out of his building into the rain. He looks left, right — the street is deserted. He starts walking fast, then running.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Behind him, a black sedan pulls away from the curb. Its headlights stay off.' }] },
    ],
  ),
  characterProfiles: [
    makeProfile('SARAH', '#c455ce', 'Lead', 'Female', '30s', 'Whistleblower carrying the only copy of the Nightfall ledger.'),
    makeProfile('MARCUS', '#3b82f6', 'Lead', 'Male', '40s', 'Investigative journalist who knows too many names on the list.'),
    makeProfile('HOODED FIGURE', '#ef4444', 'Supporting', 'Male', 'Unknown', 'Enforcer sent to recover the drive before sunrise.'),
  ],
  beatColumns: [
    { id: 'col-act1', title: 'Act I — Setup', position: 0, width: 0 },
    { id: 'col-turn', title: 'Inciting Incident', position: 1, width: 0 },
    { id: 'col-chase', title: 'Escalation', position: 2, width: 0 },
  ],
  beats: [
    {
      id: 'beat-t1',
      title: 'The Handoff',
      description: 'Sarah passes the encrypted Nightfall USB drive to Marcus in a crowded downtown cafe.',
      columnId: 'col-act1',
      position: 0,
      color: '#c455ce',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
    {
      id: 'beat-t2',
      title: 'Alley Ambush',
      description: 'Sarah stalls the Hooded Figure in the rain, revealing she no longer has the drive.',
      columnId: 'col-turn',
      position: 0,
      color: '#ef4444',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
    {
      id: 'beat-t3',
      title: 'Red X on the Doormat',
      description: 'Marcus decrypts the names, finds Sarah’s photo outside his door, and goes on the run.',
      columnId: 'col-chase',
      position: 0,
      color: '#3b82f6',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
  ],
};

const SHORT_FILM_SAMPLE: SampleScript = {
  id: 'short-film',
  title: 'Last Train to Nowhere',
  templateId: null,
  doc: withTitlePage(
    {
      tpTitle: 'LAST TRAIN TO NOWHERE',
      tpCredit: 'Written by',
      tpWrittenBy: 'OpenDraft Sample Library',
      tpDraft: 'Short Film',
      tpDraftDate: '3-Minute Sci-Fi Drama',
    },
    [
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. SUBWAY PLATFORM - NIGHT' }] },
      { type: 'action', content: [{ type: 'text', text: 'Fluorescent tubes flicker above a tiled platform empty enough to echo. The digital arrival board reads: NEXT TRAIN — 00:00.' }] },
      { type: 'action', content: [{ type: 'text', text: 'MAYA (28), soaked coat, paper bag of groceries splitting at the seam, checks her watch. Dead at 11:59.' }] },
      { type: 'action', content: [{ type: 'text', text: 'A low rumble builds from the tunnel. Not a train rumble — a warm, harmonic hum, like cello strings held too long.' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. TRAIN CAR - CONTINUOUS' }] },
      { type: 'action', content: [{ type: 'text', text: 'Brass handrails. Velvet seats from 1954. No ads on the walls, only framed windows looking onto stars instead of tunnel concrete.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Maya steps aboard. The doors glide shut behind her without a chime. Only two others sit inside: an ELDERLY PASSENGER (70s) knitting quietly, and a CONDUCTOR (50s) checking a brass pocket watch.' }] },
      { type: 'character', content: [{ type: 'text', text: 'CONDUCTOR' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Ticket, please.' }] },
      { type: 'character', content: [{ type: 'text', text: 'MAYA' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'I only tapped a metro card at the turnstile. Where does this line go?' }] },
      { type: 'character', content: [{ type: 'text', text: 'CONDUCTOR' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(gentle)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Back to the night you wish you had stayed.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Maya laughs softly, thinking it is a midnight joke. Then she looks out the window. Passing below the tracks are rooftops from her childhood town — lit by amber streetlights long since replaced by LEDs.' }] },
      { type: 'character', content: [{ type: 'text', text: 'ELDERLY PASSENGER' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'You get one stop. Do not spend it arguing with the timetable.' }] },
      { type: 'character', content: [{ type: 'text', text: 'MAYA' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(barely audible)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'If I get off... can I come back?' }] },
      { type: 'character', content: [{ type: 'text', text: 'CONDUCTOR' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'The train only runs one way, miss. Choose your station.' }] },
      { type: 'action', content: [{ type: 'text', text: 'The brakes hiss. Beyond the frosted glass, a sunlit porch appears — the sound of a piano drifting from an open window.' }] },
      { type: 'action', content: [{ type: 'text', text: 'Maya sets her torn grocery bag on the velvet seat. She reaches for the brass handle.' }] },
      { type: 'transition', content: [{ type: 'text', text: 'FADE OUT.' }] },
    ],
  ),
  characterProfiles: [
    makeProfile('MAYA', '#8b5cf6', 'Lead', 'Female', '28', 'Exhausted night-shift nurse handed one impossible detour home.'),
    makeProfile('CONDUCTOR', '#10b981', 'Supporting', 'Male', '50s', 'Unbothered keeper of the midnight line.'),
    makeProfile('ELDERLY PASSENGER', '#f59e0b', 'Featured', 'Female', '70s', 'Already rode this train once before.'),
  ],
  beatColumns: [
    { id: 'col-sf1', title: 'Arrival', position: 0, width: 0 },
    { id: 'col-sf2', title: 'The Offer', position: 1, width: 0 },
    { id: 'col-sf3', title: 'The Choice', position: 2, width: 0 },
  ],
  beats: [
    {
      id: 'beat-sf1',
      title: '00:00 on the Platform',
      description: 'Maya misses the last regular train and boards an unscheduled vintage car.',
      columnId: 'col-sf1',
      position: 0,
      color: '#8b5cf6',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
    {
      id: 'beat-sf2',
      title: 'The Conductor’s Rule',
      description: 'She learns the train stops once — in a memory she left behind.',
      columnId: 'col-sf2',
      position: 0,
      color: '#10b981',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
    {
      id: 'beat-sf3',
      title: 'Porch Lights',
      description: 'Maya leaves her groceries behind and steps toward the sunlit porch.',
      columnId: 'col-sf3',
      position: 0,
      color: '#f59e0b',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
  ],
};

const TV_PILOT_SAMPLE: SampleScript = {
  id: 'tv-pilot',
  title: 'The Night Desk',
  templateId: MULTICAM_SITCOM_ID,
  doc: withTitlePage(
    {
      tpTitle: 'THE NIGHT DESK',
      tpCredit: 'Written by',
      tpWrittenBy: 'OpenDraft Sample Library',
      tpDraft: 'Pilot — Cold Open',
      tpDraftDate: 'Multi-Cam Sitcom',
    },
    [
      { type: 'newAct', content: [{ type: 'text', text: 'COLD OPEN' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'INT. CITY HOTEL LOBBY - NIGHT' }] },
      { type: 'customElement', attrs: { customTypeId: 'sceneCharacters', customLabel: 'Scene Characters' }, content: [{ type: 'text', text: '(DEVON, PRIYA, CHIEF REYES)' }] },
      { type: 'action', content: [{ type: 'text', text: '3:14 A.M. DEVON (30s) polishes a brass bell that does not need polishing. PRIYA (20s) balances a cold slice of pizza on top of a clipboard.' }] },
      { type: 'character', content: [{ type: 'text', text: 'PRIYA' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Fourteen minutes until the bakery across the street unlocks the back door. Stay strong.' }] },
      { type: 'character', content: [{ type: 'text', text: 'DEVON' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Nothing happens after three. The lobby is sacred. No check-ins, no emergencies, no—' }] },
      { type: 'action', content: [{ type: 'text', text: 'The revolving door SPINS violently. CHIEF REYES (50s, formal tuxedo, holding an actual live peacock under one arm) marches up to the desk.' }] },
      { type: 'dualDialogue', content: [
        {
          type: 'dualDialogueColumn',
          content: [
            { type: 'character', content: [{ type: 'text', text: 'DEVON' }] },
            { type: 'dialogue', content: [{ type: 'text', text: 'Absolutely not.' }] },
          ],
        },
        {
          type: 'dualDialogueColumn',
          content: [
            { type: 'character', content: [{ type: 'text', text: 'PRIYA' }] },
            { type: 'dialogue', content: [{ type: 'text', text: 'Is he a rewards member?' }] },
          ],
        },
      ] },
      { type: 'character', content: [{ type: 'text', text: 'CHIEF REYES' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'His name is Lord Featherington, he hates flash photography, and the mayor is ten minutes behind us. Give me your quietest suite.' }] },
      { type: 'character', content: [{ type: 'text', text: 'DEVON' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Sir, our pet policy stops at forty pounds and feathers are—' }] },
      { type: 'action', content: [{ type: 'text', text: 'The peacock SQUAWKS directly into the brass bell. Priya calmly hands Reyes a keycard.' }] },
      { type: 'character', content: [{ type: 'text', text: 'PRIYA' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Room 408. Extra towels, zero mirrors.' }] },
      { type: 'endOfAct', content: [{ type: 'text', text: 'END OF COLD OPEN' }] },
    ],
  ),
  characterProfiles: [
    makeProfile('DEVON', '#0ea5e9', 'Lead', 'Male', '30s', 'Night-shift manager clinging to a rulebook nobody else reads.'),
    makeProfile('PRIYA', '#ec4899', 'Lead', 'Female', '20s', 'Front desk pragmatist who has seen weirder things on Tuesdays.'),
    makeProfile('CHIEF REYES', '#f97316', 'Recurring', 'Male', '50s', 'City official with unexplained midnight logistics.'),
  ],
  beatColumns: [
    { id: 'col-tv1', title: 'Cold Open', position: 0, width: 0 },
    { id: 'col-tv2', title: 'Act One', position: 1, width: 0 },
  ],
  beats: [
    {
      id: 'beat-tv1',
      title: 'The Quietest Shift',
      description: 'Devon jinxes a peaceful 3 a.m. shift fourteen minutes before shift end.',
      columnId: 'col-tv1',
      position: 0,
      color: '#0ea5e9',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
    {
      id: 'beat-tv2',
      title: 'Lord Featherington Checks In',
      description: 'Chief Reyes arrives with a tuxedo and a bird, setting up the mayor’s morning press crisis.',
      columnId: 'col-tv2',
      position: 0,
      color: '#f97316',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
  ],
};

const STAGE_PLAY_SAMPLE: SampleScript = {
  id: 'stage-play',
  title: 'Two Chairs, One Umbrella',
  templateId: STAGE_PLAY_ID,
  doc: withTitlePage(
    {
      tpTitle: 'TWO CHAIRS, ONE UMBRELLA',
      tpCredit: 'A One-Act Play by',
      tpWrittenBy: 'OpenDraft Sample Library',
      tpDraft: 'Stage Play Sample',
    },
    [
      { type: 'newAct', content: [{ type: 'text', text: 'ACT I' }] },
      { type: 'sceneHeading', content: [{ type: 'text', text: 'SCENE 1' }] },
      { type: 'customElement', attrs: { customTypeId: 'stageDirection', customLabel: 'Stage Direction' }, content: [{ type: 'text', text: '(A wooden park bench downstage center. Rain sounds soft and steady. CLAIRE, 40s, sits on the left end under a bright yellow umbrella. ARTHUR, 40s, sits on the far right end, thoroughly soaked, holding an unopened letter.)' }] },
      { type: 'character', content: [{ type: 'text', text: 'CLAIRE' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'You have been holding that envelope for eleven minutes.' }] },
      { type: 'character', content: [{ type: 'text', text: 'ARTHUR' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Twelve. And the ink is starting to look theatrical.' }] },
      { type: 'character', content: [{ type: 'text', text: 'CLAIRE' }] },
      { type: 'parenthetical', content: [{ type: 'text', text: '(tilting the umbrella toward center)' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'If it is bad news, you might as well read it dry.' }] },
      { type: 'customElement', attrs: { customTypeId: 'stageDirection', customLabel: 'Stage Direction' }, content: [{ type: 'text', text: '(Arthur hesitates, then slides six inches closer. The warm pool of light tightens around the bench.)' }] },
      { type: 'character', content: [{ type: 'text', text: 'ARTHUR' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'They offered me the Edinburgh season. Six months, starting Monday.' }] },
      { type: 'character', content: [{ type: 'text', text: 'CLAIRE' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Then why do you look like you missed the bus?' }] },
      { type: 'character', content: [{ type: 'text', text: 'ARTHUR' }] },
      { type: 'dialogue', content: [{ type: 'text', text: 'Because I wrote a second ticket on the back of the letter before I even opened it.' }] },
      { type: 'customElement', attrs: { customTypeId: 'stageDirection', customLabel: 'Stage Direction' }, content: [{ type: 'text', text: '(A beat. Claire laughs, reaches out, and takes the envelope from his hand. Lights fade to black.)' }] },
    ],
  ),
  characterProfiles: [
    makeProfile('CLAIRE', '#eab308', 'Lead', 'Female', '40s', 'Set designer who hates goodbyes dressed up as small talk.'),
    makeProfile('ARTHUR', '#14b8a6', 'Lead', 'Male', '40s', 'Playwright terrified of asking for what he wants.'),
  ],
  beatColumns: [
    { id: 'col-sp1', title: 'Scene 1 — Park Bench', position: 0, width: 0 },
  ],
  beats: [
    {
      id: 'beat-sp1',
      title: 'Sharing the Umbrella',
      description: 'Two old friends finally admit why neither moved off the bench.',
      columnId: 'col-sp1',
      position: 0,
      color: '#eab308',
      imageUrl: '',
      cardWidth: 0,
      cardHeight: 0,
      x: 0,
      y: 0,
      imageHeight: 0,
    },
  ],
};
// i18n-ignore-end

export const SAMPLE_SCRIPTS: readonly SampleScript[] = [
  THRILLER_SAMPLE,
  SHORT_FILM_SAMPLE,
  TV_PILOT_SAMPLE,
  STAGE_PLAY_SAMPLE,
];

/** Resolve a sample ID from a URL query or picker; falls back to the thriller sample. */
export function getSampleScript(id: string | null | undefined): SampleScript {
  const normalized = (id ?? '').trim().toLowerCase();
  return SAMPLE_SCRIPTS.find((s) => s.id === normalized) ?? THRILLER_SAMPLE;
}

/** Whether a URL query string asks to open a sample script (`?sample=...`). */
export function resolveSampleParam(search: string): SampleScriptId | null {
  const raw = new URLSearchParams(search).get('sample');
  if (raw === null) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === 'false' || trimmed === '0') return null;
  return getSampleScript(trimmed).id;
}

/** Hydrate editor stores with a sample's metadata, template, characters, and beats. */
export function applySampleMetadataToStores(sample: SampleScript): void {
  spellChecker.beginDocument();
  useFormattingTemplateStore.getState().setActiveTemplateId(sample.templateId);
  const store = useEditorStore.getState();
  store.setDocumentTitle(sample.title);
  store.setImportedSource(null);
  store.setPageLayout(DEFAULT_PAGE_LAYOUT);
  store.setFontFamily('Courier Prime');
  store.setFontSize(12);
  store.setSceneNumbersVisible(false);
  store.setSceneNumbersLocked(false);
  store.setSceneLetters(false);
  store.setElementNumbersVisible(true);
  store.setSceneHeadingSpaceBefore(null);
  useEditorStore.setState({ sourceFidelity: null });
  store.setNotes([]);
  store.setGeneralNotes([]);
  store.setTags([]);
  store.setTagCategories([...DEFAULT_TAG_CATEGORIES]);
  store.setCharacterProfiles(sample.characterProfiles.map((p) => ({ ...p })));
  store.setCharacterRelationships([]);
  store.setPlotlines([]);
  store.setSavedSceneFilters([]);
  store.setShootingSchedule([]);
  store.setScheduleBaseline(null);
  store.setBudget(null);
  store.setShootLog(null);
  store.setMusicCueSheet(null);
  store.setPromptBook(null);
  store.setDistribution(null);
  store.setRights(null);
  store.setLineNotes(null);
  store.setSelfCheck([]);
  store.setProductionContacts([]);
  store.setHouseStyle(null);
  store.setSceneFieldSetup(null);
  store.setDismissedTagSuggestions([]);
  store.setDraftTree(null);
  store.setVisualBoards([]);
  store.setBeatArrangeMode('auto');
  store.setBeatColumns(sample.beatColumns.map((c) => ({ ...c })));
  store.setBeats(sample.beats.map((b) => ({ ...b })));
  store.setScenes([]);
  store.resetRevisionState();
  store.setScriptProfile(DEFAULT_SCRIPT_PROFILE);
  usePluginDataStore.getState().setAll({});
}
