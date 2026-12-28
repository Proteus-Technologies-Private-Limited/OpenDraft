/**
 * OpenDraft User Manual - Client-side Search Engine
 * Indexes all manual pages and provides instant search.
 */

(function () {
  'use strict';

  // Search index: each entry has page, title, section, text, url
  const searchIndex = [
    { page: 'Getting Started', title: 'Display and Fold Posture Diagnostics', section: 'Reporting a display or foldable layout problem', text: 'Help Diagnostics Copy Report display posture foldable segments crease hinge screen viewport keyboard geometry bug report snapshot', url: 'getting-started.html#display-diagnostics' },
    { page: 'Writing', title: 'Dictation and Voice Commands', section: 'Dictation', text: 'push-to-talk hold shortcut Settings Add-ons opt-in privacy Tools Dictation microphone speech to text local Whisper browser device speech recognition iOS Android new scene character Sarah literal commands review transcript insert', url: 'writing-screenplay.html#dictation' },
    { page: 'Script Statistics', title: 'Budget Top Sheet', section: 'Budget', text: 'Tools Analytics Budget Top Sheet production cost accounts above the line fringes contingency grand total rate shoot days cast locations tagged items currency export CSV PDF budget detail', url: 'script-statistics.html#budget' },
    { page: 'Script Statistics', title: 'Budget Tax Incentives', section: 'Budget', text: 'budget tax incentive credit rebate estimate qualifying lines net cost percentage limit cap', url: 'script-statistics.html#budget-incentives' },
    { page: 'Script Statistics', title: 'Budget Currencies', section: 'Budget', text: 'budget several currencies exchange rate convert foreign currency line', url: 'script-statistics.html#budget-currencies' },
    { page: 'Script Statistics', title: 'Rate List', section: 'Budget', text: 'budget rate list import CSV crew rates price list rental rate card spreadsheet daily weekly', url: 'script-statistics.html#budget-rates' },
    { page: 'Script Statistics', title: 'Budget Cash Flow and Comparison', section: 'Budget', text: 'budget cash flow weekly spending week prep post paid compare budgets difference checkpoint version fringes taxes payroll tax cutoff per line', url: 'script-statistics.html#budget-cash-flow' },
    { page: 'Projects', title: 'Series Budget and Episode Budgets', section: 'Series Reports', text: 'series budget episode budgets total per account season cost shared shoot days block shooting start from another episode copy budget currency', url: 'projects.html#series-budget' },
    { page: 'Writing', title: 'Names of characters and places', section: 'Dictation', text: 'Dictation character names place names misheard wrong name spelling Pronunciation Use what was heard on device private', url: 'writing-screenplay.html#dictation-names' },
    // Index / Home
    { page: 'Home', title: "What's New in v2.22.0", section: "What's New", text: 'Navigator panels side by side close one panel. Visual Boards own window another screen monitor pop out. AI Assistant LM Studio Ollama Failed to fetch connection server another computer network fixed.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Version 2.21.0.  More Script Formats Write Together With an Invite Code Drafts and Passes in One Script Story Timeline: Cause and Effect Outline Beside the Script Text Messages on Screen Table Read Acts on Parentheticals New OpenAI Voices for Table Read They cost more: Voices That Suit the Character Scheduling File for Movie Magic and Gorilla Budget Top Sheet Budget cash flow, comparison and fringes Episode Budgets and a Series Total Audiobook Narration Script Content and Sensitivity Notes Idea Inbox Notes Rounds Choose Which Formatting to Remove One Click to Highlight, One to Remove It Content Credentials Reader Feedback in Your Script Story Links Answer KDP’s AI Questions Hooks and Paywall for Vertical Series Suggested Tags Schedules for Bigger Shoots Department Breakdown Who Wrote How Much One Story Bible for the Whole Series Character Ages Names That Are Easy to Mix Up Cast Availability and Schedule Conflicts Read a Script Without Opening It Dictate Without the “Um”s Location Maps Hands-Free Dictation Scene Versions and Omitted Scenes Find Lines You Cut House Style Script Coverage Submission Packages for Plays and Books More for Books Captions, Dubbing and Audio Description Files Everyone Can Read Easier to See Midnight Theme and Dark PDFs Say Names the Right Way Dictation: Push-to-Talk and Script Names Revision Colours and Cover Sheet Writing Sprints, Stats and Authorship Planning Your Story Intimacy and Stunt Scenes Element and Text Reports Colour Several Index Cards at Once A Tidier Export Menu Fixes and Improvements Half-Hour Single-Cam Vertical Series Animation Musical Stage Play UK BBC Radio Drama Sitcom formats. End-to-end encrypted no account. New Draft New Pass. Flashback story order. Chicago 18 style sheet. Reader report coverage. Cover letter production resume query letter synopsis opening chapters. ONIX JSON-LD ISBN KDP IngramSpark Substack Royal Road large print. SDH closed captions dubbing dialogue list audio description TTML. Alt text tagged PDF screen reader. OpenDyslexic Atkinson Hyperlegible dyslexia low vision text cursor colour color large toolbar icons. Dark PDF page colors writing line. Push to talk. Revised pages only colored paper. Sprint breaks authorship record. Snowflake character interview worldbuilding. Older Safari 15 blank screen Script Health Shorten Script Remove Elements.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Version 2.20.0. Colour themes color theme Catppuccin Mocha Latte Dracula Gruvbox Nord Solarized custom theme make your own import export Customize Themes. Keyboard shortcuts remap change turn off reset swap clash import export custom shortcuts. Saved scene filters Save Filter Navigator. Manuscript novel short story prose format chapters word count title page publish book EPUB print PDF trim size. Formats print their own styling capitals bold alignment font Multi-Cam Stage Play Radio Comic AV. Dialogue beside the character name same line Indian-language Malayalam. Collapse scenes fold headings. Research pane split screen PDF image saved web page. Character Arcs Story Bible Visual Boards mind map mood board setup payoff page targets. Scene status custom scene fields POV your fields character. Reports Scene Status Representation First Appearances Bechdel Test. Act and sequence colours margin bands. Run Lines rehearse Teleprompter mirror highlight character lines actor copies sides. Shot list camera size angle movement lens setup time storyboard frame. Draft Style spec production draft length check SmartType PRE-LAP shots first pages excerpt draft target deadline. Tab parentheses parenthetical Focus Mode word count strip text only typing sounds. Scrivener import notes from marked-up PDF annotations OpenDocument ODT LibreOffice subtitles SRT WebVTT pitch document. Who Wrote What collaborator colours. Accessibility screen reader Where Am I Move button keyboard Increase Contrast Wider Text Spacing single-key shortcuts Language of Text. Beat Board photos project files compress upload sync. Long speech across pages MORE CONT\'D blank page gaps Navigator tabs sign-in email.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Batch import and export, presets, Dropbox and Google Drive links, project ZIP archives, series reports, rename across scripts, submissions tracker and packages, compare with file, filter find and replace, remove elements, shorten script, thesaurus, name ideas, symbols, change case, format preview, WriterDuet templates, Beat Board templates, outline export, stripboard, call sheets, day out of days, story days, shot list, breakdown sheets, word usage, repeated phrases, character presence and interactions, PDF bookmarks, storyboard frames and PDF, cast and crew contacts, smart quotes and dashes, plain text and web page export, print index cards, EPUB treatments, reader copies, web converter and timer, watermark and sides, account settings.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Linux AppImage opens without administrator privileges.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Scribe OCR photos images scanned PDF audio recording transcription Tesseract Whisper. Reader copies freeze draft live link expires paragraph feedback. Shooting schedule shoot days page eighths cast CSV. Paragraph history checkpoints silent cast. Rich Text Format RTF import. Shared projects Sync Issues. Experimental Updates.', url: 'index.html#whats-new' },
    { page: 'Home', title: 'Welcome to OpenDraft', section: '', text: 'Free open-source screenwriting application. Professional screenplay editing with real-time collaboration. No subscription required.', url: 'index.html' },
    { page: 'Home', title: 'Quick Start', section: 'Quick Start', text: 'Install OpenDraft download desktop app. Create a project. Start writing new script. Save your work Cmd S check in version checkpoint.', url: 'index.html#quick-start' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Panels own window pop out popout separate window second display monitor Navigator Notes Character Profiles Tags Scene Details share window tabs float. Cloud scripts offline download sync reconnect conflict Use cloud version Upload my version. Sync with OpenDraft Cloud device project This device Stop syncing Keep this device version. Window position size display maximised full screen restored New Window. Foldable laptop posture toolbar two rows crease. Edit layouts arrow keys Space Enter. Confirmations ask again Active devices account switch error once.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Character Profiles Location Profiles Scene Details tabs costumes looks Day Night reference images pictures icon list scene location look setting note who wears costume tags shots on device. Faster typing long scripts page breaks. Rate OpenDraft store review rating phone tablet. Linux Wayland title bar minimise maximise close buttons. Beat Board Esc maximised column. Narrow panel name cut off.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Opens on older devices again older Safari 15 16 Mac Loading timed out start up blank stuck rename character import PDF.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Footer status bar follows layout customise toolbar status lines script name save state current element acts running time words revision colour writing goal page start centre end arrow expander wraps does not fit narrow phone window shorten. One zoom control buttons slider both percentage Fit width footer toolbar. Phone toolbar icons only labels. Add-on panel appears switched on. Writing pad draft kept when resizing.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Menu names labels back on phones compact comfortable icons only menu bar scrolls sideways foldable book posture hinge. Layout choices panel layouts docks hidden on phones narrow windows foldables View Layout Views menu right-click Layout dialog toolbar footer customise.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Workspace layout docks panels left right bottom tabs stacked customise toolbar status bar footer icon text named layouts presets Edit layouts. Split screen side by side stacked Page View Index Cards Outline Beat Board. Speed view continuous scroll no page breaks drafting. Story Map strip pages screen time Index Cards timeline. Navigator edit synopsis inline scene colour start page show all hide all Aa font. Status bar zoom slider fit width. Line spacing Format double spacing multicam sitcom. Font size whole script page count re-flow. PDF fonts Polish accented letters Courier Arial Liberation Sans Vietnamese Khmer Lao Myanmar Ethiopic Cherokee Tibetan Chinese smaller PDF. Settings sidebar sections search Advanced server addresses. Foldable book posture hinge menu bar writing pad sideways keyboard. Table Read background notification. Invite expiry 30 minutes. Linux scrolling. Large file refused.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Foldable phones fold folded cover screen book posture laptop posture hinge menu button status column writing pad Navigator panels tabs. Script Health repeated production references empty scene headings incomplete dialogue unresolved notes CSV PDF report. Spellcheck Languages multiple dictionaries multilingual Polish. Accessibility keyboard screen reader focus notifications high contrast reduced motion. Faster typing long scripts. Print without title page.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Mac App Store export Save As Operation not permitted fixed sandbox Recover Original File. Word highlights removable nearest Word colour Keep the exact highlight colors shading. Faster typing long scripts Backspace lag Linux WebKitGTK GPU. Table Read media keys headset media controls browser. Sign in create account first new device. Diagnostics installed version last file save failure. Scene numbers vertical fixed. Narrow screens submenus Locations panel.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Text colour color highlight highlighter Word DOCX PDF export import strikethrough black and white copy Text colors and highlights. Delete version erased from disk recoverable. SmartType scene intro DREAM SEQUENCE prefix INT. DREAM longer prefix custom scene time after dot NOON. Admin console collaboration server ADMIN_EMAILS signed in health sign out. AI Assistant Dictation add-ons missing fixed.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Languages interface translated Spanish French Portuguese Russian Turkish Arabic Persian Farsi Hindi Urdu Marathi Gujarati Telugu Tamil Odia Punjabi Malayalam Kannada Bengali. Settings Language device language. Right to left RTL mirrored. Mac menu bar Android per-app language.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Outline view acts sequences sections reorder scenes. PDF export options scene range pick scenes watermark one scene per page. Dictation add-on voice commands. AI Assistant add-on Ollama LM Studio local model. SmartType autocomplete characters locations transitions. Compare drafts rewrites moved lines. Suggest formatting changes bold italic. Custom elements New button template editor element menu Enter Sound Effect. Custom formats travel with scripts This Document Edit Document Format Save to My Templates editors only. Locked element numbers 12A. Long speeches continue next page MORE CONTD. Word count status bar. Element shortcuts shown. Delete a version. Table Read VoiceStudio self-hosted server fixed.', url: 'index.html#whats-new' },
    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Delete script file menu type name confirm. Manage Projects file menu open dialog link. Delete empty project last script. Tamil PDF export garbled fixed vowel signs letters joined shaping copy search text. Hindi Marathi Bengali Gujarati Punjabi Odia Telugu Kannada Malayalam Sinhala Indian Indic scripts conjuncts halant reph PDF. Fade In OSF layout page size margins preserved. Original file protection save a copy overwrite backup recover original file. File associations default app Open With txt. US Letter default page size. Scrollbar. Dual dialogue Word DOCX. Plugin add-on development guide. Import PDF import preview fix misread lines Highland WriterDuet wdz Celtx. Sides print selected pages two pages per sheet landscape watermark password PDF. Reports scene character location cast breakdown notes CSV. Alternates line scene versions. Plotlines story timeline beats linked to scenes. Comic book graphic novel pages panels balloons captions. Threaded notes replies resolve assign mentions. Rename character Dialogue Tuner bookmarks macros focus mode typewriter writing goals sprints. Bookmarks alternates Final Draft Fade In Fountain older version drops. Shift Cmd N script note Shift Cmd F find fixed. Auto-save could not renew your sign-in fixed signed out 401 authentication required. Password reset link localhost fixed email verification link. Host collaboration link expires after one hour fixed lasts as long as invite 30 days. Signing out indicator slow sign out script left on screen after sign out unsaved changes previous account Script not found. Reset password page unreadable light theme. Zoom keeps your place pinch zoom stays on same line page jumps fixed phone view status bar page number wrong after zoom fixed. Phone view readable on phone full size text no zooming page break line View Layout Phone Page. Bigger toolbar buttons on phones page count stays visible. iPhone keyboard menu bar stays put line you tap stays above keyboard. Zoomed in scroll to left edge of page fixed. Element numbering number every line of dialogue sound effect FX music cue MX shot left margin prefix restart Show Element Numbers. Podcast format audio drama. Collaborators follow host between scripts switch script guests not signed in invite server. End session every script session has ended reconnecting. Staying signed in browser sign out after 15 minutes two tabs busy server try again. Copy of built-in format blank window fixed. Scenes search box over Element pulldown list toolbar menu fixed. Runtime to the second minutes and seconds estimate timing report scene 2:00. No server check at startup demo server Settings sign in offline. Runtime estimate status bar Est accurate one page one minute printed lines white space end credits. Genre and pacing brisk standard measured custom genres saved with script. Dark theme pulldowns dropdown menus white on Windows fixed follow theme title bar dark pages. Character voice kept saved table read voice lost on reopen fixed. Table read read aloud voices each character narrator live preview word highlight installed voices AI voices Kokoro free on device Gemini OpenAI ElevenLabs Azure speech server confidentiality warning API key. Project folders save scripts to a folder on disk RAID network drive open folder as project storage fountain fdx odraft changed outside OpenDraft keep version drive offline. Auto-save settings library files interval. Back up now asks for folder. Android 8 required.', url: 'index.html#whats-new' },

    { page: 'Home', title: "What's New in v2.21.0", section: "What's New", text: 'Sidekick built-in tasks to do cut keep custom title page whole device cloud sync treatments locations assets merge conflicts script notes mobile trackpad mouse selection recovery sign-in add-ons plugin data.', url: 'index.html#whats-new' },
    { page: 'Sidekick', title: 'Sidekick', section: 'Characters & Notes', text: 'Built-in add-on enabled by default Tools Show Sidekick task to do cut but keep hold for later idea bank screenplay selection.', url: 'sidekick.html' },
    { page: 'Sidekick', title: 'Review and restore tasks', section: 'Sidekick', text: 'Go to source Insert Put Back restore cut passages linked excerpts search pending done used task types copy move.', url: 'sidekick.html#review' },
    { page: 'Sidekick', title: 'Save, share and export', section: 'Sidekick', text: 'Sidekick tasks report analytics CSV PDF Markdown export FDX Fountain round trip backups collaboration.', url: 'sidekick.html#save-export' },

    // Getting Started
    { page: 'Getting Started', title: 'Getting Started', section: '', text: 'Write your first screenplay in 5 minutes. Beginner guide walkthrough basics. New to screenwriting software.', url: 'getting-started.html' },
    { page: 'Getting Started', title: 'The Interface', section: 'Interface', text: 'Menu bar toolbar editor side panels status bar. Quick buttons formatting element type font zoom search. Main writing area screenplay pages. Scene navigator index cards characters tags.', url: 'getting-started.html#the-interface' },
    { page: 'Getting Started', title: 'Create a Project', section: 'Create Project', text: 'New project button projects screen. Give project name create. Scripts assets versions tabs.', url: 'getting-started.html#create-project' },
    { page: 'Getting Started', title: 'Create a Script', section: 'Create Script', text: 'New script inside project. Give script name. Click script open editor.', url: 'getting-started.html#create-script' },
    { page: 'Getting Started', title: 'Write Your First Scene', section: 'First Scene', text: 'Scene heading INT EXT location time day. Action describe what we see. Character name dialogue. Parenthetical acting direction. Cmd 1 through 8 element types.', url: 'getting-started.html#write-first-scene' },
    { page: 'Getting Started', title: 'Save Your Work', section: 'Save', text: 'Quick save Cmd S. Check in file menu version checkpoint. Save point restore. Version history.', url: 'getting-started.html#save-work' },
    { page: 'Writing Your Screenplay', title: 'Research', section: 'Split Screen', text: 'Research pane reference material PDF image picture saved web page web clip HTML text notes audio video beside the script split screen second pane project files assets Asset Manager open beside the script.', url: 'writing-screenplay.html#research-pane' },
    { page: 'Getting Started', title: 'Working In More Than One Window', section: 'Multiple Windows', text: 'File new window second window desktop iPad Android 12L split screen recents scene. Already open in another window switch instead of duplicate.', url: 'getting-started.html#multiple-windows' },
    { page: 'Getting Started', title: 'Explore Panels', section: 'Panels', text: 'Navigator scenes jump. Index cards visual rearranging. Beat board story planning. Characters profiles stats. Script notes annotations. Tags production tagging.', url: 'getting-started.html#explore-panels' },

    // Installation
    { page: 'Installation', title: 'Installation', section: '', text: 'Get OpenDraft running on your computer. Download install desktop app. Browser self-hosted.', url: 'installation.html' },
    { page: 'Installation', title: 'macOS Installation', section: 'macOS', text: 'Download DMG file. Drag OpenDraft into Applications folder. Apple Silicon. Gatekeeper unidentified developer system settings privacy security open anyway.', url: 'installation.html#macos' },
    { page: 'Installation', title: 'Windows Installation', section: 'Windows', text: 'Download EXE installer or MSI. Run installer follow prompts. Start menu.', url: 'installation.html#windows' },
    { page: 'Installation', title: 'Linux Installation', section: 'Linux', text: 'Ubuntu Debian DEB package. Fedora RHEL RPM. AppImage portable. dpkg rpm install commands.', url: 'installation.html#linux' },
    { page: 'Installation', title: 'Run in Browser', section: 'Browser', text: 'Self-hosted browser. Python 3.12 Node.js 18 Git requirements. Setup script clone install. localhost 8000. Manual setup venv pip npm.', url: 'installation.html#browser' },

    // Writing Your Screenplay
    { page: 'Writing Your Screenplay', title: 'Writing Your Screenplay', section: '', text: 'Editor screenplay elements auto-formatting. Paginated view page breaks. Page count status bar. Zoom control.', url: 'writing-screenplay.html' },
    { page: 'Writing Your Screenplay', title: 'Text Messages', section: 'Elements', text: 'Text Message element text chat direct message SMS phone screen sender name italics dialogue column Enter next message Tab back to Action V.O. read aloud older version plain text Template Editor.', url: 'writing-screenplay.html#text-messages' },
    { page: 'Writing Your Screenplay', title: 'The Editor', section: 'Editor', text: 'Word processor designed for screenwriting. Formatted pages print view. Page count status bar. Go to page Cmd G. Zoom 50 to 200 percent.', url: 'writing-screenplay.html#the-editor' },
    { page: 'Writing Your Screenplay', title: 'Smart Quotes and Dashes', section: 'Editing', text: 'Smart quotes curly quotes apostrophe typographic em dash double hyphen settings editing punctuation.', url: 'writing-screenplay.html#smart-punctuation' },
    { page: 'Import & Export', title: 'Pitch Document', section: 'Export', text: 'Pitch document deck one-sheet PDF landscape cover logline synopsis story at a glance length runtime comparable titles characters pictures profile about the writer contact representation meeting present.', url: 'import-export.html#export-pitch' },
    { page: 'Import & Export', title: 'Script Coverage', section: 'Export', text: 'Script coverage reader report notes analyst studio agency contest logline synopsis comments ratings grid premise structure characters dialogue pacing marketability pass consider recommend verdict script writer PDF Word clear report.', url: 'import-export.html#export-coverage' },
    { page: 'Import & Export', title: 'Subtitles (.srt and .vtt)', section: 'Export', text: 'Export subtitles captions SRT SubRip WebVTT VTT timed dialogue AV row duration runtime estimate speaker two lines 42 characters video editor.', url: 'import-export.html#export-subtitles' },
    { page: 'Import & Export', title: 'Dialogue List and Dubbing Pack', section: 'Export', text: 'Dialogue list spotting list timecode frame rate drop-frame dubbing dub subtitle translation streaming delivery names glossary key names and phrases KNP pronunciation as-recorded script Excel xlsx DAPT TTML on-screen text.', url: 'import-export.html#export-dubbing' },
    { page: 'Import & Export', title: 'Podcast Chapters and Transcript', section: 'Export', text: 'Podcast episode chapters timestamps description show notes transcript WebVTT vtt srt HTML JSON Podcasting 2.0 Apple Podcasts Spotify host speaker names radio play audio drama.', url: 'import-export.html#export-podcast' },
    { page: 'Import & Export', title: 'Plain Text and Web Page', section: 'Export', text: 'Export plain text txt web page html email monospaced Courier title page form feed browser.', url: 'import-export.html#export-text' },
    { page: 'Script Statistics', title: 'Cast & Crew', section: 'Shooting Schedule', text: 'Cast and crew contact list actor character phone email job call sheet crew table.', url: 'script-statistics.html#cast-crew' },
    { page: 'Spell Check', title: 'House Style', section: 'House Style', text: 'House style guide sheet Chicago Manual of Style 18 CMOS serial comma Oxford comma numbers in words percent a.m. p.m. em dash ellipsis curly quotes initials possessive preferred spelling word list consistency hyphen email e-mail publisher editor.', url: 'spell-check.html#house-style' },
    { page: 'Script Statistics', title: 'Availability and Schedule Conflicts', section: 'Shooting Schedule', text: 'Cast availability not available only available dates actor crew conflict warning double-booked two units same date shoot day calendar Schedule Conflicts report.', url: 'script-statistics.html#cast-availability' },
    { page: 'Writing Your Screenplay', title: 'Shorten Script', section: 'Length', text: 'Shorten script cut pages page count too long contest limit save lines extra spaces double spaces close up short last line widow word trim characters margins.', url: 'writing-screenplay.html#shorten-script' },
    { page: 'Writing Your Screenplay', title: 'Focus Mode', section: 'Focus', text: 'Focus mode full screen distraction free. Typewriter scrolling caret line fixed height. Dim all but current element scene. Word count strip goal sprint page. Text only no page edges plain sheet. Typing sounds key click. Cmd Shift F. Esc to leave.', url: 'writing-screenplay.html#focus-mode' },
    { page: 'Writing Your Screenplay', title: 'Screenplay Elements', section: 'Elements', text: 'Scene heading action character dialogue parenthetical transition general shot. INT EXT location time of day. Element types formatting industry standards.', url: 'writing-screenplay.html#screenplay-elements' },
    { page: 'Writing Your Screenplay', title: 'Scene Heading', section: 'Elements', text: 'Scene heading Cmd 1. Establishes location time of day. Always uppercase. INT OFFICE DAY. EXT PARK NIGHT.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Action', section: 'Elements', text: 'Action Cmd 2. Describes what we see and hear. Regular paragraph text. Sarah enters room.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Character Element', section: 'Elements', text: 'Character Cmd 3. Name of speaking character. Centered uppercase. SARAH.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Dialogue', section: 'Elements', text: 'Dialogue Cmd 4. What character says. Centered narrower margins.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Parenthetical', section: 'Elements', text: 'Parenthetical Cmd 5. Acting direction within dialogue. Whispering. In parentheses.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Transition', section: 'Elements', text: 'Transition Cmd 6. Editing transitions. Right-aligned uppercase. CUT TO. FADE OUT.', url: 'writing-screenplay.html#primary-elements' },
    { page: 'Writing Your Screenplay', title: 'Additional Elements', section: 'Elements', text: 'New act end of act lyrics show episode cast list. TV scripts format menu.', url: 'writing-screenplay.html#additional-elements' },
    { page: 'Writing Your Screenplay', title: 'Switching Elements', section: 'Switching', text: 'Keyboard shortcut Cmd 1 through 8. Toolbar dropdown element type. Format menu. Element menu. Auto-switching after enter scene heading to action character to dialogue.', url: 'writing-screenplay.html#switching-elements' },
    { page: 'Writing Your Screenplay', title: 'The Element Menu', section: 'Switching', text: 'Element menu opens at the cursor list of element types. Enter on a blank line opens it. Option Return Alt Enter shortcut opens it anywhere on a line with text type chooser. Change the shortcut Settings Editing click the box press the keys. Current type at the top.', url: 'writing-screenplay.html#element-menu' },
    { page: 'Writing Your Screenplay', title: 'Blank Lines', section: 'Switching', text: 'Blank line blank lines consecutive extra space. Enter again inserts the line nothing selected. Blank Line row at the foot of the menu tap phone tablet touch. Choose the element the line is already on top row. Escape then Enter. Keep typing any other key closes the menu. After a blank line the menu stops asking Enter inserts straight away. Turn off Offer the element menu when I press Enter on a blank line Settings Editing switch off disable.', url: 'writing-screenplay.html#blank-lines' },
    { page: 'Writing Your Screenplay', title: 'Your SmartType Lists', section: 'SmartType', text: 'Custom SmartType lists scene prefixes intros times character extensions shots transitions. Tools System Settings add edit remove reorder save restore defaults. Per device.', url: 'writing-screenplay.html#smarttype-lists' },
    { page: 'Writing Your Screenplay', title: 'Page, Phone and Speed Views', section: 'Views', text: 'Page view, phone view and speed view. Continuous scrolling without page breaks for drafting. View Layout menu.', url: 'writing-screenplay.html#views' },
    { page: 'Writing Your Screenplay', title: 'SmartType: Characters, Locations and Transitions', section: 'SmartType', text: 'SmartType suggestions. Character names and extensions such as PRE-LAP, scene heading prefixes, locations, times of day, shots such as ON SCREEN and BACK TO SCENE, and transitions in a dropdown. Tab or Enter accepts.', url: 'writing-screenplay.html#smarttype' },
    { page: 'Writing Your Screenplay', title: 'Undo and Redo', section: 'Undo Redo', text: 'Cmd Z undo. Shift Cmd Z redo. Multiple steps history.', url: 'writing-screenplay.html#undo-redo' },

    // Formatting
    { page: 'Formatting', title: 'Formatting', section: '', text: 'Bold italic underline fonts text styling. Screenplay formatting conventions.', url: 'formatting.html' },
    { page: 'Formatting', title: 'Stage Plays and Musicals', section: 'Page Breaks', text: 'Stage play UK run-in character name beside speech. Musical song titles lyrics dual dialogue. Cast list setting At Rise. Every act and scene on a new page. Cont. Play title page genre line. Act scene page numbers.', url: 'formatting.html#stage-formats' },
    { page: 'Page Setup', title: 'Act-Scene-Page Numbers', section: 'Header and Footer', text: 'act-scene-page header field II-1-51 stage play page numbering act scene page.', url: 'page-setup.html#act-scene-page' },
    { page: 'Script Statistics', title: 'Musical Numbers Report', section: 'Reports', text: 'Musical numbers songs list act scene title singers report CSV PDF.', url: 'script-statistics.html#musical-numbers' },
    { page: 'Formatting', title: 'Television Formats', section: 'Formats', text: 'TV formats 1-Hour TV Drama teaser acts tag. Half-Hour Single-Cam cold open tag. Multi-Cam Sitcom lettered scenes A B C, inserted scenes C1 C1A A0 C01. Letter Scenes A B C option for any script. Vertical Series micro drama Episode heading phone episodes.', url: 'formatting.html#tv-formats' },
    { page: 'Formatting', title: 'Text Styling', section: 'Text Style', text: 'Bold Cmd B. Italic Cmd I. Underline Cmd U. Toggle style. Toolbar buttons. Select text apply style.', url: 'formatting.html#text-style' },
    { page: 'Formatting', title: 'Fonts', section: 'Fonts', text: 'Courier font 12pt size. Courier Prime default modern readable. Courier New classic. Courier Final Draft. Font picker search preview toolbar. Page-level character-level. Serif sans-serif monospace typewriter display decorative handwriting title page fonts. Not installed greyed out.', url: 'formatting.html#fonts' },
    { page: 'Formatting', title: 'Adding Your Own Fonts', section: 'Fonts', text: 'Custom fonts install TTF OTF WOFF font files. Format Fonts dialog. Drag and drop font. Use fonts installed on this device. Embedded in exported PDF.', url: 'formatting.html#custom-fonts' },
    { page: 'Formatting', title: 'Fonts Across Devices', section: 'Fonts', text: 'Font choice kept when opening a script on another platform. Fallback substitute closest match when font not installed. Portable font names.', url: 'formatting.html#fonts-across-devices' },
    { page: 'Formatting', title: 'Font Size', section: 'Font Size', text: 'Standard 12pt. Adjust 8pt to 96pt. Size dropdown toolbar. Page count accuracy.', url: 'formatting.html#font-size' },
    { page: 'Formatting', title: 'Inserting Images', section: 'Images', text: 'Insert image Format menu. Paste image clipboard. Drag and drop image file. Resize corner handle align left center right. Images stored with screenplay export PDF Word docx. Storyboard reference photo logo shot insert.', url: 'formatting.html#images' },
    { page: 'Formatting', title: 'Mores & Continueds', section: 'Mores Continueds', text: 'MORE CONTD continued page break dialogue split. Automatic character CONTD. Custom marker text house style. Scene aware not carried across scene heading. Manually typed CONTD untouched. Format menu Mores and Continueds.', url: 'formatting.html#mores-continueds' },
    { page: 'Formatting', title: 'Spec draft or production draft', section: 'Draft Style', text: 'Draft Style spec script shooting script production draft. Bold scene headings, scene numbers, CONTD after action, MORE CONTD at page breaks set in one step. Format menu Draft Style.', url: 'formatting.html#draft-style' },
    { page: 'Formatting', title: 'Line Spacing', section: 'Line Spacing', text: 'Line spacing cramped page open up spacing between lines six lines per inch 12 point Standard Slightly open Open fine adjustment double spacing page count preview PDF Word Final Draft Spacing template editor format travels with script.', url: 'formatting.html#line-spacing' },
    { page: 'Formatting', title: 'Paragraphs Longer Than a Page', section: 'Mores & Continueds', text: 'Long paragraph monologue continues next page split oversized dual dialogue MORE CONTD sentence end', url: 'formatting.html#long-paragraphs' },
    { page: 'Formatting', title: 'Format Panel', section: 'Format Panel', text: 'Right-click format panel dialog. Live preview formatting changes. Element-specific font size alignment margins spacing.', url: 'formatting.html#format-panel' },
    { page: 'Formatting', title: 'Zoom', section: 'Zoom', text: 'Editor zoom level toolbar pinch touch screen. 50 percent to 300 percent range. Display only not print. Scroll sideways zoomed in left edge. Keeps your place line under fingers middle of screen.', url: 'formatting.html#zoom' },
    { page: 'Formatting', title: 'Phone View', section: 'Phone View', text: 'Phone view mobile Android iPhone mobile browser. Text full size width of screen no zooming. Narrow indents character names centred page break line Page 2. Same page breaks page count print PDF export unchanged. Pinch zoom text size lines rewrap. View Layout Page Phone switch remembered headers footers footnotes MORE CONTD.', url: 'formatting.html#phone-view' },
    { page: 'Formatting', title: 'Formatting Templates', section: 'Templates', text: 'Formatting template manager Format menu. Industry Standard default template. Duplicate copy customize save new template. Custom templates fonts margins indents alignment element flow Tab Enter. Enforce override mode locked defaults. Per-element font size text style transform alignment colors layout placeholder.', url: 'formatting.html#formatting-templates' },
    { page: 'Formatting', title: 'Your Default Template', section: 'Templates', text: 'Set custom template as default for new scripts. Make default button template manager Script Format Preferences. New screenplay format picker opens on my own template selected first ready press Enter. Other formats still one click. Only one format selected no picker at all. Change or clear the default. Remembered per device.', url: 'formatting.html#default-template' },
    { page: 'Formatting', title: 'Creating a Custom Template', section: 'Custom Template', text: 'Customize template save new template. Duplicate Industry Standard. Create Template button. Name description mode Enforce Override. Configure each element type font size margins indents alignment. Custom element types. Apply template current script.', url: 'formatting.html#create-template' },
    { page: 'Formatting', title: 'Element Numbering', section: 'Templates', text: 'Number any element not only scene headings. Number every line of dialogue sound effect FX music cue MX shot. Number this element template editor. Restart numbering at scene heading new act count through whole script. Prefix start at style plain 3 with scene number 12.3. Left margin screen print PDF Word Final Draft export. Fountain leaves out. Tools Production Show Element Numbers hide reading draft. Element Numbering menu. Podcast format audio drama recording session pick up from line.', url: 'formatting.html#element-numbering' },
    { page: 'Formatting', title: 'Locking Element Numbers', section: 'Templates', text: 'Lock Element Numbers Tools Production suffix 12A Edit Element Number Use Automatic Number production references recording script dialogue line numbers Final Draft import unlocked', url: 'formatting.html#lock-element-numbers' },
    { page: 'Formatting', title: 'Animation Scripts', section: 'Templates', text: 'Animation animated TV episode 11 22 minutes cartoon cold open acts sound effects music cues 1.5 pages a minute 40 seconds runtime length.', url: 'formatting.html#animation' },
    { page: 'Formatting', title: 'BBC Radio Scripts', section: 'Templates', text: 'BBC radio drama sitcom sketch format Scene Style Cue Style numbered speeches F/X FX GRAMS ATMOS sound effects music cues A4 audio play BBC Writersroom.', url: 'formatting.html#bbc-radio' },
    { page: 'Formatting', title: 'Comic Book Scripts', section: 'Templates', text: 'Comic book graphic novel full script format template. Page panel caption balloon character dialogue SFX sound effect note to artist description. PAGE ONE spelled out in words new sheet per page splash. PANEL 1 numbered within page restarts every page. Lettering numbers captions balloons counted across the page letterer. Balloon types OFF WHISPER THOUGHT ELECTRONIC. Enter Tab flow. Show the number at the start of the line inline. Count with another element shared count. Style in words. PDF Word Final Draft export print. Fountain leaves out numbers. Dark Horse Image DC.', url: 'formatting.html#comic-book' },
    { page: 'Formatting', title: 'Manuscripts (Novels and Prose)', section: 'Templates', text: 'Manuscript format novel book prose standard manuscript format submission agent publisher. Chapter new page part the end scene break # centred. Paragraph double spaced first line indent half inch. Times New Roman 12 point Black List one inch margins. Running head surname title page number header. PDF Word export submit. Final Draft indent Fountain plain text. Word count title page automatic rounded.', url: 'formatting.html#manuscript' },
    { page: 'Formatting', title: 'Publishing a Manuscript as a Book', section: 'Templates', text: 'Publish book EPUB ebook e-book print PDF print on demand KDP IngramSpark trim size page size 5x8 5.25x8 5.5x8.5 6x9 4.25x7 5.06x7.81 5.83x8.27 A5 6.14x9.21 6.69x9.61 7x10 7.44x9.69 7.5x9.25 8x10 8.25x11 8.27x11.69 A4 8.5x11 large print 16 point low vision page limit front matter back matter half title copyright page dedication about the author table of contents chapter style drop cap scene break ornament asterism running head page numbers right-hand page Vellum Atticus.', url: 'formatting.html#publish-book' },
    { page: 'Formatting', title: 'Checking a Print PDF', section: 'Templates', text: 'Check a print PDF preflight KDP Amazon IngramSpark rejected refused picture image resolution 300 dpi bleed trim gutter inside margin spine page count outside margin embedded fonts password protected book interior.', url: 'formatting.html#print-check' },
    { page: 'Formatting', title: 'Short Story', section: 'Templates', text: 'Short story manuscript format Shunn contact details top left word count top right title third of the way down running head surname title page scene break #.', url: 'formatting.html#short-story' },

    // Title Page
    { page: 'Title Page', title: 'Title Page', section: '', text: 'Title page structured fields live preview. Written by author contact copyright draft WGA registration.', url: 'title-page.html' },
    { page: 'Title Page', title: 'Title Page Fields', section: 'Fields', text: 'Title written by based on draft date contact copyright WGA registration notes. Structured metadata auto-format.', url: 'title-page.html#fields' },
    { page: 'Title Page', title: 'Live Preview', section: 'Preview', text: 'Real-time preview title page layout. Miniature page updates as you type. Mobile responsive form preview stack vertically phone small screen.', url: 'title-page.html#preview' },
    { page: 'Title Page', title: 'Title Page Images', section: 'Images', text: 'Add image title page logo studio production. Place top bottom align left center right. Remove image. Preview PDF Word docx export.', url: 'title-page.html#images' },
    { page: 'Title Page', title: 'Title Font Size', section: 'Title Font', text: 'Larger title font size. Editor preview PDF DOCX export match same size.', url: 'title-page.html#title-font' },
    { page: 'Title Page', title: 'Sync with Project', section: 'Sync', text: 'Sync title from project properties. Auto-populate title page fields.', url: 'title-page.html#sync' },
    { page: 'Title Page', title: 'Title Page Export', section: 'Export', text: 'PDF formatted title page first page. FDX Final Draft TitlePage element. Fountain metadata block. Import FDX title page.', url: 'title-page.html#export' },
    { page: 'Title Page', title: 'Leaving the Title Page Out', section: 'Include In Output', text: 'Include title page when printing or exporting to PDF or Word checkbox. Leave out omit exclude skip title page from print PDF Word docx. Remembered per device not saved in file not per script collaboration. Takes effect immediately no Apply needed. Final Draft Fountain Fade In always carry title page. Scene content starts page 1.', url: 'title-page.html#include-in-output' },

    // Find & Replace
    { page: 'Find & Replace', title: 'Find & Replace', section: '', text: 'Search screenplay replace text quickly. Cmd F open find.', url: 'find-replace.html' },
    { page: 'Find & Replace', title: 'Finding Text', section: 'Find', text: 'Cmd F open find replace panel. Type search term. Matches highlighted real-time. Arrow buttons jump between matches. Draggable panel move anywhere.', url: 'find-replace.html#finding-text' },
    { page: 'Find & Replace', title: 'Search Options', section: 'Options', text: 'Match case Sarah SARAH. Whole word matching. Case-insensitive search. In: only dialogue action scene headings element type. Spoken by one character lines.', url: 'find-replace.html#search-options' },
    { page: 'Find & Replace', title: 'Replacing Text', section: 'Replace', text: 'Replace field replacement text. Replace current match. Replace all every match. Rename character old name new name.', url: 'find-replace.html#replacing-text' },

    // Spell Check
    { page: 'Spell Check', title: 'Spell Check', section: '', text: 'Catch typos spelling errors. Red squiggly underline misspelled words.', url: 'spell-check.html' },
    { page: 'Spell Check', title: 'Enable Spell Check', section: 'Enable', text: 'Toggle spell check tools menu. Misspelled words red squiggly underline.', url: 'spell-check.html#enable' },
    { page: 'AI Assistant', title: 'AI Assistant', section: '', text: 'AI assistant add-on opt-in local model Ollama LM Studio Unsloth Studio llama.cpp write dialogue scenes formatted proposal insert discard', url: 'ai-assistant.html' },
    { page: 'AI Assistant', title: 'Turning On the AI Assistant', section: 'Turn On', text: 'Settings Add-ons AI Assistant server type server address model API key test connection localhost 11434 OpenAI-compatible desktop app another computer local network LAN', url: 'ai-assistant.html#turn-on' },
    { page: 'AI Assistant', title: 'Asking the AI Assistant for Text', section: 'Use', text: 'Tools AI Assistant panel request Enter proposal Insert Discard selection replace undo new conversation examples', url: 'ai-assistant.html#use' },
    { page: 'AI Assistant', title: 'What the AI Assistant Sends', section: 'Privacy', text: 'Privacy what is sent selection scene heading character names not whole script API key stored on device unencrypted', url: 'ai-assistant.html#privacy' },
    { page: 'AI Assistant', title: 'AI Assistant Troubleshooting', section: 'Troubleshooting', text: 'Could not reach server Failed to fetch CORS LM Studio OLLAMA_ORIGINS API key required JSON action larger model proposal too large 40 blocks', url: 'ai-assistant.html#troubleshooting' },
    { page: 'Spell Check', title: 'Fix Misspelled Word', section: 'Fix', text: 'Right-click underlined word. Context menu spelling suggestions. Click suggestion replace.', url: 'spell-check.html#fix-word' },
    { page: 'Spell Check', title: 'Custom Dictionary', section: 'Dictionary', text: 'Add to dictionary character names fictional places. Ignore skip instance. Custom dictionary never flagged.', url: 'spell-check.html#custom-dictionary' },
    { page: 'Spell Check', title: 'Thesaurus', section: 'Thesaurus', text: 'Synonyms right-click word. Tools Thesaurus meanings synonyms related words opposites antonyms. Replace look up word offline English WordNet.', url: 'spell-check.html#thesaurus' },

    // Scene Navigator
    { page: 'Scene Navigator', title: 'Scene Navigator', section: '', text: 'Jump between scenes script structure at a glance. Side panel navigation.', url: 'scene-navigator.html' },
    { page: 'Scene Navigator', title: 'Collapsing Scenes', section: 'Scenes', text: 'Collapse expand fold scene to its heading in the script. Arrow left margin. Collapse all scenes expand all. View menu. Scroll headings only. Opens when cursor goes inside. Not saved does not change export print.', url: 'scene-navigator.html#collapse-scenes' },
    { page: 'Scene Navigator', title: 'Scenes Tab', section: 'Scenes', text: 'Lists every scene heading in order. Scene heading text number. Click scene jump to. Fast navigate long screenplay. Updates real-time. Current scene highlighted follows cursor scrolls into view.', url: 'scene-navigator.html#scenes-tab' },
    { page: 'Scene Navigator', title: 'Reading and Editing Synopses', section: 'Scenes', text: 'Show synopsis arrow each scene collapse expand. Show all synopses hide all. Edit synopsis in place click text Enter saves Shift+Enter new line Esc cancels. More dialog scene duration. Remembered per script.', url: 'scene-navigator.html#synopses' },
    { page: 'Scene Navigator', title: 'Colour Coding Scenes', section: 'Scenes', text: 'Scene color colour coding click scene number right-click row of colours swatch strip clear custom color arrow keys.', url: 'scene-navigator.html#scene-colours' },
    { page: 'Scene Navigator', title: 'Act and Sequence Colours', section: 'Scenes', text: 'Act colour sequence colour structure tab dot colour bands left margin View Highlights Act and Sequence Colours print Export PDF scene range read-only viewer suggest.', url: 'scene-navigator.html#act-sequence-colours' },
    { page: 'Scene Navigator', title: 'Heading Font', section: 'Scenes', text: 'Navigator heading font interface font script font Courier Aa button. Page number where scene starts locked page label. Capitals uppercase sluglines follow template.', url: 'scene-navigator.html#heading-font' },
    { page: 'Scene Navigator', title: 'Bookmarks', section: 'Bookmarks', text: 'Bookmark named place in script jump back. Add bookmark Edit menu right-click. Flag in margin. Bookmarks tab navigator. Go to bookmark Go to Page. Rename remove. Shared with collaborators saved with script.', url: 'scene-navigator.html#bookmarks' },
    { page: 'Scene Navigator', title: 'Locations Tab', section: 'Locations', text: 'Groups scenes by location. Coffee shop interior exterior day night grouped. Shooting schedule planning. Click scene jump.', url: 'scene-navigator.html#locations-tab' },
    { page: 'Scene Navigator', title: 'Go to Page', section: 'Go to Page', text: 'Cmd G go to page dialog. Type page number enter jump directly.', url: 'scene-navigator.html#go-to-page' },

    // Index Cards
    { page: 'Index Cards', title: 'Index Cards', section: '', text: 'Visual card-based scene browser. Corkboard view. Drag-and-drop scene reordering.', url: 'index-cards.html' },
    { page: 'Index Cards', title: 'Scene Cards', section: 'Cards', text: 'Each card shows scene heading location time. Synopsis brief summary. Click synopsis type description.', url: 'index-cards.html#scene-cards' },
    { page: 'Index Cards', title: 'Reorder Scenes', section: 'Reorder', text: 'Drag-and-drop scene reordering. Click hold card drag new position. Moves actual scene content. Undo Cmd Z.', url: 'index-cards.html#reorder-scenes' },
    { page: 'Index Cards', title: 'Printing the Cards', section: 'Print', text: 'Print index cards PDF 3 x 5 A6 card stock four to a sheet plain paper cut out dashed lines scene colour number heading synopsis length screen time File Export Index Cards.', url: 'index-cards.html#print' },
    { page: 'Index Cards', title: 'Fullscreen Mode', section: 'Fullscreen', text: 'Fullscreen toggle expand index cards entire window. Distraction-free story structure corkboard.', url: 'index-cards.html#fullscreen' },

    // Beat Board
    { page: 'Beat Board', title: 'Beat Board', section: '', text: 'Plan story structure beats organized by act. Story events turning points. Three-act structure.', url: 'beat-board.html' },
    { page: 'Beat Board', title: 'Working with Beats', section: 'Beats', text: 'Add beat button. Title short name inciting incident. Description what happens. Edit delete beats. Outline planning.', url: 'beat-board.html#working-with-beats' },
    { page: 'Beat Board', title: 'Exporting the Beat Board', section: 'Export', text: 'File Export Beat Board Markdown PDF columns beats title description linked scene numbers missing scene choose columns preview share writers room Git', url: 'beat-board.html#export' },
    { page: 'Outline', title: 'Outline', section: '', text: 'Outline view View Panels Outline acts sequences sections scenes structure whole script synopsis page length jump to scene close', url: 'outline.html' },
    { page: 'Outline', title: 'The Outline Beside the Script', section: 'Beside the script', text: 'View Panels Outline Beside Script parallel outline docked cards level with pages scroll together page range synopsis edit colour current scene side by side', url: 'outline.html#beside' },
    { page: 'Outline', title: 'Page Targets', section: 'Targets', text: 'Page target per scene goal length pages act section total progress bar over amber eighths', url: 'outline.html#targets' },
    { page: 'Outline', title: 'Reordering Scenes in the Outline', section: 'Reorder', text: 'Drag scene row handle reorder move scene before after act break moves with scene undo one step FADE IN stays', url: 'outline.html#reorder' },
    { page: 'Outline', title: 'Exporting the Outline', section: 'Export', text: 'File Export Outline Markdown PDF scene numbers headings synopses group by acts sections sequences choose parts preview share writers room Git handout', url: 'outline.html#export' },
    { page: 'Outline', title: 'Adding Acts, Sequences and Sections', section: 'Add', text: 'Plus Act act break Plus Sequence label current scene Sequence 1 Plus Section New Section Fountain heading', url: 'outline.html#add' },
    { page: 'Outline', title: 'Working With Sequences', section: 'Sequences', text: 'Sequence label group scenes rename pencil delete bin remove label colour picker dash collaborators copy scene', url: 'outline.html#sequences' },
    { page: 'Outline', title: 'Outline in Other Formats', section: 'Formats', text: 'Final Draft fdx Fountain Fade In OSF sequence labels sections act breaks round trip Sequence note', url: 'outline.html#formats' },
    { page: 'Beat Board', title: 'Starting from a Story Structure', section: 'Templates', text: 'Templates story structure three-act Save the Cat fifteen beat sheet Hero\'s Journey Story Circle eight sequences five-act Freytag pyramid add to board undo', url: 'beat-board.html#templates' },
    { page: 'Beat Board', title: 'Visual Boards', section: 'Visual Boards', text: 'Visual boards mind map mood board canvas ideas notes images reference connect lines colours zoom pinch pan central idea Ctrl Enter connected idea arrow keys keyboard assets', url: 'beat-board.html#visual-boards' },
    { page: 'Beat Board', title: 'Acts', section: 'Acts', text: 'Three-act structure. Act 1 setup introduce characters 25 percent. Act 2 confrontation rising action 50 percent. Act 3 resolution climax 25 percent. TV scripts multiple acts.', url: 'beat-board.html#acts' },
    { page: 'Beat Board', title: 'Plotlines and the Story Timeline', section: 'Plotlines', text: 'Plotlines story threads A story B story subplot character arc. View Panels Story Timeline. Scenes by screen time, click to assign a scene to a plotline. Colour, rename, delete plotline. Beats in plotlines. Scene navigator dots. Structure map plot board.', url: 'beat-board.html#plotlines' },
    { page: 'Beat Board', title: 'Cause and effect', section: 'Plotlines', text: 'Cause and effect between scenes, leads to, caused by, consequence, causality. Arrows in the Story Timeline. Pick a scene number to link scenes.', url: 'beat-board.html#cause-effect' },
    { page: 'Beat Board', title: 'Story order', section: 'Plotlines', text: 'Story order chronological order, script order, flashback, flash-forward, cold open, nonlinear. In the story it happens after a scene. Effect before its cause.', url: 'beat-board.html#story-order' },
    { page: 'Beat Board', title: 'Story Timeline in its own window', section: 'Plotlines', text: 'Pop out the Story Timeline into a separate larger window, another screen. Tips for an empty timeline.', url: 'beat-board.html#timeline-window' },
    { page: 'Beat Board', title: 'Linking Beats to Scenes', section: 'Linked scenes', text: 'Link a beat to a scene, linked scenes picker on a beat card. Go to the scene from a beat. Beats row in the Story Timeline. Link follows the scene when renumbered, moved or rewritten. Scene deleted, remove the link. Connect outline to script.', url: 'beat-board.html#beat-scenes' },

    // Characters
    { page: 'Managing Projects', title: 'Saving a Project in a Folder', section: 'Folders', text: 'Project folder on disk external drive RAID network drive NAS. Open folder as project. Storage save to a folder move show in folder check for new files save in library only. Save to file as. Fountain fdx odraft. Changed outside OpenDraft use the file version keep OpenDraft version. Drive offline not saved to file.', url: 'projects.html#project-folders' },
    { page: 'Table Read', title: 'Teleprompter', section: 'Table Read', text: 'Teleprompter prompter autocue full screen scroll read to camera microphone speed text size mirror flip glass spoken lines only one character AV narration space play pause.', url: 'table-read.html#teleprompter' },
    { page: 'Table Read', title: 'Table Read', section: '', text: 'Read the script aloud text to speech narration different voice for each character. Live preview word highlight follow along in the script. Play pause resume speed skip line scene.', url: 'table-read.html' },
    { page: 'Table Read', title: 'Run Lines', section: 'Rehearse', text: 'Run lines rehearse rehearsal practise learn lines scene partner actor read the other parts wait for your line first letters hidden blur show line next microphone listen move on by itself.', url: 'table-read.html#run-lines' },
    { page: 'Table Read', title: 'Choosing Voices', section: 'Voices', text: 'Character voice Table Read Voice profile narrator cast automatic casting gender preview sample dialogue installed voice missing.', url: 'table-read.html#voices' },
    { page: 'Table Read', title: 'Installed Voices', section: 'Voices', text: 'System voices installed voices macOS Windows iPhone iPad Android Linux browser Chrome Edge Safari Firefox speech-dispatcher espeak-ng offline free premium enhanced novelty online. Switch system voices AI voices.', url: 'table-read.html#installed-voices' },
    { page: 'Table Read', title: 'AI Voice Providers', section: 'Voices', text: 'OpenAI ElevenLabs Google Gemini Microsoft Azure Speech Kokoro free on device OpenAI-compatible server LocalAI API key region provider billing test voice confidentiality warning NDA data security.', url: 'table-read.html#ai-voices' },
    { page: 'Character Profiles', title: 'Character Profiles', section: '', text: 'Character profiles rich text backstory images dialogue stats scene appearances. Cast management tracking role gender age.', url: 'characters.html' },
    { page: 'Character Profiles', title: 'Character Name Ideas', section: 'Names', text: 'Character name ideas generator suggestions common first names surnames gender country starts with official statistics countries India Arab surname matched country pinyin insert copy more ideas sources credits licence Wikipedia.', url: 'characters.html#name-ideas' },
    { page: 'Character Profiles', title: 'Character Arcs', section: 'Arcs', text: 'Character arc tracker grid scenes characters state goal want feel know note per scene column report CSV PDF Tools.', url: 'characters.html#character-arcs' },
    { page: 'Character Profiles', title: 'Story Bible', section: 'Story Bible', text: 'Story bible world building worldbuilding categories props items places groups species creatures cultures religions beliefs languages governments laws magic powers technology rules history events lore research own custom category details entries links how they are linked relationship notes characters named in scenes search Tools.', url: 'characters.html#story-bible' },
    { page: 'Character Profiles', title: 'Series Bible', section: 'Story Bible', text: 'Series bible shared story bible across episodes books project every script keep in this script Project menu.', url: 'characters.html#series-bible' },
    { page: 'Character Profiles', title: 'Who Knows What', section: 'Story Bible', text: 'Who knows what who knows this secrets learns scene speaks of it too soon continuity report series.', url: 'characters.html#who-knows-what' },
    { page: 'Character Profiles', title: 'Story Links', section: 'Story Bible', text: 'Story links underline names in the script hover pointer card character location Story Bible entry profile description scenes named in View Highlights Show Story Element About right-click keyboard shortcut.', url: 'characters.html#story-links' },
    { page: 'Character Profiles', title: 'Character Statistics', section: 'Stats', text: 'Dialogue count lines. Scene appearances number. First appearance which scene. Scene list all appearances.', url: 'characters.html#character-stats' },
    { page: 'Character Profiles', title: 'Character Profiles', section: 'Profiles', text: 'Description rich text bold italic underline bullet list. Role lead supporting featured background day player. Gender. Age. Backstory character history motivations secrets. Arc transformation change. Speech pattern vocabulary verbal tics sample dialogue voice profile. Highlight color. Final Draft Character Navigator fields.', url: 'characters.html#profiles' },
    { page: 'Character Profiles', title: 'Character Arc', section: 'Arc', text: 'Character arc transformation story beginning end. Turning points beliefs change. How character evolves resists change. Rich text editor.', url: 'characters.html#character-arc' },
    { page: 'Character Profiles', title: 'Renaming a Character', section: 'Rename', text: 'Rename character everywhere global rename. Cues keep extensions V.O. O.S. CONT\'D. Replace mentions in action dialogue scene headings reviewed list. Profile relationships cast tags move. Merge characters. One undo.', url: 'characters.html#rename-character' },
    { page: 'Character Profiles', title: 'Dialogue Tuner', section: 'Tuner', text: 'Dialogue tuner every line one character speaks in order. Edit dialogue in one place. Line before context. Hear in Table Read. Character voice consistency.', url: 'characters.html#dialogue-tuner' },
    { page: 'Character Profiles', title: 'Voice Profile', section: 'Voice', text: 'Speech pattern vocabulary verbal tics sample dialogue. How character sounds. Distinct consistent voice. Cover the name test dialogue.', url: 'characters.html#voice-profile' },
    { page: 'Character Profiles', title: 'Rich Text Editing', section: 'Rich Text', text: 'Mini rich text editor formatting toolbar. Bold italic underline bullet list. Description backstory arc fields. Structure character information traits goals relationships.', url: 'characters.html#rich-text' },
    { page: 'Character Profiles', title: 'Your Own Fields', section: 'Fields', text: 'Custom character fields ethnicity disability age range representation diversity. Add field remove field every character Not set.', url: 'characters.html#your-fields' },
    { page: 'Character Profiles', title: 'Costumes', section: 'Costumes', text: 'Character costumes wardrobe named costume reference image. Chef whites rain jacket. Add costume rename remove. Scenes choose costumes in order costume change continuity.', url: 'characters.html#costumes' },
    { page: 'Character Profiles', title: 'Scenes Tab', section: 'Scenes', text: 'One character every scene. Location look costumes in order change marker who else lines. Filter by costume. Wide view table.', url: 'characters.html#scenes-tab' },
    { page: 'Character Profiles', title: 'Profile Tabs', section: 'Layout', text: 'List and one character. Profile Story Voice Relationships Scenes tabs. Wide view side by side. Completeness ring first appearance rename.', url: 'characters.html#layout' },
    { page: 'Character Profiles', title: 'Character Images', section: 'Images', text: 'Associate images headshots costume reference mood boards. Upload image from computer. From assets picker existing project images. Avatar circular thumbnail collapsed view. Primary image lightbox full size. Star set primary. Remove unlink association.', url: 'characters.html#images' },
    { page: 'Character Profiles', title: 'Build from Script', section: 'Build', text: 'Build from script auto extract character information. Scans action lines introductions. Age description auto populated. ALL CAPS convention.', url: 'characters.html#build-from-script' },
    { page: 'Character Profiles', title: 'Character Highlighting', section: 'Highlighting', text: 'Highlight color character dialogue tinted. Tools character highlighter. 12-color palette auto assigned. Visual scan who speaking.', url: 'characters.html#highlighting' },
    { page: 'Character Profiles', title: 'Sorting Characters', section: 'Sort', text: 'Sort by name alphabetical. Importance dialogue lines. Scenes appearances. Dialogues count. Appearance first order.', url: 'characters.html#sorting' },
    { page: 'Character Profiles', title: 'Character Relationships', section: 'Relationships', text: 'Relationships between characters. Allies rivals family romantic mentor antagonist employer friends. Relationship type description dynamic. Bidirectional. Add relationship dropdown.', url: 'characters.html#relationships' },
    { page: 'Character Profiles', title: 'Relationship Map', section: 'Map', text: 'Visual graph character connections. Interactive drag nodes zoom. Color-coded relationship types. Story planning structural analysis.', url: 'characters.html#relationship-map' },

    // Script Notes
    { page: 'Script Notes', title: 'Script Notes', section: '', text: 'Annotations reminders reference material. Anchored notes color-coded. Media embedding.', url: 'script-notes.html' },
    { page: 'Script Notes', title: 'Creating a Note', section: 'Create', text: 'Select text annotate. Right-click Add Script Note. Toolbar Script Notes button. Shift Cmd N shortcut. Whole line when nothing selected. Type note text. Anchored to selected text. Stays connected through edits.', url: 'script-notes.html#create-note' },
    { page: 'Script Notes', title: 'Importing Notes from a Marked-up PDF', section: 'PDF notes', text: 'Import notes from a marked-up PDF FDF XFDF highlights underlines strike-outs comments reader notes general note undo.', url: 'script-notes.html#pdf-notes' },
    { page: 'Script Notes', title: 'Notes Rounds', section: 'Notes rounds', text: 'Notes letter email paste checklist studio producer notes. Conflicting notes side by side. Done partly done not taken. Response memo what changed PDF Word.', url: 'script-notes.html#notes-rounds' },
    { page: 'Script Notes', title: 'Setups and Payoffs', section: 'Setups', text: 'Setup payoff plant pay off Chekhov gun. Mark note as setup or payoff. Script Health unpaid setup payoff without setup. Story Timeline arcs.', url: 'script-notes.html#setups-payoffs' },
    { page: 'Script Notes', title: 'Content and Sensitivity Notes', section: 'Content', text: 'Content warnings trigger warnings advisory. Mark violence, drugs, self-harm, suicide, grief, abuse on a passage. Portrayal to check, sensitivity reader. Report by scene or chapter. Book Details.', url: 'script-notes.html#content-notes' },
    { page: 'Script Notes', title: 'Note Colors', section: 'Colors', text: 'Yellow general reminders. Red issues problems. Blue research references. Green approved completed. Orange feedback collaborators. Purple creative ideas alternatives.', url: 'script-notes.html#note-colors' },
    { page: 'Script Notes', title: 'Embedding Media', section: 'Media', text: 'Images reference photos mood boards. Videos YouTube Vimeo URLs. Asset references @AssetName syntax link project assets.', url: 'script-notes.html#media' },
    { page: 'Script Notes', title: 'Filtering Notes', section: 'Filter', text: 'Filter by color. Filter by element type dialogue. Filter by scene context.', url: 'script-notes.html#filtering' },
    { page: 'Script Notes', title: 'Replies, Resolving and Assigning', section: 'Threads', text: 'Threaded comments. Reply to a note, conversation, discussion. Resolve, mark done, reopen, show resolved. Assign a note to a collaborator, assignee. Edit or delete your reply. Author who wrote it.', url: 'script-notes.html#threads' },
    { page: 'Script Notes', title: 'Mentioning Someone', section: 'Mentions', text: 'At mention a collaborator @name. For me filter, assigned to me, mentions me. Notify tag a person.', url: 'script-notes.html#mentions' },
    { page: 'Script Notes', title: 'Notes in a Collaboration Session', section: 'Collaboration', text: 'Replies and notes posted at the same time by collaborators are both kept. Deleted notes and replies stay deleted. Resolve while someone replies reopens. Simultaneous edits, conflict, merge, lost reply. Older versions.', url: 'script-notes.html#notes-collab' },

    // Script Statistics & Timing
    { page: 'Script Statistics & Timing', title: 'Writing Goals & Sprints', section: 'Goals', text: 'Writing goals daily word goal session goal pages. Draft target deadline due date pages per day words per day. Sprint timer no backspace. Words written per day history calendar heat map streak. Progress ring status bar. Stored on this device only.', url: 'script-statistics.html#writing-goals' },
    { page: 'Script Statistics & Timing', title: 'Script Statistics & Timing', section: '', text: 'Analyze screenplay charts dialogue breakdowns runtime estimates. Tools script statistics menu.', url: 'script-statistics.html' },
    { page: 'Script Statistics & Timing', title: 'Script Health: script length', section: 'Script Health', text: 'Script length page count check range minimum maximum pages Typical lengths half-hour single-cam multi-cam one-hour network cable streaming animation 11 22 minutes contest range lighter warning Edit Document Format.', url: 'script-statistics.html#script-health' },
    { page: 'Script Statistics & Timing', title: 'Script Health: action lines', section: 'Script Health', text: 'Action line check style begins to starts to we see we hear beat pause parenthetical dense paragraph many images description English off by default.', url: 'script-statistics.html#action-lines' },
    { page: 'Script Statistics & Timing', title: 'Overview Cards', section: 'Overview', text: 'Pages scenes characters words. Total page count estimated runtime. Average scene length. Dialogue lines word count per page.', url: 'script-statistics.html#overview' },
    { page: 'Script Statistics & Timing', title: 'Dialogue Distribution', section: 'Dialogue', text: 'Dialogue distribution bar chart per character. Word count percentage lines scenes role. Character highlight color.', url: 'script-statistics.html#dialogue-distribution' },
    { page: 'Script Statistics & Timing', title: 'Gender Analysis', section: 'Gender', text: 'Gender analysis donut pie chart. Dialogue split by gender male female non-binary. Highland gender analysis tool.', url: 'script-statistics.html#gender-analysis' },
    { page: 'Script Statistics & Timing', title: 'Scene Breakdown', section: 'Breakdown', text: 'Scene breakdown interior exterior INT EXT. Day night time of day. Scene length distribution histogram. Top locations frequency.', url: 'script-statistics.html#scene-breakdown' },
    { page: 'Script Statistics & Timing', title: 'Pacing Chart', section: 'Pacing', text: 'Pacing chart dialogue versus action density. Area chart rhythm peaks valleys. Dialogue-heavy action-heavy sections.', url: 'script-statistics.html#pacing' },
    { page: 'Script Statistics & Timing', title: 'Character Presence Map', section: 'Presence', text: 'Character presence map heatmap grid dialogue chart. Rows characters columns scenes. Who appears where. Speeches words per scene. Longest absence, protagonist disappearing stretches. Order first last appearance most dialogue name. Show everyone.', url: 'script-statistics.html#character-presence' },
    { page: 'Script Statistics & Timing', title: 'Character Interactions', section: 'Interactions', text: 'Character interactions relationships matrix grid pairs. Which characters share scenes, speak together. Scenes together, exchanges, conversation, first scene together. Never in a scene together, hero villain never meet.', url: 'script-statistics.html#character-interactions' },
    { page: 'Script Statistics & Timing', title: 'Day Out of Days', section: 'Reports', text: 'Day Out of Days DOOD cast shoot days start work hold finish SW W WF SWF H shooting schedule production report CSV PDF.', url: 'script-statistics.html#reports' },
    { page: 'Script Statistics & Timing', title: 'Bechdel Test', section: 'Reports', text: 'Bechdel test report two named women talk to each other not about a man gender character profile female pass fail scenes.', url: 'script-statistics.html#reports' },
    { page: 'Script Statistics & Timing', title: 'Representation and First Appearances', section: 'Reports', text: 'Representation report diversity gender ethnicity disability custom character fields dialogue share screen time share. First appearances first scene first line speaks silent Reports CSV PDF.', url: 'script-statistics.html#reports' },
    { page: 'Script Statistics & Timing', title: 'Word Usage and Repeated Phrases', section: 'Reports', text: 'Word usage overused words frequency vocabulary repeated phrases repetition dialogue action said most by Reports CSV PDF.', url: 'script-statistics.html#reports' },
    { page: 'Script Statistics & Timing', title: 'Breakdown Sheets', section: 'Breakdown Sheets', text: 'Breakdown sheets one page per scene production cast costumes props tagged elements location time of day eighths File Export PDF.', url: 'script-statistics.html#breakdown-sheets' },
    { page: 'Script Statistics & Timing', title: 'Scheduling File for Movie Magic and Gorilla', section: 'Scheduling File', text: 'Scheduling export .sex Movie Magic Scheduling MMS Gorilla import breakdown sheets tags cast eighths Boneyard stripboard File Export.', url: 'script-statistics.html#scheduling-file' },
    { page: 'Script Statistics & Timing', title: 'Reports', section: 'Reports', text: 'Tools Analytics Reports. Scene report, character report, location report, cast report, breakdown report of tagged props costumes, notes report, open notes with replies and resolved status. Export CSV spreadsheet scheduling, export PDF. Eighths of a page.', url: 'script-statistics.html#reports' },
    { page: 'Script Statistics', title: 'Strips, Drag and Drop, and Banners', section: 'Shooting Schedule', text: 'Stripboard strip colours interior exterior day night drag and drop scenes between shoot days banner company move lunch end of day.', url: 'script-statistics.html#stripboard' },
    { page: 'Script Statistics', title: 'Call Sheets', section: 'Shooting Schedule', text: 'Call sheet shoot day crew call time notes weather hospital cast numbers scenes locations address contact Location Profiles export PDF.', url: 'script-statistics.html#call-sheets' },
    { page: 'Script Statistics', title: 'Shooting Schedule', section: 'Script Statistics', text: 'Shooting schedule shoot days stripboard shooting order eighths pages per day date cast silent scenes not scheduled export CSV PDF production plan.', url: 'script-statistics.html#shooting-schedule' },
    { page: 'Script Statistics & Timing', title: 'Script Timing', section: 'Timing', text: 'Estimated runtime screenplay. One page one minute. Printed lines white space blank lines. Story time without end credits. Status bar Est runtime. Scene navigator timing badge.', url: 'script-statistics.html#timing' },
    { page: 'Script Statistics & Timing', title: 'Genre & Pacing', section: 'Pacing', text: 'Genre pacing brisk standard measured slow-burn contemplative. Runtime estimate multiplier. Genres tags custom genre. Format menu Genre & Pacing. Saved with script.', url: 'script-statistics.html#genre-pacing' },
    { page: 'Script Statistics & Timing', title: 'Per-Scene Timing', section: 'Scene Timing', text: 'Per-scene timing badge color coded. Green normal yellow long red very long. Scene navigator timing column.', url: 'script-statistics.html#scene-timing' },
    { page: 'Script Statistics & Timing', title: 'Timing Report', section: 'Report', text: 'Timing report table all scenes. Dialogue action estimate cumulative total. Override manual timing. Runtime total.', url: 'script-statistics.html#timing-report' },

    // Tags & Entities
    { page: 'Tags & Entities', title: 'Tags & Entities', section: '', text: 'Production tags props costumes VFX stunts. Production breakdown tagging. Entity-based reusable items.', url: 'tags.html' },
    { page: 'Tags & Entities', title: 'Tag Categories', section: 'Categories', text: 'Cast extras stunts vehicles props special effects costumes makeup hair animals music sound set dressing greenery special equipment security additional labor VFX. 18 built-in categories. Custom categories.', url: 'tags.html#categories' },
    { page: 'Tags & Entities', title: 'Entities', section: 'Entities', text: 'Entity reusable item. Create once use many scenes. Trackable every scene appearance. Annotatable notes. Red jacket continuity.', url: 'tags.html#entities' },
    { page: 'Tags & Entities', title: 'Tagging Workflow', section: 'Workflow', text: 'Select text. Choose category props. Create or select entity. Highlighted with category color. Tag highlights toggle.', url: 'tags.html#tagging-workflow' },

    // Locations
    { page: 'Scene Details', title: 'Scene Details', section: '', text: 'Scene Details panel View Panels follows the cursor. Scene the cursor is in synopsis location look setting characters costumes tags shots. Previous next scene.', url: 'scene-details.html' },
    { page: 'Scene Details', title: 'Costumes in a Scene', section: 'Costumes', text: 'What each character wears in this scene in order. Costume change during the scene when does the change happen. New costume. Reorder remove. People who do not speak present non-speaking extras.', url: 'scene-details.html#costumes' },
    { page: 'Scene Details', title: 'Voice Notes', section: 'Voice Notes', text: 'Voice note voice memo record recording microphone audio file on a scene play transcribe write it out text dictation Whisper m4a mp3.', url: 'scene-details.html#voice-notes' },
    { page: 'Scene Details', title: 'Status and Scene Fields', section: 'Status', text: 'Scene status Outline First Draft Revised Locked scene fields POV point of view choice character text. Edit statuses and fields restore defaults undo. Navigator status filter. Scene Status report index cards. Read-only viewer suggest.', url: 'scene-details.html#status-fields' },
    { page: 'Scene Details', title: 'Story Day', section: 'Story Day', text: 'Story day DAY 1 NIGHT 1 timeline continuity same as before next day costumes Story Days report change of costume.', url: 'scene-details.html#story-day' },
    { page: 'Scene Details', title: 'Date in the Story and Ages', section: 'Ages', text: 'Character age in each scene date of birth birthday born year flashback 1994 heading date in the story how old casting younger older Character Ages report breakdown sheets.', url: 'scene-details.html#story-date' },
    { page: 'Scene Details', title: 'Shot List', section: 'Shots', text: 'Shot list report every shot scene by scene characters costumes tagged print export CSV PDF.', url: 'scene-details.html#shots' },
    { page: 'Scene Details', title: 'Camera Details and Storyboard Frames', section: 'Shots', text: 'Shot size ECU CU MCU MS wide long shot over the shoulder POV insert two-shot. Camera angle high low overhead Dutch. Movement pan tilt dolly tracking crane handheld Steadicam zoom drone. Lens setup time minutes total. Storyboard frame picture sketch image per shot. Shot list report PDF frames.', url: 'scene-details.html#shot-details' },
    { page: 'Scene Details', title: 'Location and Look', section: 'Location', text: 'Location card look as the heading says day night. Setting in this scene what is different. Add location to Location Profiles.', url: 'scene-details.html#location' },
    { page: 'Scene Details', title: 'Shots', section: 'Shots', text: 'Shot lines in the scene with references location look characters costume per shot. Add-on buttons make clip video.', url: 'scene-details.html#shots' },
    { page: 'Scene Details', title: 'Tagged in This Scene', section: 'Tags', text: 'Production tags in the scene by category props set dressing sound.', url: 'scene-details.html#tags' },
    { page: 'Scene Details', title: 'Storyboard', section: 'Storyboard', text: 'Storyboard frames pictures sketches per scene and per shot. Add frame, caption, reorder, remove. Shot list images. Never printed with the script; export the storyboard as a PDF.', url: 'scene-details.html#storyboard' },
    { page: 'Location Profiles', title: 'Location Profiles', section: '', text: 'Auto-extracted locations scene headings. Batch rename. Location groups. Shooting schedule.', url: 'locations.html' },
    { page: 'Location Profiles', title: 'Location Groups', section: 'Groups', text: 'Location name. Number of scenes. Expandable list scenes. Click scene jump editor.', url: 'locations.html#location-groups' },
    { page: 'Location Profiles', title: 'Batch Rename', section: 'Rename', text: 'Rename location entire script. Click rename button. New location name. Every scene heading updated. Coffee shop to bistro.', url: 'locations.html#batch-rename' },
    { page: 'Location Profiles', title: 'Location Profiles', section: 'Database', text: 'Location Profiles panel Location Database. View Panels Location Profiles. Details Production Scenes tabs. New location by hand. Rename Delete. Discover locations from scene headings. Full name type address contact availability notes aliases tags. Saved with the project.', url: 'locations.html#location-database' },
    { page: 'Location Profiles', title: 'Map', section: 'Map', text: 'Location map picture town plan floor plan fantasy world map. Pin a location. Move remove pin. Drag arrow keys. Zoom. Scenes set there. Open its map. Shown on. Replace picture. Remove map.', url: 'locations.html#map' },
    { page: 'Location Profiles', title: 'Reference Images', section: 'Images', text: 'Location reference images photos scouting concept art. Upload image. From assets. Main image thumbnail. Remove image.', url: 'locations.html#location-images' },
    { page: 'Location Profiles', title: 'Looks', section: 'Looks', text: 'Location looks day night dressed for the party after the fire reference image per look. Scenes choose a look. Time of day heading picks look automatically. What it looks like description.', url: 'locations.html#looks' },
    { page: 'Location Profiles', title: 'Scenes at a Location', section: 'Scenes', text: 'Every scene set at a location aliases. Look per scene. Setting in this scene note. Who is here costumes. Continuity shooting schedule.', url: 'locations.html#scenes-tab' },
    { page: 'Location Profiles', title: 'Smart Parsing', section: 'Parsing', text: 'INT EXT prefixes normalized. Time of day morning evening continuous later. Sub-locations house kitchen.', url: 'locations.html#smart-parsing' },

    // Revision Mode
    { page: 'Revision Mode', title: 'Revision Mode & Track Changes', section: '', text: 'Mark revisions compare script versions. Inline diff green red highlighting.', url: 'revision-mode.html' },
    { page: 'Revision Mode', title: 'Revision Mode', section: 'Revision', text: 'Production tool multiple drafts. Enable Tools Production menu. Edits marked asterisk star right margin revised line. Typed pasted text deleted joined split element change.', url: 'revision-mode.html#revision-mode' },
    { page: 'Revision Mode', title: 'Revision Colors', section: 'Revision', text: 'Revision color White Blue Pink Yellow Green Goldenrod Buff Salmon Cherry second round. Next revision color sequence. Show revision colors on screen. Header footer revision field.', url: 'revision-mode.html#revision-colors' },
    { page: 'Revision Mode', title: 'Clear Revision Marks', section: 'Revision', text: 'Clear remove all revision marks asterisks new draft undo.', url: 'revision-mode.html#clear-revisions' },
    { page: 'Revision Mode', title: 'Revisions Saved and Exported', section: 'Revision', text: 'Saved with script reopen collaboration shared. PDF print asterisks margin. Final Draft fdx RevisionID revisions list import read back. Word docx mark paragraph. Fountain note mark. Fade In osf revision table.', url: 'revision-mode.html#revisions-saved' },
    { page: 'Revision Mode', title: 'Choosing the Mark', section: 'Revision', text: 'Revision settings custom mark character asterisk plus hash per revision mark each round different mark.', url: 'revision-mode.html#revision-settings' },
    { page: 'Revision Mode', title: 'Colored Pages and Revised Pages Only', section: 'Revision', text: 'Print revised pages on colored paper tint page color PDF print export revised pages only send cast crew.', url: 'revision-mode.html#revised-pages' },
    { page: 'Revision Mode', title: 'Locked Pages', section: 'Revision', text: 'Lock pages unlock pages A pages B pages 12A A1 page numbers fixed overflow spill deleted page combined 12-13 header footer page label.', url: 'revision-mode.html#locked-pages' },
    { page: 'Revision Mode', title: 'Locked Scene Numbers and OMITTED Scenes', section: 'Revision', text: 'Lock scene numbers A numbers 12A A1 inserted scene duplicate number hidden scene numbers kept omit scene OMITTED heading.', url: 'revision-mode.html#scene-numbers' },
    { page: 'Revision Mode', title: 'Track Changes', section: 'Track Changes', text: 'Compare current script checked-in version. Green highlighted new text additions. Red strikethrough deleted text. Inline diff word-level. Continue editing while viewing.', url: 'revision-mode.html#track-changes' },
    { page: 'Revision Mode', title: 'Compare Versions', section: 'Compare', text: 'View track changes since last check-in. Compare with version select specific. View menu.', url: 'revision-mode.html#compare-versions' },

    // Collaboration
    { page: 'Collaboration', title: 'Writing Together With an Invite Code', section: 'Invite Codes', text: 'Invite code co-write cowrite no account without signing in sign up end-to-end encrypted encryption private server cannot read. Create code copy code join revoke. Co-Edit Read Only. Server does not offer invite codes. Limit how many codes. Leaked code, revoke, keep private.', url: 'collaboration.html#invite-codes' },
    { page: 'Collaboration', title: 'Following the Host', section: 'During a Session', text: 'Host opens another script guests follow taken to it automatically switch scripts. Guests not signed in invite link enough. Invite link collaboration server Settings different server. Cannot follow told why new link server unreachable previous script.', url: 'collaboration.html#follow-host' },
    { page: 'Collaboration', title: 'Sharing a Reader Copy', section: 'Collaboration', text: 'Reader copy share link readers feedback notes on a paragraph frozen draft read in browser without account revoke stop sharing link stops working.', url: 'collaboration.html#reader-copies' },
    { page: 'Collaboration', title: 'Who Wrote What', section: 'During a Session', text: 'Who wrote what authorship author colours colors collaborator name shade each person text own colour highlight. View Highlights. Legend. Same colour every device. Not exported or printed odraft keeps names.', url: 'collaboration.html#who-wrote-what' },
    { page: 'Collaboration', title: 'Suggest Mode', section: 'During a Session', text: 'Suggest mode suggesting suggest changes suggestions track changes propose edits accept reject accept all reject all review suggestions panel. Suggest permission invite suggester cannot turn off server checks refused disconnected. Words typed underlined green deleted struck through red. New line join type change was Action. Withdraw my suggestion. Formatting cannot be suggested line break. Revision mode accepted. Exports leave suggestions out odraft keeps them.', url: 'collaboration.html#suggest-mode' },
    { page: 'Collaboration', title: 'Ending a Session', section: 'End Session', text: 'End Session collaboration bar revoke all invites Share dialog. Collaborators disconnected every script the session used. Session has ended message instead of reconnecting. Guest close tab leave.', url: 'collaboration.html#end-session' },

    // Managing Projects
    { page: 'Managing Projects', title: 'Managing Projects', section: '', text: 'Organize screenplays scripts assets. Projects screen home base. Create project properties.', url: 'projects.html' },
    { page: 'Managing Projects', title: 'Treatments as E-Books', section: 'Inside a Project', text: 'EPUB e-book ebook export treatment novel manuscript prose outline series bible e-reader Kindle Kobo Apple Books chapters Heading 1 table of contents.', url: 'projects.html#treatment-epub' },
    { page: 'Managing Projects', title: 'Ideas Tab: the Idea Inbox', section: 'Inside a Project', text: 'Idea inbox ideas tab jot write down quick capture unsorted file under a scene episode script voice speak dictation phone.', url: 'projects.html#ideas-tab' },
    { page: 'Managing Projects', title: 'Projects Screen', section: 'Screen', text: 'Projects list title creation date modification date status. Sort by custom order title created modified. Drag drop arrange.', url: 'projects.html#projects-screen' },
    { page: 'Managing Projects', title: 'Exporting and Importing a Project', section: 'Export', text: 'Export project zip archive import project move to another device computer account backup copy. Scripts notes tags images color pin order properties. File library research documents reference images. Location Database locations. Version history check-ins include. Could not read left out. Duplicate scripts meta json.', url: 'projects.html#export-import-project' },
    { page: 'Managing Projects', title: 'Project Properties', section: 'Properties', text: 'Genre logline synopsis author contact copyright draft language format production company director producer status target length notes. Metadata.', url: 'projects.html#project-properties' },
    { page: 'Managing Projects', title: 'Registration & Legal', section: 'Legal', text: 'WGA registration number date. Copyright registration year. Agent manager contact. Submission log tracking. Rights management.', url: 'projects.html#registration-legal' },
    { page: 'Managing Projects', title: 'Submission Log', section: 'Submissions', text: 'Submission log table date submitted to type status notes. Track script submissions. Add remove entries.', url: 'projects.html#submission-log' },
    { page: 'Managing Projects', title: 'Organizing Projects', section: 'Organize', text: 'Color coding visual. Pinning important top list. Drag drop custom order rearrange.', url: 'projects.html#organize' },
    { page: 'Managing Projects', title: 'Scripts Tab', section: 'Scripts', text: 'Create new scripts. Open script editor. Sort scripts title date size page count. Pin color-code delete scripts.', url: 'projects.html#scripts-tab' },
    { page: 'Managing Projects', title: 'Deleting a Project', section: 'Delete', text: 'Delete project remove trash local cloud this device OpenDraft Cloud. More actions three dot menu. Manage Projects file menu tools menu. Cannot be undone. Empty project last script deleted keep project.', url: 'projects.html#delete-project' },
    { page: 'Managing Projects', title: 'Deleting a Script', section: 'Delete', text: 'Delete script draft remove trash. File Delete Script type name to confirm. Three dot menu project. Also delete file from disk. Cloud every device. Cannot be undone. Greyed out disabled.', url: 'projects.html#delete-script' },
    { page: 'Managing Projects', title: 'Assets Tab', section: 'Assets', text: 'Upload files drag drop. Images documents videos. Tag assets organize. Preview images videos. Download filter search. Reference materials mood boards.', url: 'projects.html#assets-tab' },

    // Version History
    { page: 'Version History', title: 'Comparing with a File', section: 'Compare with File', text: 'Compare with File draft sent back co-writer producer Final Draft PDF Word Fountain diff what changed added cut rewritten moved without opening. File Versions.', url: 'version-history.html#compare-file' },
    { page: 'Version History', title: 'Version History', section: '', text: 'Check in drafts compare versions restore previous work. Built-in version control Git. Time machine screenplay.', url: 'version-history.html' },
    { page: 'Version History', title: 'Every Line’s History', section: 'Version History', text: 'Paragraph history line history selected paragraph checkpoints earlier text restore this text undo Edit menu right-click older versions of a line.', url: 'version-history.html#paragraph-history' },
    { page: 'Version History', title: 'Lines You Cut', section: 'Version History', text: 'Cut lines deleted text removed dialogue scene find put back restore moved brought back earlier wording history checkpoints.', url: 'version-history.html#cut-lines' },
    { page: 'Version History', title: 'Checking In', section: 'Check In', text: 'File check in. Brief message describe changes. Finished scene rewrite. Snapshot saved version.', url: 'version-history.html#check-in' },
    { page: 'Version History', title: 'Viewing History', section: 'View', text: 'File version history. Versions tab project view. Message date author. Relative time hours ago.', url: 'version-history.html#view-history' },
    { page: 'Version History', title: 'Restoring a Version', section: 'Restore', text: 'Go back previous version. Find version restore button. Script updated match. New version created. Safe undo restore. Does not delete history.', url: 'version-history.html#restore' },
    { page: 'Version History', title: 'Deleting a Version', section: 'Delete', text: 'Delete version remove checkpoint clean up history. Scripts and other versions unchanged. Cannot be undone.', url: 'version-history.html#delete' },
    { page: 'Formatting', title: 'Custom Elements', section: 'Custom Elements', text: 'Custom element. Add your own element type sound effect lyric insert flashback. Template editor new element. Element menu Enter.', url: 'formatting.html#custom-elements' },
    { page: 'Version History', title: 'Save vs Check In', section: 'Save vs Check In', text: 'Save Cmd S disk frequently. Check in named version snapshot milestones. Finished scene end session before major changes.', url: 'version-history.html#save-vs-checkin' },
    { page: 'Version History', title: 'Backups', section: 'Backups', text: 'Backups ordinary files outside database survive data loss. Backup vs version history difference. See Backups and Recovery page.', url: 'version-history.html#backups' },

    // Backups & Recovery
    { page: 'Backups & Recovery', title: 'Backups & Recovery', section: '', text: 'Automatic backups timestamped copies folder you choose desktop iPad iPhone Android. Outside app database survive data loss. Recover unsaved work crash.', url: 'backups.html' },
    { page: 'Backups & Recovery', title: 'What Backups Are', section: 'What Backups Are', text: 'Timestamped copies odraft file notes tags beats characters images. Outside database. Difference from version history checkpoints project.', url: 'backups.html#what-are-backups' },
    { page: 'Backups & Recovery', title: 'Turning Backups On', section: 'Turn On', text: 'File backups backup settings. Browse folder use default Documents OpenDraft Backups desktop. Choose folder iPad iPhone Android Files iCloud Drive Google Drive Dropbox. Back up my work automatically tick. First copy written immediately. Folder writable status.', url: 'backups.html#turn-on' },
    { page: 'Backups & Recovery', title: 'Backup Settings', section: 'Settings', text: 'Back up every 5 10 15 30 60 minutes interval. Keep most recent per script retention all backups. Include images. Also back up documents not saved yet unsaved. Copy written when you leave the app mobile suspend.', url: 'backups.html#settings' },
    { page: 'Backups & Recovery', title: 'Where Backups Are Written', section: 'Where', text: 'Project folder inside chosen folder. Unfiled Documents. Filename title date time manual. Same naming every platform Mac iPad restore. OneDrive Dropbox iCloud cloud sync warning.', url: 'backups.html#where' },
    { page: 'Backups & Recovery', title: 'Back Up Now', section: 'Back Up Now', text: 'File backups back up now manual snapshot immediately no dialog. Never deleted retention limit. Before risky rewrite. Difference from export odraft.', url: 'backups.html#back-up-now' },
    { page: 'Backups & Recovery', title: 'Recovering A Backup', section: 'Recover', text: 'File backups recover backup. Grouped by script preview. Open as new script. Replace current script confirmation safety copy. Import from a file. Delete. Reveal desktop finder explorer.', url: 'backups.html#recover' },
    { page: 'Backups & Recovery', title: 'Recovering Unsaved Work', section: 'Unsaved', text: 'Recover unsaved changes prompt restore discard. Crash force quit app killed. Snapshot per window. Asked once per launch. Last saved version untouched.', url: 'backups.html#unsaved' },
    { page: 'Backups & Recovery', title: 'Backup Problems', section: 'Troubleshooting', text: 'Folder not found create it. Cannot write here permission Android choose folder again. Automatic backups paused resume. OneDrive warning cloud sync.', url: 'backups.html#troubleshooting' },

    // Import & Export
    { page: 'Import & Export', title: 'Import & Export', section: '', text: 'Final Draft Fountain PDF RTF plain text formats. Import export save as.', url: 'import-export.html' },
    { page: 'Import & Export', title: 'PDF (.pdf)', section: 'Importing Scripts', text: 'Import a screenplay PDF. Reads elements from indents: scene headings, action, character, parenthetical, dialogue, transition. Scene numbers, title page, dual dialogue, MORE CONTD joined. Scanned PDF cannot be imported. Password protected.', url: 'import-export.html#import-pdf' },
    { page: 'Import & Export', title: 'Checking a PDF Import (Import Preview)', section: 'Importing Scripts', text: 'Import preview before importing PDF. Fix misread misclassified lines elements in bulk. Select shift-click range, Cmd Ctrl click, checkbox. Same type, same indent select all lines like this. Set type change element keys 1-8. Show changed lines filter. Undo revert all. Cancel leaves open script unchanged. Phone tablet Range select.', url: 'import-export.html#import-pdf-preview' },
    { page: 'Import & Export', title: 'Rich Text Format (.rtf)', section: 'Importing Scripts', text: 'Import RTF rich text screenplay Final Draft Movie Magic Fade In Word. Reads elements from indents tabs alignment spacing page breaks like a PDF. Title page. Import preview. Not opened from the file manager.', url: 'import-export.html#import-rtf' },
    { page: 'Import & Export', title: 'PDF with a Watermark or Password', section: 'Exporting Scripts', text: 'Watermark CONFIDENTIAL recipient name one copy per recipient zip. Password to open, allow printing, allow copying text. Encryption security leak.', url: 'import-export.html#export-pdf-secure' },
    { page: 'Import & Export', title: 'Submission Package', section: 'Exporting Scripts', text: 'Submission package query letter one-page summary one-pager logline comparable titles comps synopsis about the writer bio agent manager representation contest fellowship anonymous blind read recipient watermark ZIP submission log', url: 'import-export.html#export-submission' },
    { page: 'Import & Export', title: 'Submitting a Play', section: 'Exporting Scripts', text: 'Play stage theatre theater contest festival cover letter production resume playwright CV productions workshops readings awards publications production history running time speaking characters submission package', url: 'import-export.html#export-submission-play' },
    { page: 'Import & Export', title: 'Querying a Novel', section: 'Exporting Scripts', text: 'Novel book manuscript literary agent query letter synopsis first chapters first pages sample opening word count Word PDF plain text paste submission package', url: 'import-export.html#export-submission-novel' },
    { page: 'Projects', title: 'Exporting Several Scripts', section: 'Projects', text: 'Export Scripts batch several scripts at once PDF Final Draft fdx OpenDraft odraft ZIP season episodes own settings page size format unique file names', url: 'projects.html#export-scripts' },
    { page: 'Projects', title: 'Renaming Across Scripts', section: 'Projects', text: 'Rename Across Scripts character location every script project recast change name cues scene headings mentions profile relationships Cast tags Location Database alias Revision Mode Versions undo', url: 'projects.html#rename-across-scripts' },
    { page: 'Projects', title: 'Importing Scripts into a Project', section: 'Inside a Project', text: 'Import several files batch folder Add Files Add Folder Final Draft Fountain Word PDF RTF WriterDuet Celtx Highland review import as read retry failed not a script file open', url: 'projects.html#import-scripts' },
    { page: 'Import & Export', title: 'Sides & Selected Pages', section: 'Exporting Scripts', text: 'Sides for actors audition shoot day. Chosen scenes cross out rest of page. Pages with a character, location, tag. Keep page numbers scene numbers. Print character pages. Two pages per sheet 2-up two-up landscape side by side on set.', url: 'import-export.html#export-sides' },
    { page: 'Import & Export', title: 'Highlight Character Lines', section: 'Exporting Scripts', text: 'Highlight lines of a character actor dialogue cue parenthetical highlighter colour yellow PDF sides print actor copy.', url: 'import-export.html#highlight-characters' },
    { page: 'Import & Export', title: 'Printing', section: 'Printing', text: 'File Print command P print screenplay. Prints the PDF same pages as export matches screen. Desktop opens PDF in system viewer Preview. Browser print dialog. iPhone iPad share sheet AirPrint. Android print dialog save as PDF.', url: 'import-export.html#print' },
    { page: 'Import & Export', title: 'Printing selected pages', section: 'Printing', text: 'File Print Selected Pages print sides only pages with a character location tag. Print button Sides dialog. Two pages per sheet 2-up. Desktop PDF viewer browser print dialog iPhone iPad share sheet AirPrint Android print dialog. Always printed from the PDF.', url: 'import-export.html#print-selected' },
    { page: 'Import & Export', title: 'Printing the page instead', section: 'Printing', text: 'Settings Printing print the PDF switch option desktop browser. Turn off to use the browser print dialog on the page, margins scaling controls. Browser decides page breaks may not match editor. Not shown on iPad iPhone Android.', url: 'import-export.html#print-via-pdf' },
    { page: 'Import & Export', title: 'Import Final Draft', section: 'Import FDX', text: 'Import Final Draft FDX. Preserves screenplay elements formatting character profiles highlighting page layout.', url: 'import-export.html#import-fdx' },
    { page: 'Import & Export', title: 'Import Fountain', section: 'Import Fountain', text: 'Import Fountain format. Open plain-text markup screenwriting. Free tools.', url: 'import-export.html#import-fountain' },
    { page: 'Import & Export', title: 'Import Highland', section: 'Import Highland', text: 'Import Highland highland file Highland 2 Highland Pro. Zipped TextBundle Fountain inside. Title page scene numbers dual dialogue sections notes. Bin sprints gender analysis images not imported.', url: 'import-export.html#import-highland' },
    { page: 'Import & Export', title: 'Import WriterDuet', section: 'Import WriterDuet', text: 'Import WriterDuet WriterSolo wdz file. Scene headings action character dialogue parenthetical transition shot notes acts bold italic underline page breaks title page. Dual dialogue scene numbers comments not imported export fdx instead.', url: 'import-export.html#import-wdz' },
    { page: 'Import & Export', title: 'Import Celtx', section: 'Import Celtx', text: 'Import Celtx celtx project file desktop. Film AV stage play theatre radio comic scripts. Title page byline scene numbers page breaks bold italic underline. Several scripts first imported. Celtx web app export fdx PDF.', url: 'import-export.html#import-celtx' },
    { page: 'Import & Export', title: 'Import Scrivener', section: 'Import Scrivener', text: 'Import Scrivener scriv scrivx project Draft folder binder order Include in Compile. Desktop pick scriv folder. Web mobile zip the scriv folder compress. Read like RTF Import Preview script mode.', url: 'import-export.html#import-scrivener' },
    { page: 'Import & Export', title: 'Open A File Where It Lives', section: 'Open In Place', text: 'Open file from disk open from files. Edit fdx fountain fadein osf odraft txt in place. Save writes back to original file iCloud Drive Google Drive Dropbox. Double click Finder Explorer stays attached. Save As lossless odraft copy.', url: 'import-export.html#open-in-place' },
    { page: 'Import & Export', title: 'Export to Fade In', section: 'Export Fade In', text: 'File export Fade In fadein. Open Screenplay Format archive Fade In 3 4. Elements custom styles bold italic underline strikethrough colour highlighting fonts page breaks scene numbers synopses dual dialogue title page. Notes tags beats not included.', url: 'import-export.html#export-fadein' },
    { page: 'Import & Export', title: 'Export to Word', section: 'Export Word', text: 'File export Microsoft Word docx formatted document share.', url: 'import-export.html#export-docx' },
    { page: 'Import & Export', title: 'Export to OpenDocument', section: 'Export ODT', text: 'File export OpenDocument Text odt LibreOffice OpenOffice Google Docs paragraph styles scene heading dialogue title page header footer.', url: 'import-export.html#export-odt' },
    { page: 'Import & Export', title: 'Export to OpenDraft (.odraft)', section: 'Export OpenDraft', text: 'File export OpenDraft odraft lossless complete copy notes tags beats character profiles images. Move between machines. Same format as backups.', url: 'import-export.html#export-odraft' },
    { page: 'Import & Export', title: 'Export as PDF', section: 'Export PDF', text: 'Save as PDF Cmd P. Industry-standard formatting. Turn off note tag highlights before exporting. Bookmarks scenes acts sidebar title author language metadata.', url: 'import-export.html#export-pdf' },
    { page: 'Import & Export', title: 'PDF Export Options', section: 'Export PDF', text: 'Export PDF dialog scene range from to pick scenes search all none title page page numbers scene numbers one scene per page watermark CONFIDENTIAL partial export first pages excerpt Black List 90 100 pages', url: 'import-export.html#export-pdf-options' },
    { page: 'Import & Export', title: 'Scripts in Other Languages', section: 'Export PDF', text: 'PDF export Tamil Hindi Marathi Nepali Bengali Gujarati Punjabi Odia Telugu Kannada Malayalam Sinhala Indian Indic scripts letters joined vowel signs conjuncts. Cyrillic Russian Greek Armenian Georgian. Hebrew Arabic right to left. Thai. Chinese Japanese Korean CJK font download internet first export. Copy search text in PDF. Unsupported writing system Lao Tibetan Myanmar Khmer Ethiopic garbled gibberish.', url: 'import-export.html#export-pdf-languages' },
    { page: 'Import & Export', title: 'Export as Final Draft', section: 'Export FDX', text: 'Save as Final Draft FDX file. Preserves character profiles tag categories entities.', url: 'import-export.html#export-fdx' },
    { page: 'Import & Export', title: 'Export as Fountain', section: 'Export Fountain', text: 'Save as Fountain plain-text format. Compatible any Fountain editor version control.', url: 'import-export.html#export-fountain' },

    { page: 'Writing Your Screenplay', title: 'Handwriting with an Apple Pencil', section: 'Handwriting', text: 'Apple Pencil Scribble iPad handwriting input box. Edit menu Handwriting three-finger context menu. Write with pencil insert at cursor. Replaces selection. Floating panel stays open drag by title bar move insertion point tap script preview clear close. Scribble overwrites deletes existing text middle of screenplay cramped small writing area. Safe large writing box. Resize panel corner drag bigger smaller remembered. Buttons become icons narrow compact. Transparency opacity see through panel writing area settings gear. Ink colour color blue red green purple legible. Script does not scroll move on insert stays put.', url: 'writing-screenplay.html#handwriting' },
    { page: 'Writing Your Screenplay', title: 'Adjusting a selection on iPad', section: 'Handwriting', text: 'iPad iPadOS text selection handles grabbers drag either end widen narrow selection. Press and hold select word. Drag past the other reverses. Highlight stays visible while using a menu or when the keyboard appears and disappears.', url: 'writing-screenplay.html#ipad-selection' },
    { page: 'Formatting', title: 'Hook and Paywall Markers', section: 'Vertical Series', text: 'Vertical series micro drama episode markers. Mark as Hook, cliffhanger, opening beat. Paywall Before This Episode, free and paid episodes. Edit menu Episode Markers, right-click. Badge in margin bolt padlock. Episodes report running time hooks.', url: 'formatting.html#episode-markers' },
    { page: 'Writing Your Screenplay', title: 'Alternates', section: 'Alternates', text: 'Alternate lines alternative versions of dialogue or action. Add Alternate right-click. Margin chip 2/3 arrows next previous version. Delete this version, keep only this version. Only the version showing prints and exports. Alt lines takes options.', url: 'writing-screenplay.html#alternates' },
    { page: 'Writing Your Screenplay', title: 'Remove Elements', section: 'Remove Elements', text: 'Remove elements of a type: strip all parentheticals, notes, transitions, images, actions. Dialogue only copy for table read. Delete all of one element type at once, undo.', url: 'writing-screenplay.html#remove-elements' },
    { page: 'Writing Your Screenplay', title: 'Alternates for a Whole Scene', section: 'Alternates', text: 'Scene alternates alternative versions of a whole scene rewrite. Add Scene Alternate right-click Alternates menu. Chip above scene heading Scene 2/3 arrows. Next previous scene alternate, delete this scene version, keep only this scene version. Only the version showing prints exports page count navigator. Scene number stays locked numbering. Undo.', url: 'writing-screenplay.html#scene-alternates' },

    // Format Compatibility
    { page: 'Format Compatibility', title: 'Format Compatibility', section: '', text: 'What each screenplay element becomes when exported. Lossy conversion round trip. Which elements are lost changed converted flattened. Element mapping table fdx fountain docx osf fadein odraft.', url: 'format-compatibility.html' },
    { page: 'Format Compatibility', title: 'Element Mapping', section: 'Element Mapping', text: 'Mapping table OpenDraft element Final Draft Fade In OSF Word docx Fountain. Scene heading action character dialogue parenthetical transition lyrics shot general new act end of act show episode cast list section note synopsis dual dialogue AV images.', url: 'format-compatibility.html#element-mapping' },
    { page: 'Format Compatibility', title: 'Bookmarks, Alternates, Plotlines and Note Threads', section: 'Bookmarks & Alternates', text: 'Bookmarks exported to Final Draft fdx and Fade In osf as their own bookmarks and read back. Fountain bookmark note. Alternates alternate versions alt dialogue keep the version in use, others kept for OpenDraft, Fountain alternate notes. Plotlines and note threads replies resolved assignee author not exported.', url: 'format-compatibility.html#bookmarks-alternates' },
    { page: 'Format Compatibility', title: 'Why General comes back as Action', section: 'General', text: 'Fountain has no General element unformatted text. Exported as forced Action exclamation mark prefix. Imported back becomes Action not General. Shot New Act End of Act Show Episode Cast List same. Known limitation. Use fdx docx odraft to keep them.', url: 'format-compatibility.html#fountain-general' },
    { page: 'Format Compatibility', title: 'Importing From Highland, WriterDuet and Celtx', section: 'Other Apps', text: 'Highland WriterDuet wdz Celtx element mapping import only. Slugline Dialog Stage Direction Sound Voice Music Panel Balloon Caption. Unknown elements become Action. Dual dialogue scene numbers title page.', url: 'format-compatibility.html#importing-other-apps' },
    { page: 'Format Compatibility', title: 'Title Page Fields', section: 'Title Page', text: 'Title page fields export title credit written by based on draft date contact copyright WGA registration notes. Final Draft Fade In OSF Fountain keys. Which title page fields are lost.', url: 'format-compatibility.html#title-page' },
    { page: 'Format Compatibility', title: 'What Else Does Not Travel', section: 'Beyond Elements', text: 'Script notes tags entities beats character profiles version history custom element types not exported. Revision marks go to PDF Final Draft Word Fountain Fade In. Only odraft carries everything.', url: 'format-compatibility.html#beyond-elements' },
    { page: 'Format Compatibility', title: 'Choosing a Format', section: 'Choosing', text: 'Which export format to use. odraft lossless. fdx Final Draft every element. fountain plain text shareable. docx Word. pdf identical everywhere.', url: 'format-compatibility.html#choosing' },

    // Themes
    { page: 'Themes', title: 'Themes', section: '', text: 'Light dark interface themes. View menu Theme submenu. Eye strain low-light. Remembered saved preference.', url: 'themes.html' },
    { page: 'Themes', title: 'Dark Theme', section: 'Dark', text: 'Dark theme default low-light environments reduced eye strain. Dark backgrounds light text. Toolbars panels menus. Editor page stays white.', url: 'themes.html#dark-theme' },
    { page: 'Themes', title: 'Light Theme', section: 'Light', text: 'Light theme bright clean. Light grays whites. White page background.', url: 'themes.html#light-theme' },
    { page: 'Themes', title: 'Dark Pages', section: 'Dark Pages', text: 'Dark page night mode black page dark paper light text writing at night. Pasted black text template colour readable. Print PDF export stay white.', url: 'themes.html#dark-pages' },

    // Page Setup
    { page: 'Page Setup', title: 'Page Setup', section: '', text: 'Configure page dimensions margins layout. File page setup dialog.', url: 'page-setup.html' },
    { page: 'Page Setup', title: 'Settings', section: 'Settings', text: 'Page width 8.5 inches height 11 inches. US Letter. Top bottom left right margins. Header footer margins. Left margin 1.5 inches hole punches. Standard screenplay.', url: 'page-setup.html#settings' },
    { page: 'Page Setup', title: 'Start Each Scene on a New Page', section: 'Starting each scene on a new page', text: 'scene page break new page each scene stage play act heading pages.', url: 'page-setup.html#scene-breaks' },
    { page: 'Page Setup', title: 'Headers & Footers', section: 'Headers & Footers', text: 'Format header footer dialog. Left center right zones. Dynamic fields page pages title date revision. Insert field buttons. Preview. Custom header custom footer.', url: 'page-setup.html#headers-footers' },
    { page: 'Page Setup', title: 'First Page Number', section: 'Headers & Footers', text: 'Show on first page checkbox. Page number missing on page 1 first page. Start showing on page. Screenplay first page not numbered industry standard. Title page never numbered.', url: 'page-setup.html#first-page' },
    { page: 'Page Setup', title: 'Starting Page Number', section: 'Headers & Footers', text: 'Start numbering at. Offset page numbers. Synopsis front matter on first page so script starts at page 2. Renumber.', url: 'page-setup.html#starting-number' },
    { page: 'Page Setup', title: 'Edit Header On The Page', section: 'Headers & Footers', text: 'Double click header footer to edit in place. Inline editing. Enter keeps Escape discards. Applies to every page.', url: 'page-setup.html#in-place' },

    // Keyboard Shortcuts
    { page: 'Keyboard Shortcuts', title: 'Keyboard Shortcuts', section: '', text: 'Quick reference all keyboard shortcuts. Speed up workflow.', url: 'keyboard-shortcuts.html' },
    { page: 'Keyboard Shortcuts', title: 'Macros', section: 'Macros', text: 'Macros text snippets CONTINUOUS LATER recurring location. Insert Macro Edit menu. Shortcut. Insert as element type character scene heading. Settings Macros manage export import JSON.', url: 'keyboard-shortcuts.html#macros' },
    { page: 'Keyboard Shortcuts', title: 'File Shortcuts', section: 'File', text: 'Cmd N new screenplay. Cmd S save. Cmd P export PDF print.', url: 'keyboard-shortcuts.html#file' },
    { page: 'Keyboard Shortcuts', title: 'Edit Shortcuts', section: 'Edit', text: 'Cmd Z undo. Shift Cmd Z redo. Cmd A select all. Cmd F find replace. Cmd G go to page. Shift Cmd N add script note.', url: 'keyboard-shortcuts.html#edit' },
    { page: 'Keyboard Shortcuts', title: 'View Shortcuts', section: 'View', text: 'Shift Cmd F enter leave focus mode. Esc leaves focus mode.', url: 'keyboard-shortcuts.html#view-shortcuts' },
    { page: 'Keyboard Shortcuts', title: 'Formatting Shortcuts', section: 'Formatting', text: 'Cmd B bold. Cmd I italic. Cmd U underline.', url: 'keyboard-shortcuts.html#formatting-shortcuts' },
    { page: 'Keyboard Shortcuts', title: 'Element Shortcuts', section: 'Elements', text: 'Cmd 1 scene heading. Cmd 2 action. Cmd 3 character. Cmd 4 dialogue. Cmd 5 parenthetical. Cmd 6 transition. Cmd 7 general. Cmd 8 shot.', url: 'keyboard-shortcuts.html#elements' },

    // Accessibility
    { page: 'Accessibility', title: 'Accessibility', section: '', text: 'Accessibility screen reader keyboard only contrast zoom timing language. System Settings Accessibility. Help button.', url: 'accessibility.html' },
    { page: 'Accessibility', title: 'Screen Readers', section: 'Screen Readers', text: 'Screen reader announces element scene page. Where Am I Ctrl Shift L Cmd Shift L. Speaker revision colour author tag language. NVDA JAWS Narrator Orca.', url: 'accessibility.html#screen-readers' },
    { page: 'Accessibility', title: 'Working Without a Mouse', section: 'Keyboard', text: 'Move button instead of dragging. Alt arrow keys Home End. Index cards outline beat board visual boards shooting schedule storyboard AV columns. Single-key shortcuts off speech input.', url: 'accessibility.html#keyboard' },
    { page: 'Accessibility', title: 'Contrast, Colour and Text', section: 'Seeing', text: 'Increase contrast high contrast black white. Follow system prefers contrast. Not by colour alone underline styles colour names. Wider text spacing. Zoom pinch reflow. Forced colours reduced motion.', url: 'accessibility.html#seeing' },
    { page: 'Accessibility', title: 'More Time', section: 'Timing', text: 'Pause teleprompter slower faster. Table Read pause between lines. Run Lines no time limit. Sprint pause resume add five minutes one minute warning.', url: 'accessibility.html#timing' },
    { page: 'Accessibility', title: 'Text in Another Language', section: 'Languages', text: 'Format Language of Text. Mark passage character lines another language. Screen reader Table Read voice spell check dictionary EPUB lang.', url: 'accessibility.html#languages' },

    // Plugin & Add-on Development
    { page: 'Plugin & Add-on Development', title: 'Plugin & Add-on Development', section: '', text: 'Plugins add-ons extend OpenDraft developer guide. Turn add-ons on off System Settings Add-ons. Optional features AI assistant privacy what leaves your device delete saved settings API key.', url: 'plugin-development.html' },
    { page: 'Plugin & Add-on Development', title: 'The Plugin Object', section: 'Plugin Object', text: 'pluginRegistry register id name version optIn description privacy settings onActivate onDeactivate forgetSettings menuItems panels right-sidebar status-bar routes editorExtensions importers exporters reports grammarProviders.', url: 'plugin-development.html#plugin-object' },
    { page: 'Plugin & Add-on Development', title: 'Rules for Add-ons', section: 'Rules', text: 'Off by default opt-in. Privacy statement. Settings when turned on registerSave. Forget settings. No toolbar buttons Tools menu sidebar panel. Preview before insert undo. Error handling. AI is always an add-on.', url: 'plugin-development.html#add-on-rules' },
    { page: 'Plugin & Add-on Development', title: 'Sample AI Assistant Add-on', section: 'Sample', text: 'AI assistant sample code Ollama LM Studio llama.cpp OpenAI-compatible server chat completions local model. src addons ai-assistant index settingsStore client AssistantSettingsForm AssistantPanel CORE_ADDONS register.', url: 'plugin-development.html#sample-ai-assistant' },
    { page: 'Plugin & Add-on Development', title: 'Testing Your Add-on', section: 'Testing', text: 'tsc eslint vitest boundary test mock AI server test-script mock_ai_server.py localhost 11435. Checklist turn on turn off menu panel.', url: 'plugin-development.html#testing' },
  ];

  // DOM elements
  const searchInput = document.getElementById('searchInput');
  const searchResults = document.getElementById('searchResults');

  if (!searchInput || !searchResults) return;

  // Normalize text for searching
  function normalize(str) {
    return str.toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Search function
  function search(query) {
    if (!query || query.length < 2) return [];

    const normalizedQuery = normalize(query);
    const queryWords = normalizedQuery.split(' ').filter(w => w.length > 0);
    const results = [];

    for (const entry of searchIndex) {
      const searchable = normalize(entry.title + ' ' + entry.text + ' ' + entry.page + ' ' + entry.section);
      let score = 0;

      // Check if all query words appear
      let allMatch = true;
      for (const word of queryWords) {
        if (searchable.includes(word)) {
          score += 1;
          // Bonus for title match
          if (normalize(entry.title).includes(word)) score += 3;
          // Bonus for exact page name match
          if (normalize(entry.page).includes(word)) score += 2;
        } else {
          allMatch = false;
        }
      }

      // Only include if at least one word matches, prefer all-match
      if (score > 0) {
        if (allMatch) score += 5;
        results.push({ ...entry, score });
      }
    }

    // Sort by score descending, then by title
    results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));

    // Deduplicate by URL (keep highest score)
    const seen = new Set();
    return results.filter(r => {
      if (seen.has(r.url)) return false;
      seen.add(r.url);
      return true;
    }).slice(0, 12);
  }

  // Highlight matches in text
  function highlightMatch(text, query) {
    if (!query) return text;
    const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1);
    let result = text;
    for (const word of words) {
      const regex = new RegExp('(' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'gi');
      result = result.replace(regex, '<mark>$1</mark>');
    }
    return result;
  }

  // Get a snippet containing the query
  function getSnippet(text, query, maxLen) {
    maxLen = maxLen || 120;
    const lower = text.toLowerCase();
    const words = query.toLowerCase().split(/\s+/).filter(w => w.length > 1);

    let bestIdx = -1;
    for (const word of words) {
      const idx = lower.indexOf(word);
      if (idx !== -1) {
        bestIdx = idx;
        break;
      }
    }

    if (bestIdx === -1) return text.substring(0, maxLen);

    const start = Math.max(0, bestIdx - 30);
    const end = Math.min(text.length, start + maxLen);
    let snippet = text.substring(start, end);
    if (start > 0) snippet = '...' + snippet;
    if (end < text.length) snippet += '...';
    return snippet;
  }

  // Render results
  function renderResults(results, query) {
    if (results.length === 0) {
      searchResults.innerHTML = '<div class="search-no-results">No results found for "' +
        query.replace(/</g, '&lt;') + '"</div>';
      searchResults.classList.add('visible');
      return;
    }

    let html = '';
    for (const r of results) {
      const snippet = highlightMatch(getSnippet(r.text, query), query);
      html += '<a href="' + r.url + '" class="search-result-item">' +
        '<div class="search-result-title">' + highlightMatch(r.title, query) + '</div>' +
        '<div class="search-result-section">' + r.page + (r.section ? ' &rsaquo; ' + r.section : '') + '</div>' +
        '<div class="search-result-snippet">' + snippet + '</div>' +
        '</a>';
    }
    searchResults.innerHTML = html;
    searchResults.classList.add('visible');
  }

  // Event: input change
  let debounceTimer;
  searchInput.addEventListener('input', function () {
    clearTimeout(debounceTimer);
    const query = this.value.trim();

    if (query.length < 2) {
      searchResults.classList.remove('visible');
      searchResults.innerHTML = '';
      return;
    }

    debounceTimer = setTimeout(function () {
      const results = search(query);
      renderResults(results, query);
    }, 150);
  });

  // Event: focus
  searchInput.addEventListener('focus', function () {
    if (this.value.trim().length >= 2) {
      const results = search(this.value.trim());
      renderResults(results, this.value.trim());
    }
  });

  // Event: click outside to close
  document.addEventListener('click', function (e) {
    if (!searchResults.contains(e.target) && e.target !== searchInput) {
      searchResults.classList.remove('visible');
    }
  });

  // Event: Escape to close
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      searchResults.classList.remove('visible');
      this.blur();
    }
    // Arrow navigation
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = searchResults.querySelectorAll('.search-result-item');
      if (items.length === 0) return;

      const current = searchResults.querySelector('.search-result-item:focus');
      let idx = Array.from(items).indexOf(current);

      if (e.key === 'ArrowDown') {
        idx = idx < items.length - 1 ? idx + 1 : 0;
      } else {
        idx = idx > 0 ? idx - 1 : items.length - 1;
      }
      items[idx].focus();
    }
    // Enter to go to first result
    if (e.key === 'Enter') {
      const first = searchResults.querySelector('.search-result-item');
      if (first) {
        window.location.href = first.getAttribute('href');
      }
    }
  });

  // Keyboard shortcut: / to focus search
  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      searchInput.focus();
    }
  });

  // Mobile sidebar toggle
  window.toggleSidebar = function () {
    var sidebar = document.getElementById('sidebar');
    var overlay = document.getElementById('sidebarOverlay');
    sidebar.classList.toggle('open');
    overlay.classList.toggle('visible');
  };

})();
