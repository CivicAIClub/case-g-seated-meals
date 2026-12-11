# Decisions

The spec is `docs/spec.md` and is never rewritten. This file holds the calls made while building it. Where the two differ, this file wins.

## Milestones

- [x] 1. Context: Cursor rule, AGENTS.md, this file, package.json, CI, .gitattributes, fake spreadsheet, smoke test
- [x] 2. core/read.js, setup tabs with defaults, Main.gs reading and write helpers, core/practice.js and Make practice data
- [x] 3. core/seat.js steps 1 to 5 and 7, all rules
- [x] 4. Waiters (step 8) and history reading
- [x] 5. core/output.js, every SM tab, Sort end to end, Sort again with a new shuffle
- [x] 6. Check again
- [x] 7. Save this event to history, Add a past event to history (the Candlelight version ends here)
- [x] 8. The Together sort with neighboring tables
- [x] 9. Bundle script, demo script, e2e, safety and bundle tests, demo read as Mr. Gibbs would
- [x] 10. README, Done checklist, pull request

## Calls I made

Calls Cayden or Mr. Gibbs should look at first are marked **(check)**.

### Students and seasons
- **(check)** Make practice data sets Event "Season" to "Fall 2026 - 2027". The practice file has Winter rows for 40 students (as the spec asks), and with Season blank the latest season would be Winter, which would seat only those 40. Real use is unchanged: blank Season means the latest season.
- **(check)** Students who have rows only in other seasons (not the one used) are not seated, and each is listed in SM Needs you, so a half-finished winter roster can't silently drop people.
- A Season typed in Event matches ignoring case and spaces ("Fall 2026-2027" equals "Fall 2026 - 2027"). A Season that matches no row stops Sort and lists the seasons that exist.
- Forms are listed by class year (seniors first), then the names Senior to Freshman, then anything else sorted. A blank form is "No form", listed last.
- Not attending also applies to faculty (matched the same way: email, or name when the email is blank). A Not attending row that matches nobody coming is listed in SM Needs you.

### Faculty
- **(check)** "Adults per table" counts faculty only, not their guests. Sort aims for at most max(Adults per table, faculty ÷ tables, rounded up) at a table.
- **(check)** Guest seats are the answer to question 5 minus any faculty spouse named in question 4 (a household doesn't take a guest seat), and never fewer than the non-faculty names given. Unnamed extra seats show as "Guest of <name>".
- **(check)** A mentor seated with a new colleague may take a table above the adult target; the pairing wins.
- Placement order for each faculty unit, after households, new faculty and mentors: a table with a requested colleague first, then (rule 9 on) not their table from last event, then the fewest faculty, then the most room, then the rotating start. A guard keeps enough faculty back to give every table one, and a last step moves a single faculty member to any table that still has none.
- "Will you attend": anything not starting with N counts as coming (the spec's blank and Y cases included). New is an answer starting "I'm new"; Mentor is an answer containing "glad".
- A missing Faculty tab is a warning, not a stop: only Faculty list people are known, and they are seated only if "Faculty who didn't answer" is Seat.

### Rules and checking
- **(check)** In SM Check a broken hard limit is "Fail" and a rule that isn't fully met is "Warning". "C rules not fully met" in the finish message counts the rules with a Warning.
- **(check)** Rule 6 counts Female and Male only. Other values and blanks are not counted, so no student is moved because of a less common gender value.
- How each rule is counted when Sort compares two seatings: rule 1, forms missing at a table; rule 2, students over the limit; rule 3, pairs of people who also shared a table last time (faculty included, since the rule says "nobody"); rule 4, tables with no one who has waited; rule 6, tables with exactly one Female or one Male student; rule 7, tables with only boarders or only day students; rules 8 and 9, people back at their old table number.
- SM Check also has a hard-limit row "Roles are Waiter or Assistant, for students only" (for hand edits) and a row "Tables evenly filled (within one person)", which is a Warning, not a Fail, because locks and the Together sort can make it uneven on purpose.
- Information rows in SM Check (waiters per form at this event and this year) show "Pass" in the Result column, since the spec allows only Pass, Warning, Fail or Not checked there.
- Rules on the Rules tab are recognized by phrases in their text, so small rewording still works. A rule missing from the tab is off; a row the tool doesn't know is skipped with a warning. "Rule N" in SM Check and in "Swapped to meet rule N" is the rule's position after sorting by Rank.
- Step 7 moves a student only to a table that is not fuller than theirs, so table totals stay within one person.

### Waiters
- **(check)** The waiter order follows the spec exactly: fewest times waited this school year (August 1 on, both roles), then not at the last event, then the shuffle. So a student who waited once, at the last event, still goes before a student who waited twice earlier.
- "The last event" for waiters is the latest date in Waiter history before this event; for the seating rules it is the latest date in Seating history before this event.
- Step 8 runs once, after all the swap rounds of step 7. Rule 4 depends on Waiter history, not on this event's roles, so this gives the same result as re-running step 8 after each round.
- Roles go to students only.

### The Together sort
- **(check)** Group sizes are compared to an even fill level (everyone coming ÷ tables, rounded up). A group goes whole at the first table with room under that level, else at the first with room under Seats. A group too big for any table is split over as few neighboring tables in one row as possible (counted from the largest Seats), walking rows A to E.
- **(check)** In the Together sort, step 7 only swaps students within the same group, and never moves a student, so groups stay whole. Repeat-tablemate and same-table rules can stay as warnings in Together. "Tables evenly filled" is often a Warning there; SM Check says why.
- A table with no faculty yet keeps one seat free while faculty without a group are still to be seated, so every table can get an adult.
- Faculty join a group when their Faculty list group equals the group's value (ignoring case). Their household and guests come with them.

### History and the importer
- **(check)** Add a past event to history asks before replacing an event already in history (the same question as Save this event to history). That is how a person re-runs it after typing the right emails into Past event.
- The importer matches each row to students first, then to faculty, so faculty rows land in Seating history too (rule 9 needs them). Guest rows are skipped. Faculty never get a waiter role. A person matched twice keeps the first row; the second goes to SM Needs you.
- Add a past event writes SM Needs you with only its own problems (the next Sort rebuilds the full list).
- Dates are written to the history tabs as YYYY-MM-DD text; Sheets turns them into dates, and both are read.
- Save this event to history saves students and faculty (guests are not tracked) and every Waiter and Assistant.

### Sheets side
- Two write helpers beyond the spec's three: `rewriteHistory_` (only Seating history and Waiter history, only after the person says Yes to replacing an event) and `setEventValue_` (only Seed, for Sort again, and Season, for practice data). Make practice data uses its own `writePracticeTabs_`, which refuses if Students or Faculty has data. The safety test fails on any write outside these six and `makeRoom_` (added in fix round 1, below).
- SM Seating has its note on row 1 and headers on row 2 (both frozen). Check again finds the header row by its Table and Name headers.
- Guest rows in SM Seating carry their host's email in the Email column, so Check again knows whose guest each row is. SM Needs you has the columns Section, Name, Email, Problem.
- Sort again asks its two questions before adding 1 to the Seed, so Cancel leaves the Seed alone.

### Code and tests
- Core files never use `require` or `module`. The tests load them into one sandbox, the way Apps Script loads its files into one global scope, so the tests run exactly what goes into the paste file.
- `npm run bundle` also writes the generated `apps-script/*.gs` copies, which are committed; CI rebuilds and fails if they differ.
- The demo also runs Add a past event to history (Practice dinner B), so the repeat rules have a last event to work on.
- Name matching keeps each person's name forms on the person, and the closest-name suggestions run only for rows that matched nobody. Matching a 440-row past event takes about 50 ms in Node; Sort on the practice data about 25 ms.
- The rule-ranking test checks the comparator directly (a change that helps rule 3 but breaks rule 1 is refused) and runs a small seating where rule 1 and rule 8 conflict; rule 3 can't conflict with rule 1 in a fixture that small.
- Faculty names: the last word is the last name (for sorting SM Faculty).

### Repository
- The first push failed: the GitHub login on this computer can't change `.github/workflows/` (its token lacks the `workflow` scope). Adding the scope (`gh auth refresh -h github.com -s workflow`) fixed it; nothing was worked around.

### Fix round 1 (Nov 18, after the review of the first version)

Found by running the tool on answers typed the way faculty really type them, and on the layouts of Mr. Gibbs's past seating files.

- Question 4 answers that mean nobody hold no seat and need no one: No, None, N/A, Nope, Nobody, No one, Not, Just me, Only me, Myself or a dash, also with polite words added ("None this time", "No, thank you"), and one part of an answer at a time ("No, just me").
- In question 4, a leading "Yes" is dropped, words at the start of a name that only say who someone is (my, our, a number, husband, wife, spouse, partner, son, daughter, child, kids, boyfriend, girlfriend, fiance) are dropped, and anything in parentheses is dropped. A piece left with only words like "also faculty" names nobody. So "Yes, my wife Sarah" is a guest named Sarah, and "My husband, John" is one guest, John.
- **(check)** Guest seats count everyone question 4 names or mentions only by who they are, so "My wife Sarah and my son" holds two seats (found in Keke's review of PR #5). A piece like "My husband" joined to a name by just a comma ("My husband, John", "John, my husband") labels that name instead of adding a person, unless the name already says who it is ("My wife Sarah, my son" is two people). Never fewer seats than that count, whatever question 5 says, and SM Needs you says when they disagree.
- **(check)** Question 5 left blank: a seat for each guest named or mentioned, and at least one when the answer says someone is coming ("Yes" alone holds one seat). SM Needs you says so. An explicit 0 is kept when the answer names and mentions nobody ("Yes" with 0), and SM Needs you flags it.
- SM Needs you rows for more guest names than seats now list the names, so a person can see at a glance whether a "guest" is really a name.
- A faculty member's full name anywhere in a question 4 or 6 answer counts ("My husband John Smithson", "John Smithson, also faculty", "Jane Brightwater from the science department"). In question 4, a first name alone with the answerer's own last name counts too (Jane Smithson writing "my husband John" means John Smithson, when exactly one faculty member has that name).
- **(check)** A faculty member on Faculty list who didn't answer the form, named in question 4 by someone who is coming, is seated with that person as a household, and SM Needs you says so. Before, the partner's seat for them was removed and they weren't seated at all.
- A faculty member named in question 4 who answered No is not seated and takes no guest seat; SM Needs you says the two answers disagree.
- **(check)** Faculty who are both coming and share a last name, but didn't name each other, are asked to sit together the way a colleague request works (together when a table has room; not a hard limit). Their Why line says "Same last name as <name>". Mr. Gibbs always seats same-surname faculty together. When a table with no adult takes someone from another table, people sitting with a colleague they asked for or share a last name with move last.
- Question 6 answers like "No preference", "Anyone", "Anybody", "Whoever" or "Doesn't matter" ask for nobody and need no one.
- When someone is on Faculty list, the list's name is shown everywhere, and the name typed into the form is kept as another name they go by, for matching. A name typed as "Last, First" is split at the comma for sorting and matching.
- Past event names: a header that is exactly "Name" wins; otherwise first and last name columns are joined ("Column: Past event First name" and "Column: Past event Last name" rows in Event set their keywords); otherwise the Name keyword as before. A class year after a name ("Testwood, Avery '27") is dropped.
- Past event roles: W, Waiter, Yes and X are the waiter; AW, A, Asst, Asst. Waiter, Assistant and Assistant Waiter are the assistant (checked first, since "Asst. Waiter" contains "waiter"). A Table cell that starts with a number ("12", "12 W", "Table 12") is that table, and the rest of the cell is read as the role when the Role column doesn't give one.
- Past event rows that match nobody (by name, or an email nobody has) are often people who graduated or left, so their SM Needs you advice says to ignore them in that case, and the finish message counts them apart from the rows that need a person.
- A new write helper, `makeRoom_`, adds rows or columns at the end of a tab before any write that needs them, because a real Google Sheets tab has 1,000 rows and 26 columns when new and a write past them stops with an error. Seating history passes 1,000 rows after about three dinners. The fake spreadsheet now has the same limits, and the safety test counts inserting rows or columns as a write.

### Fix round 2 (Dec 1, reading the form Mr. Gibbs sends)

Mr. Gibbs built his own faculty form from the club's draft and sends that one. It is a list of preferences for the year, with different questions and answer choices, so the tool now reads it. The draft form is still read as before.

- The Faculty column keywords each list the draft's wording first, then his: Name ("Your name", then "Last Name"), Attend ("attend", then "participate in Seated Meals"), Guest seats ("seats should we save", then "family guests"). Two new optional columns: Chorus ("Festival Chorus", "Chorus" or "Choir") and Other needs ("describe your needs"). A "Column:" row typed in Event is tried first and the built-in keywords after it, so a spreadsheet set up before the form changed still finds the new headers.
- **(check)** A new Event setting, "Festival Chorus": Don't seat (the default) or Seat. Faculty who answer YES to the Festival Chorus question eat early at Candlelight, so they get no seat, and the finish message says how many. It has to be set to Seat for every other dinner, because the form is answered once for the year. Chorus members are not listed one by one in SM Needs you, since nothing is wrong.
- The guest question is now a choice, not a number. "No Guests" is 0, "1 non-faculty family member" is 1 and "2 non-faculty family member" is 2. A plain number still works, so a person can type one over an answer. The form doesn't ask for guest names, so guests print as "Guest of <name>".
- **(check)** "My faculty spouse will join me" holds no guest seat and links the answerer, as a household, to the one other faculty member with the same last name. The form doesn't ask who the spouse is, so this is the only way to tell. When nobody else has that last name (couples with different last names), or more than one person does, nothing is linked and SM Needs you says to add both to Locked seats at the same table. With three or more of one last name, two who both chose this answer are paired. A same-last-name colleague on Faculty list who didn't answer the form is seated with them, and SM Needs you says so, in case the two are not related.
- **(check)** "Other" holds no seat. SM Needs you shows the text they wrote, word for word, and says to type a number over the guest answer in their Faculty row to hold seats. The tool doesn't guess a count from a sentence.
- **(check)** A new check, "Faculty bringing family are the only faculty at their table", from Mr. Gibbs: a person bringing family guests doesn't also share the table with a colleague. It covers anyone with a guest seat and any faculty couple. Sort seats them first, each at a table with no other faculty, and keeps everyone else away from those tables. It is a warning, not a hard limit: it gives way when there are more families than tables, and a locked seat or a hand edit can override it. A new Event setting, "Faculty bringing family" (Own table, the default, or Shared), turns it off, and then SM Check has no row for it.
- With that rule on, someone bringing family is not paired with a mentor or a new colleague, and a colleague request or shared last name that points at them is not followed. The form never asks them those questions anyway.
- **(check)** In the Together sort, faculty bringing family are seated before the student groups, while there are still tables with no faculty, and their own advisory then sits at their table when it fits. Before, they were seated after the students and could find no table of their own.
- The new-faculty answers on his form are read: "I am new to Pomfret" is new, "Please pair me with a new member of the faculty" is a mentor, "I prefer to sit with family or a veteran colleague" is neither. The draft's answers still work.
- The colleagues question is required on his form, so more ways of saying nobody are read as blank: "no pref", "any", "anyone is fine", "none in particular", "open", "flexible", "x", "tbd" and a few more.
- **(check)** A colleague can be named by last name alone ("Testwood"), since the form sets that habit. A last name two faculty share is not guessed: SM Needs you lists both. Guests are never matched by one word, because a guest's first name can be a faculty last name.
- Names are matched in one more order: last name, then first name or initial ("Testwood, A"), the way the form asks for them.
- **(check)** An answer whose email isn't on Faculty list is matched to the list by its typed name before it is treated as a new person. The form lets people type their email, so typos are likely. One match: it is that person, their list email is kept (so history follows them) and SM Needs you says so. No match: seated as typed, as before. More than one match: seated as typed, and SM Needs you names the people it could be. Verified emails in the form's settings would make this unnecessary.
- Full names on the printed lists come from Faculty list. Without one, names print as typed ("Testwood, A").
- Practice data now has the Faculty tab in his form's layout, with his answer choices and skips: three faculty couples (in one, only one of the two says so), four people with one or two guests, nine in the Festival Chorus, one "Other", one spouse the form can't find, and one mistyped email. The planted "named 2 guests but asked for 1 seat" case is gone, because his form can't produce it; tests/faculty-answers.test.cjs still covers it on the draft form.
- Not done here: the Together sort can still leave a table of faculty with few students when one group is much larger than a table. That is older and is not part of this round.

### The dashboard (Dec 3)

At the first meeting the club proposed a dashboard: pick the sort for each event, put the rules in a ranked list, press a button, and get a tab to review and edit. The spec turned those choices into settings tabs to type into. The choices were all there, but not as a dashboard, so this round adds one. The tabs still work exactly as before.

- **(check)** The dashboard is a page that opens from Seated Meals > Open dashboard and stays beside the spreadsheet (a modeless dialog, 1040 by 620). It could not be a tab, because a tab can't have a ranked list to drag or a button that runs Sort, and a sidebar is too narrow for the room map.
- **(check)** The page is drawn from Event, Rules and Tables and saves into them. There is no second copy of the settings anywhere, so the page and the tabs can't disagree. `core/panel.js` does both directions with no Sheets calls: `state()` reads the tabs into one object for the page, and `edits()` turns what was picked into the cells to change.
- **(check)** This is the first time the program edits setup tabs beyond Seed and Season. A new write helper, `setSettings_`, writes only Event, Rules and Tables, and only the cells `edits()` lists: a cell is listed only when what the page says differs from what the tab means. Notes, the "Column:" rows, per-table Seats and anything else typed by hand are never touched. A setting whose row is missing is added at the bottom; one whose value was unreadable (so the default was in use) is rewritten.
- A rule's rank is saved in its Rank cell. Rows are not moved, so the Rules tab keeps its order and the Rank column says the order.
- Sort, Shuffle again and Check my edits on the page run the same code as the menu items. The sort itself moved into `smSortNow_`, which the menu and the page both call after someone has said who is running it and why.
- The page never shows a pop-up box. It asks "who and why" in a field, asks before replacing an existing seating in its own bar (and the script asks again, in case a seating appeared since the page was drawn), and shows problems as words on the page. A problem in the spreadsheet (no Students tab, a Season nobody has) comes back with the settings still shown.
- What is not on the page, on purpose: Not attending and Locked seats (lists of people, better typed in a tab; the page links to them), Season, Form names, the "Column:" keywords, Seed (Shuffle again changes it) and per-table Seats.
- "Keep groups together by" offers only the columns Students has. A value typed into Event by hand that isn't one of them is kept and shown as a choice.
- Waiter and assistant forms: every form ticked is saved as All. No form ticked is refused unless the number per table is 0, and then it is saved as All.
- The room map colors come from SM Seating as it is now, so they follow hand edits after Check my edits: seated, more people than seats (red), or no faculty (amber).
- **(check)** There is still one file to paste. `npm run bundle` puts `apps-script/Dashboard.html` into the paste file as text (`SM_DASHBOARD_HTML`), and Main.gs shows it with HtmlService. A project that has the files one by one uses an HTML file named Dashboard instead.
- **(check)** The page runs in the browser, so the rules for Apps Script code (no `document`, no `window`) can't apply to it. The safety test leaves the page's part of the paste file out of those scans, and `tests/dashboard.test.cjs` gives the page its own: no web addresses, no outside scripts, styles, fonts or images, no browser storage, and no calls except `google.script.run` to the five `SM_dash` functions. Everything from the spreadsheet is escaped before it is shown.
- Showing a page needs one more Google permission (showing content inside the spreadsheet), so the first Open dashboard asks to authorize again. The script still has `@OnlyCurrentDoc`.
- **(check)** Known limit, found in the first real try: in a browser signed in to more than one Google account, where the school account isn't the first, the dashboard opens with "a server error occurred while reading from storage. Error code PERMISSION_DENIED". Google serves a script's page under the browser's first account, which has no access to the spreadsheet. No script can fix this. The way around it is a browser window signed in to the school account only. The menu items and the tabs don't use a page, so they keep working, which is one more reason they stay. Check this on Mr. Gibbs's computer before he relies on the dashboard.
- **(check)** The page's clicks have no automated test in the repo, because that needs a browser and the repo takes no dependencies. The script side is tested against the fake spreadsheet. The page was clicked through in a headless browser against the fake spreadsheet (every control, drag and drop included) and then in a real spreadsheet on practice data.

### A household counts once for repeat tablemates (Dec 8)

- **(check)** The first real run warned that a faculty couple sat together at Sundial 2026 and again now. They are a household, so the tool seats them together every time on purpose. Rule 3 ("Nobody sits with a tablemate from the last event") now counts a household as one person: only its first member carries their last table into the count. Someone else from their old table at the same table again is still caught.

### First names in colleague requests (Dec 8)

The real form had 73 answers by Dec 8. Of about 96 colleagues named, 30 were a single word, and only 7 of those were a respondent's last name: most people typed first names ("Avery, Jo"), the way colleagues talk to each other.

- **(check)** A colleague typed as one word is tried as a last name first, then as a first name. A first name matches only a person's whole first name from Faculty list (or another name they go by there), never an initial, so "J" or the form's "Testwood, A" never matches by first name. Guests are never matched this way.
- A first name two faculty share is not guessed: SM Needs you lists both, the same as a shared last name. A word that is one person's last name and another's first name goes to the last name.
- Without Faculty list the tool only knows first initials, so a first name can't match anyone yet. The SM Needs you row for such a request says that a Faculty list with full names fixes it.
- The colleagues question is required, so people also wrote sentences in it. A part that says "anyone" in other words ("Happy to be with anyone!", "I don't really have a preference", "happy to sit with most faculty") asks for nobody, the same as "No preference".
- Names separated by periods ("Avery Testwood. Blake Samplefield.Casey Mockstone") are read one by one. A period after a title or an initial ("Dr. Testwood", "J. Testwood", "St. Laurent") does not split, and a leading title (Mr, Mrs, Ms, Mx, Dr) is dropped before matching.
- **(check)** An answer that says the person won't be at the dinner ("will not be attending dinner.", "on paternity leave this week", "I will not be on campus" under Other) gets its own SM Needs you row: "If they are not coming to this dinner, add them to Not attending." The tool does not leave them out by itself, because the form is answered once for the year and "this week" may not mean this dinner. An empty seat is a smaller problem than a faculty member with none.

### The dashboard with its own link (Dec 9)

Mr. Gibbs wants the dashboard in its own browser tab, with a link he can bookmark, and the tool to handle more than one meal a year. The plan for this round (in the club's notes) splits it into tasks; each task writes its calls under its own heading below. "How it works" in the plan is decided; these are the calls made while building it.

#### Task 1: Foundation

- **(check)** `@OnlyCurrentDoc` came off. The web app has no open spreadsheet, so it opens the main one with `SpreadsheetApp.openById`, and task 3's lists files need `SpreadsheetApp.create`. Both need the full Sheets permission. Google's permission screen now asks to "See, edit, create, and delete all your Google Sheets spreadsheets", plus showing content inside Google apps and seeing the signed-in email. The README says why. The safety test keeps the code narrow instead: `openById` only in `smBook_` and `writeListsFile_`, `create` only in `writeListsFile_`.
- **(check)** The web app is deployed with Execute as "User accessing the web app" and Who has access "Anyone within" the school. Each person uses their own Google permissions, so someone who can't open the spreadsheet sees only the access page: the account they are signed in with, and "Ask Mr. Gibbs to share it with you, with edit access, then reload this page." Someone with view access can open the page; a save should come back with "can open the spreadsheet but can't change it. Ask Mr. Gibbs for edit access." (not yet tried in a real spreadsheet). Each person sees Google's permission screen the first time.
- The spreadsheet's ID is the only Script Property the program keeps (`SM_SPREADSHEET_ID`). Every menu item saves it, and only writes it when it changed. Script Properties are shared by everyone who runs the script, so the ID saved from Mr. Gibbs's menu works for everyone's link. The safety test allows `PropertiesService` only in `smBook_` and `smRememberBook_`, and only with that key.
- Before anyone has run a menu item, the link says: "This dashboard isn't connected to a spreadsheet yet. Open the Seated Meals spreadsheet and choose Seated Meals > Get the dashboard link."
- **(check)** "Get the dashboard link" shows the link from `ScriptApp.getService().getUrl()`. Google's documentation and forum reports say this can give the wrong link in some setups (a test deployment, or an older deployment). The README says to copy the link from Deploy > Manage deployments if the menu's link doesn't open. Before the web app is deployed, the menu item explains the one-time setup instead.
- "Open dashboard" can't open a new browser tab by itself: browsers only open a tab after a click inside the page. When the web app exists, it shows a small box with "Open in a new tab" and "Use it here instead". Without the web app it opens the page in the box, as before (now 1080 by 680).
- `SM_api(action, json)` replaces the five `SM_dash` functions. Its actions are a table, `SM_ACTIONS`: load, saveSettings, sort, shuffle, checkAgain and showTab. An action it doesn't have, or input it can't read, gets a plain "stopped" answer, never an error. Every answer carries the whole state.
- **(check)** The lock (`LockService.getScriptLock()`) goes around every write, from the page and from the menu: saving settings, Sort, Sort again, Check again, making practice data, and both history items. A second person waits up to 10 seconds, then gets "Someone else is sorting right now. Try again in a minute." whatever they were doing, because that is almost always what holds the lock. Loading the page doesn't take the lock, unless it first has to create a missing setup tab. The menu asks its questions first and takes the lock after, so a box waiting for an answer never holds it.
- **(check)** SM Run log's "Who and why" now starts with the signed-in email: "email · note" from the page (the note is optional) and "email · answer" from the menu, which still asks who and why. If Google doesn't give the email (it doesn't for some accounts outside the school's domain), the row says "Someone signed in (Google didn't say who)".
- **(check)** The multi-account card: when a call fails with PERMISSION_DENIED, "Authorization is required" or the storage error, the page replaces itself with one card: open this link in a Chrome window or profile signed in to the school account only, or in an Incognito window, with what Google said underneath and a Try again button. When a call gets no answer in 45 seconds, the page says so and offers Reload, so it never just hangs.
- The page's source is split into `apps-script/dashboard/` (index.html, styles.css, app.js, and views/ with one file per screen). index.html lists the files with `/*! include file */` lines, and `npm run bundle` joins them into the paste file as `SM_DASHBOARD_HTML`, so there is still one file to paste. `apps-script/Dashboard.html` is gone, and with it the "HTML file named Dashboard" option for a project pasted file by file: the paste file is the only way now.
- The build adds any new file in `core/` on its own, after the six it already knew, in alphabetical order (`core/moves.js` becomes `Moves.gs`). Tasks 2 and 3 can add core files without editing the build or the test loader.
- The page never uses `google.script.host` (there is no host in its own tab) and has no forms. In the box inside the spreadsheet, a link to a tab is a button that switches the spreadsheet to that tab; in its own tab, it's a link to the spreadsheet at that tab.
- `npm run preview` serves the page on 127.0.0.1 with a stand-in for `google.script.run` that sends each call to `SM_api` in the paste file, loaded into the fake spreadsheet with fresh practice data. It is plain Node with no packages. The stand-in, the kit page and the screenshot script live only in `scripts/`, and a test checks that none of them is in the paste file.
- Screenshots use Playwright, which this environment has installed. It is not in package.json: `scripts/screens.cjs` says how to get it if it's missing.
- The look: one accent color (`--accent`, a calm blue) so it can switch to school colors later, four muted form colors, red, amber and green only for checks, and the system font. The tokens are at the top of `styles.css`.
- The meal switcher in the top bar shows the current meal (name and date from Event), with New meal and The year in its menu. Until task 3, New meal says it is coming, and The year and Share are empty screens.
- So tasks 2 and 3 can work at the same time: Main.gs has a "Task 2" and a "Task 3" section, each adding actions as `SM_ACTIONS.name = { write: ..., run: ... }` and anything extra for the page with `SM_STATE_PARTS.push(function (state) { ... })`. Their write helpers are already named in the safety test (`addPeopleRows_`, `removePeopleRows_` for task 2; `writeMealsTab_`, `writeListsFile_` for task 3) with stubs at the bottom of Main.gs. Each screen has its own file in `apps-script/dashboard/views/`. On a phone the page shows the meal's summary and reads the lists link from `state.meal.listsUrl`, which task 3 fills in.

#### Task 2: A meal (Set up, People, Seating)

- **(check)** Not attending and Locked seats have an optional Meal column. Blank, or a tab from before the column, means every meal. A meal's name means that meal only, matched ignoring case and spaces at the ends. A row for another meal is not used and not listed. Renaming a meal in Set up leaves its rows behind under the old name; that is rare enough not to guard against.
- New setup tabs get the Meal header. An older tab gets it the first time the dashboard adds a row for one meal; until then nothing is changed.
- A pasted list is matched with the same steps as Add a past event (`SMRead.matchName`): an email first, then the shown name, the legal name, last name first, and last name with a first initial. Students first, then faculty. One name per line; a line pasted from a spreadsheet has its cells joined; a bullet or number at the start and a class year at the end are dropped. A line with two or more commas and no tabs is read as a list of names.
- **(check)** A name that matches more than one person is never guessed: the page lists the people it could be, with form and email, and adds nobody for that line until one is picked. A name that matches nobody offers up to three nearest names to pick from, and is skipped by default.
- Matching a pasted list writes nothing. The person sees matched, not found and more than one match, unticks anyone, picks, and then adds. Someone already on the list for this meal is skipped and counted.
- The add-one-person field suggests names as you type from `state.directory` (every student and faculty member's name, form and id). The page already showed names on the Seating screen; it is only for people who can open the spreadsheet.
- Removing a Not attending row sends the row number with the email and name the page showed. If the row says something else by then (someone edited the tab), nothing is removed and the page says to look again. Remove and Add each offer Undo for a few seconds.
- **(check)** "Every meal" on the page writes a blank Meal. "This meal" writes the meal's name.
- The People screen's faculty items are SM Needs you's faculty rows, worked out live from the tabs (so they follow a new form answer without a Sort). A row that says the person won't be at the dinner gets a "Not coming" button (adds them for this meal only, with "Said so on the faculty form"); the rest link to the Faculty tab.
- "Who hasn't answered" needs a Faculty list. Without one the card says so.
- **(check)** Moving a person rewrites only their row in SM Seating (table and Why), then runs Check again, so the checks and the room map follow right away. A faculty member's guests move with them; a guest can't be moved alone. Faculty couples are two people and move one at a time, and the household check then says so.
- A moved person's Why becomes "Moved by hand from table N". Sort again counts those rows to say how many hand moves it will redo. Undo moves them back and puts their old Why back.
- A move to a full table is allowed (the person may be fixing something else first). The toast says "Table 12 now has 11 people for 10 seats", and SM Check fails "No table holds more people than its Seats" until it is fixed. A move to a table not set for this meal is refused.
- **(check)** "Keep here" adds a Locked seats row for this meal (Why "Kept in place on the dashboard") and marks the SM Seating row Locked, so the next Sort and Shuffle leave them there. "Let go" removes this meal's Locked seats rows for that person, including a blank-Meal row someone typed in by hand. A kept person can't be moved until they are let go.
- Sort and Shuffle after hand changes ask first, with the counts: "You moved 3 people by hand. Sorting again keeps the 2 you kept in place and redoes the rest." Kept means this meal's Locked seats rows, typed or made on the page.
- The room map's dots: red when a table has more people than seats, amber when it has no faculty or a warning or failed check names it ("table 12" in the check's details).
- Find a person searches everyone in SM Seating, lights their table and opens it with them marked.
- Waiters on the Seating screen: this meal by form, and the year so far counting this meal (students coming who have waited 0, 1, or 2 or more times since August 1).
- Set up: dragging across the room map sets or clears every table the pointer passes, the first table deciding which. A click still toggles one, and the keyboard works as before.
- Each view adds its own few styles with a style tag from its file, so tasks 2 and 3 never edit styles.css at the same time. Task 5 moves the shared ones into styles.css.
- The suggestion lists (add a person, find a person) use the combobox and listbox roles with arrow keys, Enter and Escape.

#### Task 3: Lists, the year, and moving between meals

- **(check)** SM Meals has one more column than the plan listed, "In progress", so renaming the meal in Set up keeps its row and its lists file instead of starting a second one. It also has "Seating when lists made" (a short fingerprint of SM Seating) and "Same tables as". Every cell is written as plain text, so Sheets never turns a date or a file ID into something else. `writeMealsTab_` refuses any other columns.
- The meal in progress is the SM Meals row marked In progress, else the row with Event's name and date. Before anything is made or saved there is no row at all: loading the page never writes.
- **(check)** "Make the lists" builds the four lists from SM Seating as it is now (the same way Check again does), so hand moves are in them even before Check again. The file's tabs are named By first name, By form, By table and Faculty (no "SM "), with the shared tabs' columns only. `writeListsFile_` refuses anything else, removes the empty tab a new spreadsheet starts with, renames the file when the meal was renamed, and replaces the banding instead of stacking it. A hand edit made inside the lists file is overwritten by Update the lists.
- **(check)** If the saved lists file can't be opened by the person making the lists (another person's file, not shared with them, or deleted), a new file is made in their Drive, SM Meals points to it, and the message says to share it again. A file in the Trash still opens, so it would be updated there; without DriveApp the script can't tell.
- The page says "The seating changed after these lists were made" when SM Seating's fingerprint (who sits where, in which role) differs from the one saved when the lists were made. Row order doesn't count.
- The file name is "<meal> <year> Seating", and the year is left off when the name already has one ("Sundial dinner 2027 Seating").
- **(check)** Save this meal to the year always asks first. The script answers with what to ask (before the meal's date, or replacing rows the year already has) and the page sends it again with the person's yes. Today's date is the script's time zone. A meal saved from the menu (Save this event to history) shows as Saved too, because the page also looks in the history tabs.
- **(check)** New meal removes the last meal's SM tabs (SM Seating, the four shared tabs, SM Check, SM Needs you), so the new meal starts at "Nobody is seated yet" and old lists never sit beside new settings. This is a third task 3 write helper, `clearMealTabs_`, added to the safety test. It only runs after the person chose, in the New meal box, to save the last meal to the year first (the default) or to leave it out.
- New meal starts from this meal's settings by default. Settings are the dashboard's choices (how tables are built, seats and adults per table, waiters and assistants and their forms, the three faculty switches, the rules and their order, and which tables are set), saved as JSON on the meal's row whenever its lists are made or it is saved. Per-table seats, Season, form names, column names and the shuffle number are not in the snapshot and stay as the tabs have them. "The usual settings" are the program's defaults.
- **(check)** "Same tables as" (lunch rotations) is kept on the new meal's SM Meals row, not in Locked seats. Each Sort and Check again for that meal locks everyone coming who sat at that meal to the same table, in memory only, and turns off the three rules against repeat tables for that meal (the Rules tab is not changed). Waiters are picked again by the usual fair order. A row in Locked seats still wins, and people new since that meal are seated as usual. SM Seating marks these seats Locked, with "Same table as <meal>" as the reason. The meal must be saved to the year first; the New meal box offers the meal in progress when it saves it first.
- The year view lists SM Meals and any meal in the history tabs that SM Meals doesn't have (like a past event added from the menu), newest first. Earlier meals are read-only: one opens in the side panel, with "New meal from these settings". Waiters this year counts both roles since August 1, by form, for everyone in this season's student list. "Where the data comes from" links to each tab.
- **(check)** Print draws the By table list into a print-only part of the page and opens the browser's print box. 46 tables of 9 or 10 people don't fit one sheet of paper at a size anyone can read, so it is one clean list over a few pages, in four columns, with no table split across a column. The page can't open a new window (the page's own rules forbid it), so this is the way.
- Everything about sharing stays the person's own step: the Share screen says how in two lines (Share box, or General access for the school), and the script never shares or emails anything.

#### Task 4: Together sort leaving tables nearly empty

- The bug: the Together sort filled each table up to Seats with whole groups and left whatever was over for the last tables. On the practice data by Sport, tables ran from 2 to 10 people (tables 44 to 46 had 2 each); by Advisory, 7 to 10; a 28-person team at 10-seat tables, 8 to 10.
- The Together sort now plans before it seats. It works out how many people each table should have (everyone ÷ tables, "even", and even + 1), then walks the tables in room order and pours groups into them: the group too big for a table carries on at the next tables, a group that fills the rest of a table exactly goes there, and a big group starts pouring where it can end in the same row of neighboring tables. Then it seats people to that plan. This follows the spec's step 4, but picks the best-fitting group for each table instead of the first that fits, because first fit is what left the nearly empty tables.
- Fill levels, tightest first: every table within one person ([even, even + 1]), then within two ([even, even + 2], then [even - 1, even + 1]). The sort takes the first level where every group that fits at one table stays whole and every split group stays in one row. If none manages that, it takes the level with the fewest problems, the tighter one on a tie.
- **(check)** When a level within two wins, the "Tables evenly filled" row in SM Check is a Warning that names the groups kept whole by it ("Some tables have two more people than others so that Advisory "X" can sit at one table ..."). Any group still split when it could have sat whole, split across rows, or squeezed by Seats gets its own "Sort couldn't do this" row saying which tables and why. On the practice data: by Sport, 8 to 10 people, three teams named in the evenly-filled row and two split across rows; by Advisory, 8 to 10, five advisories named and one (10 people) split over three neighboring tables in one row; the 28-person team, 9 at every table.
- Faculty with no group are seated around the plan. Those who come alone ("fillers", not a mentor and not new) are left out of the first faculty pass; the plan gives each table the number of them it needs, first so every table has faculty, then to even out the totals, and the usual faculty rules (cap, colleagues, same table as last time) pick which filler sits where. Households, mentors and new faculty with no group are seated first, as before. A group that brings no faculty leaves a seat for a filler at a table with none.
- Fillers never go to a table with a family (the family rule comes before the plan). The plan also keeps a group's faculty off a family table, as before.
- New faculty sit with a mentor. When there are more new faculty with no group than mentors with no group, the extra ones wait: the plan keeps a seat at a table where a mentor sits with their group, and they are seated there after the groups.
- A side effect: faculty with no group may no longer end up at a table with a colleague who sits with their group, because group faculty are planned separately. Colleague requests between two faculty with no group work as before.
- An older test changed: with 24 people at five 8-seat tables, the 15-person advisory now sits at 3 neighboring tables, not 2, because two tables of 7 and 8 would leave the others at 3. The test says "as few tables as even tables allow".
- New tests: Together by Sport and by Advisory on the practice data, and the 28-person team. Each checks every table is within one person, or within two with the reason in SM Check, that every table has faculty, that SM Check has no failures, and that every split group is either too big for a table or named in SM Check.

#### Task 5: Finish and check

I walked a whole year in the preview the way Mr. Gibbs would (`node scripts/walkthrough.cjs` does it again and saves the pictures): Candlelight with mixed forms, the Festival Chorus not seated, a pasted Not coming list, juniors and sophomores waiting, two hand moves, the lists and saving to the year; then a winter advisory dinner kept together by advisory; then a lunch with the same tables as that dinner. These are the calls from that walk.

- **(check)** Festival Chorus faculty are seated at every new meal whose name doesn't contain "Candlelight", even when it copies Candlelight's settings, and the New meal message says so ("Festival Chorus faculty are seated: they eat early only at Candlelight."). Before, the winter dinner quietly left 9 faculty out because it copied Candlelight's switch. A meal named Candlelight keeps whatever it copies. The switch is still on Set up for any meal that needs it the other way.
- **(check)** A lunch with "Same tables as" now says so where he looks: a note on Set up ("Everyone who was at ... keeps their table"), the three rules against repeat tables shown as "Off for this meal" on Set up, "Same tables as ..." on Seating's summary line, and in the year list in place of the sort. Nothing about how it works changed.
- **(check)** Some warnings are expected after groups are kept together by advisory, at the dinner and at a same-tables lunch after it: tables of 8 to 10 people (a group isn't split to even them out), a few repeat tablemates or table numbers (groupmates who sat together last time), and a table with no waiter or assistant when nobody in its group is from the forms that wait (the message says so). At the lunch, a student with no email can't be followed from meal to meal, so they are seated fresh and can land away from their group, which Rule 5 then names. He can fix these by hand, or let more forms wait.
- **(check)** Only one message box shows at a time; a new one replaces the last (and its Undo). Before, they piled up during a quick run of moves.
- Times read as "Wed, Dec 9 at 2:05 PM" everywhere (Sorted ..., Made ..., saved ...), not "2026-12-09 14:05".
- **(check)** The room map marks a table with a dot for a check only when the check names 6 tables or fewer. A check that names most of the room (like "Tables evenly filled" after a Together sort) stays in the Checks list only, so the dots still point at something.
- The Checks card counts only the checks that ran ("All 18 checks"). Rules that are off or don't apply to this kind of meal are summed up in one line under the list instead of showing as "Not checked" rows.
- **(check)** Share has one main button at a time: Make the lists, then Open (until the meal is saved), then Start the next meal once it's saved with current lists. Update the lists becomes the main button only when the seating changed after the lists were made.
- The New meal box says how many people are on Not coming for every meal (a row with a blank Meal), since they stay off the new meal too.
- The seating note on Seating's empty screen is labeled "Note (optional)" and says it is kept with the sort in the spreadsheet's log, instead of naming the log tab.
- Information notes (like the same-tables note) use the accent color. Green, amber and red are only for check results, as the design rules say.
- Shared pieces moved out of the screens: all of tasks 2 and 3's styles are in `styles.css` (no screen has its own style tag now), and the name-suggestion box (type a name, pick with the arrow keys and Enter) is one component, `SM.ui.combobox` with `SM.ui.options`, used by People's "Add one person" and Seating's "Find a person". `SM.when` (readable times) and `SM.suggest` (name matching) are in `app.js`.
- Design rules pass: every font size is 12, 13, 14, 16, 20 or 28 (the table counts on the room map were 10 and are now 12), weights 400, 500 and 600, spacing on the 4 px grid (apart from 1 or 2 px nudges that line a dot or box up with its text), transitions 150 ms and none with reduced motion. Text that was too light (the row letters, a table that isn't set, the drag handles) is now the darker gray, 5.3:1 on the page.
- Sort through `SM_api` on practice data takes about 0.1 s in Node, Mixed or Together. `tests/speed.test.cjs` fails if either takes 5 seconds. In Apps Script it will be slower, mostly reading and writing the tabs, and the page shows its loading state meanwhile; this can't be timed from here.
- **(check)** `docs/screens/` now holds only the final pictures from the walkthrough, numbered in the order he'd see them (01 to 17), at 1440 by 900 (the phone at 390 wide). The earlier 1-, 2- and 3- pictures showed screens that have since changed, so they were removed; they are still in the Git history. `docs/how-to.md` uses these pictures.

### Pomfret look (Dec 10)

Cayden wants the dashboard to look like it belongs to Pomfret School, closer to pomfret.org and a printed program than to a generic app. The plan for this round (in the club's notes) fixes the palette, type and shapes; nothing the page does changed, and every earlier test still checks the same things. These are the calls made while restyling. Where this section and the earlier dashboard sections differ (the accent color, the font sizes), this one wins.

- Every color, font, size and spacing step is a token in the `:root` block at the top of `styles.css`, and nowhere else. Each text color's comment names the backgrounds it is used on ("text on --white --paper"). `npm run contrast` checks those 13 pairs; the lowest is the "needs a look" ochre on paper, 5.29:1. `tests/look.test.cjs` also checks that no color is written outside `:root` in the page's files, no corner is over 2 px except the round tables, there are no shadows or gradients, and the serif is never under 20 px.
- **(check)** The four form colors are navy `#2E3A59`, olive `#646B33`, ochre `#A57C2B` and slate `#6B808C`. The plan's examples for olive and ochre are almost the same lightness, and in a simulation of red-green colorblindness they came out close (about 10 to 12 apart on the usual color-difference scale, where under about 15 reads as alike at small sizes). Darker olive, lighter ochre and a lighter slate keep every pair about 17 or more apart. A form always shows as its square and its name, so color is never the only signal.
- **(check)** The form ochre and the ochre "needs a look" square are close in hue. They don't sit together: forms appear on People, Set up and the lists, check squares on Seating, and a check always has its words ("Needs a look") beside it.
- **(check)** The wordmark is text only: "POMFRET" in the serif at 24 px with a 28 by 2 px crimson bar under it, and "SEATED MEALS" beside it in the small labels, under a 4 px crimson band across the top. No crest, griffin or other artwork.
- **(check)** The pictures in `docs/screens/` use stand-in fonts. Didot and Avenir Next come with every Mac but aren't on the Linux machine that took them, and the page can't load fonts from outside. For the pictures only, that machine had free look-alikes installed under those names (Bodoni Moda for Didot, Nunito Sans for Avenir Next); nothing about them is in the repo. On a Mac the real fonts show and look slightly finer; on Windows it falls back to Georgia and Segoe UI.
- Colors the plan didn't name: a warm gray `#625E56` for quieter text (dates, counts, notes; 6.45:1 on white), a light `#A8A398` for shapes only (a table that isn't set, an empty box), green `#2F7D4F` and ochre `#C99227` for the check squares (the plan gave only the ochre text color, `#8A5A00`), and ink at 40% behind dialogs and the side panel.
- Type: labels are 11 px uppercase with 0.16em spacing (buttons 12 px, 0.12em); body text is 13 or 15 px in the sans; the serif is 20, 24, 32, 44 or 56 px. Print uses a 22 pt serif title and black and white only.
- The top right shows the signed-in email in small gray text (a screen reader hears "Signed in as ..."). The initials are still in the page's state, just not shown.
- Steps: the number in the serif and the name in the labels, with a dot between steps. The step you're on has a 2 px crimson underline; a finished step's number is ink, one not reached yet is gray. Screen readers hear "(done)", since the tick icons are gone.
- Check results are words with a small square, never a pill: each check says Passes, Needs a look or Fails beside its square, and a failure is bold black. Seating's summary, the phone and the year say "1 check fails" and "2 need a look", or "18 of 18 checks pass".
- Big numbers: Set up, People, Seating and Share have a band of serif numerals beside the title (students, faculty, guests, tables), and Set up's Tables section shows tables, seats and coming the same way, smaller. The phone shows the same band.
- Helper sentences dropped or moved: Set up's Rules hint, People's and Share's lines under the title, Not coming's hint, The lists' hint and its spreadsheet icon, and the year's Meals hint. The room map's hint on Set up and on Seating ("Click a table to...") became one line under its legend, and the year's Waiters hint became a short note under its table. Notes that say something he needs right then stay (the same-tables note, the line about changes made in SM Seating, every confirm box).
- Icons left: the menu arrow, close and the drag handle (now square dots). Gone: the sun logo, the spreadsheet glyph, ticks on the steps and the form boxes, and the drawings on empty screens.
- Form boxes are a hollow square that fills in the form's color when picked, with a black border; switches and number steppers are square; "How tables are built" choices get a black border and paper fill when picked. Faculty and Guests tags are a gray square and the word.
- Notices are white with a hairline and a 2 px left edge: ink for information, green, ochre or crimson for a check result. Information notes no longer use an accent color, since crimson is kept for the main button, the current step, the selected table and failures.
- The room map sits on paper: 46 px thin ink circles, the number in the 20 px serif and the head count under it. A table that isn't set is a light dashed circle; the selected or found table fills crimson with white text; a problem is an 8 px square at the upper right, ochre for a look and crimson for a fail. The legend shows the round table too (the one other place a circle is allowed).
- Dialogs, the side panel and message boxes are square and white with a hairline and no shadow. The message box at the bottom has a 1 px black edge instead, so it stands off the page without a shadow.
- Bent on purpose: menus (the select boxes) keep the browser's own arrow, because drawing one needs a `url()` image and the page bans those. The focus ring is a 2 px crimson outline with square corners, so it needed no exception.
- **(check)** The lists file: each tab's header row is crimson with bold white text and stays put when scrolling, rows alternate white and paper, and the Table column is bold (By first name, By form and Faculty; By table already bolds each table's heading row). Still only the allowed columns. The colors are in `core/lists.js` (`SMLists.LOOK`) and the lists test checks them. Not yet seen in a real Google Sheet.
- `/kit` shows every token with its value, the type sizes, the big numbers and every component in the new look, including the room map's states. Its picture is `docs/screens/kit.png` (`node scripts/screens.cjs --full kit=/kit`), for developers; the how-to doesn't use it.
- **(check)** The 17 pictures in `docs/screens/` were retaken with `node scripts/walkthrough.cjs` at 1440 by 900 (the phone at 390 wide), same names, no console errors. The walkthrough now waits for a button's hover color to fade and takes the cursor out of the date box before each picture, so no button shows its pressed crimson and no date shows the browser's blue highlight. On a phone the big numbers sit two by two.

### Dec 10: speed and clarity

Testing the live dashboard on the real data (about 350 students, with Students and Past event as IMPORTRANGE tabs) found five things to fix before Mr. Gibbs uses it: it was slow (about 25 seconds to open, 35 to sort), faculty who wrote they won't be there were still seated, a page left open could put old settings back, on and off were hard to tell apart, and a few small things. Nothing else about how it works changed. Where this section and the Pomfret look section differ (the form boxes, the choice cards, the switches), this one wins.

**Speed.** Every read of a tab costs time in Apps Script, and an IMPORTRANGE tab costs the most. Before, one click read the same tabs two or three times and built the model up to five times.

- Each `SM_api` call keeps what it read in a cache that lives for that call only (`smTab_` in Main.gs). A tab is read at most once, unless a write helper wrote it: each write helper marks only the tabs it wrote, and `setSettings_` that changes no cell writes nothing and marks nothing. The tabs are found with one `getSheets()` per call.
- The model (`readWorkbook`) is built once per call and shared with the state parts. It is built again only after a write to a tab it reads (Not attending, say), so the state that comes back shows the change.
- The two questions, "Sort again?" and "Save to the year?", read only what they need (Event and two tabs) and build nothing. A question's answer carries no state, since nothing changed; the page keeps the one it has.
- Opening no longer reads Past event; only Add a past event does.
- Reads per action, on the practice data with one past dinner (`tests/reads.test.cjs` runs the same steps and fails if any action reads more than this, or reads a tab twice without writing it in between). Before is PR 9 as merged.

| Action | Reads before | Reads after | Models built before → after |
|---|---|---|---|
| Open the dashboard, before a Sort | 12 | 10 | 2 → 1 |
| Change a setting | 23 | 11 | 2 → 1 |
| Sort, first time | 37 | 14 | 3 → 1 |
| Open the dashboard, after a Sort | 15 | 14 | 2 → 1 |
| Sort again? (the question) | 27 | 3 | 3 → 0 |
| Sort again | 39 | 14 | 3 → 1 |
| Shuffle | 40 | 15 | 3 → 1 |
| Check again | 39 | 14 | 3 → 1 |
| Match a pasted list | 27 | 14 | 3 → 1 |
| Not coming: add | 51 | 15 | 3 → 2 |
| Not coming: remove | 39 | 15 | 2 → 1 |
| Move a person | 51 | 15 | 3 → 1 |
| Keep in place | 51 | 16 | 3 → 1 |
| Let go | 51 | 16 | 3 → 1 |
| Make the lists | 43 | 15 | 4 → 1 |
| Print | 33 | 15 | 3 → 1 |
| The year | 32 | 15 | 3 → 1 |
| Save to the year? (the question) | 44 | 3 | 2 → 0 |
| Save to the year | 56 | 18 | 3 → 1 |
| New meal | 29 | 14 | 5 → 1 |

  The reads left are mostly one read of each tab the meal uses. A tab read twice in one action is always one the action wrote in between (Event after a new shuffle number, Not attending after adding someone).
- **(check)** The targets (open under 10 seconds, a click under 8, Sort and Make the lists under 15) can only be timed in the live spreadsheet. The read counts fell by two thirds or more on every click, so they should be close, but the IMPORTRANGE tabs are still read once per click.
- While the script works, the button says what's happening, in plain words: "Sorting, about 15 seconds", "Making the lists, about 15 seconds", "Reading the spreadsheet, about 10 seconds" while the page opens, and so on (`SM.BUSY_WORDS` in app.js). A move, keep or let go says it in the top bar, where "Saved" shows. The times are the targets, not measured.

**Faculty who wrote they're not coming.**

- An answer to the colleagues question or the OTHER question that says they won't be there now leaves them out by default. It catches: not attending or coming, won't be there, on (paternity, maternity, parental, medical or family) leave, paternity or parental leave alone, sabbatical, can't make it or attend, away that week or day, will be away, honeymoon, vacation, traveling or travelling, out of town, out of the country, will miss (it, this dinner, Candlelight, the meal), and missing it. Cayden added honeymoon through "missing it" on Dec 10.
- **(check)** It doesn't catch these, which mean something else: "eating early for rehearsal" (the Festival Chorus setting decides those), guests or family "from out of town", "out of town guests", a partner or family member who is away or traveling ("my wife is traveling"), and "I will miss my old advisees". Anything it misses can still be added to Not coming by hand, and anything it catches wrongly has Seat them anyway.
- People lists them under "Not coming, from what they wrote", with their words, and a **Seat them anyway** button. That choice is saved for this meal only, in a new Seat anyway column in SM Meals (the program's own tab), so it holds through every Sort, Shuffle and Check again. The next meal starts with nobody on it, so they are left out again until someone says otherwise. **Leave them out** undoes it. People's Set aside counts them.
- SM Needs you says: `Left out: wrote "…". If that's wrong, seat them from People.` On Seating, that row has an **Open People** button.
- Someone who answered the form twice: today the later answer is used. If an earlier answer says they're not coming and the later one doesn't say so, they are still left out by default (Cayden's call, Dec 10), and People and SM Needs you give the earlier note and its date ("in an earlier answer, Sun, Nov 1, 2026"; Needs you also gives the row). **(check)** Only a written note carries over: an earlier "NO" to "Do you participate in Seated Meals?" followed by a later "YES" is read as coming, as before.
- An answer from someone not on Faculty list no longer says "Seated anyway" when they are left out.

**Settings from an old page.** The page used to send every setting with every click, so a page left open could write old values back over changes made since in the spreadsheet or another window.

- Now the page sends only the settings the person changed, as `{ key: { was, now } }`, plus a fingerprint of the Event, Rules and Tables tabs it was drawn from. If the tabs haven't changed, the change is saved. If they have, a change whose "was" no longer matches the tab is a conflict: the script writes nothing at all and answers "These settings changed in the spreadsheet since this page opened. Reload to see them." The page shows that with a Reload button and stops saving. With no overlap, only the person's changes are written and everything else in the tabs stays as it is.
- If the tab already says what the person is setting, it isn't a conflict. Waiter and assistant forms compare as a set, and every form counts the same as All.
- Sort, Shuffle, Check again and Make the lists send the same changes first, and stop the same way.
- **(check)** A page that is open when the new version goes live still sends the old way. The script refuses that with "This page is from an older version of Seated Meals. Reload it, then make the change again." and writes nothing, so anyone with the dashboard open has to reload once after the update.
- The page's copy of the flat keys (`SM.flat` in app.js) and the script's (`SMPanel.flat`) are checked against each other in `tests/settings.test.cjs`, which runs the page's own code against the fake spreadsheet.

**On and off, by shape and word.** Never by shade alone, and still Pomfret's colors and square corners.

- Switches (each rule and the three faculty settings): on is a crimson track with the knob at the right and the word "On"; off is a white track with a gray edge, the knob at the left and "Off". The word comes from the stylesheet, so it changes the moment the switch is clicked; a screen reader hears the switch's own on or off. An off rule's words are the quieter gray (6.45:1 on white) with "Off" beside its switch.
- Checkboxes (the who-waits form boxes and the ticks in a pasted list): ticked is a crimson box with a white check mark; not ticked is an empty white box with an ink edge. The form's square now stays filled either way, since it says which form, not whether it is on. A form box that's on also has an ink edge and black words; off has a light edge and gray words.
- Choice cards ("How tables are built"): the one picked has a 2 px crimson edge and a filled crimson dot; the other a light hairline and an empty dot. The other round choices (which person a pasted name meant, and New meal's save-first question) use the same dot. The round dot is the one new exception to square corners, so it never reads as a checkbox (`tests/look.test.cjs`).
- Set up's room map: a table that is set is a solid ink circle with a white number; a table not set is a light dashed circle with a gray number. The legend says "Set: a solid circle" and "Not set: a dashed circle".
- **(check)** Seating's room map keeps thin outlined circles, because each table there shows its head count and a check's square, which read better on paper than on ink. A table not set is dashed there too.
- No browser-drawn boxes are left (`accent-color` is gone), so they look the same in every browser. `tests/controls.test.cjs` draws Set up, People and Share from the page's own code and checks each kind of control.

**Small fixes.**

- The "Get the dashboard link" box is 600 by 480 (was 560 by 300), which fits the link and its buttons without scrolling; it needs about 430 px.
- **(check)** On Share, "The lists", "Print" and "After the meal" were already built the same way: each is a section label with the same 1 px black rule under it, from the same code. In Chromium all three rules show at 67% to 150% zoom and at every width tried, so this couldn't be reproduced. A test now checks the three headings stay identical. If the rules are still missing, the browser and zoom it happens in would help.
- Counting messages say "1 table", "1 seat", "1 person", "1 rule", "1 failure, 1 warning" and so on, never "1 tables".
- The script refuses dates that don't exist, like 2026-02-30 or 2027-04-31, in Set up's date and in New meal. February 29 is fine in leap years.
- New tests: `reads.test.cjs` (reads per action), `not-coming.test.cjs`, `settings.test.cjs` and `controls.test.cjs`. The preview's practice data (`npm run preview`, not the paste file) now has two faculty who wrote they won't be there, one in an earlier answer, so People shows the new list. That's why the pictures say 67 faculty instead of 69.
- **(check)** The 17 pictures in `docs/screens/` and `kit.png` were retaken at 1440 by 900 with the same stand-in fonts. People (`03-people.png`) is now the whole page, so it shows the new list. Set up's picture shows every kind of on/off control in both states.

**Check (trying to break it, Dec 10).** `tests/break.test.cjs` sends odd and broken input through `SM_api` on the practice data: seats per table of 0, -3, 2.5, "ten", 1 and 500; one table and no tables; 12 faculty, 8 waiters and 8 assistants per table; unknown and missing waiter forms; Together by Sport, Advisory, a column that doesn't exist and nothing; every rule off, values 0 and 99, an unknown rule and a rule twice; empty, 5,000-character, `=`, emoji and quoted names; impossible and empty dates; bad moves, six people piled onto one table, keep and let go twice; empty, 60,000-character and junk pasted lists; bad Not coming input; Make the lists and Save to the year twice; bad New meal input; an account without access, a bad action name and unreadable input. Each is tried from the page and typed straight into the tabs. The script must never throw, never answer with a program error, seat everyone coming exactly once after any Sort, and write anything that starts with `=` as text. What broke, and the fix:

- **(check)** Fewer seats than people (one table set, or 1 seat per table) used to fill the seats there were and leave everyone else out of SM Seating and the shared lists, with only a Fail row in SM Check. Now Sort and Shuffle stop before writing anything, in Set up's words: "There are 390 more people coming than seats: 400 coming, and 10 seats at 1 table. Set more tables, or add seats at each table, then sort again. Nothing changed." The setting itself is still saved, and an existing seating is left as it was.
- Some keen answers read as not coming: "Not missing it for anything", "Back from sabbatical, happy to sit with anyone", "Just back from vacation". Being back from a leave or a trip, and "not missing it", are now taken out before the not-coming words are tried. "Wouldn't miss it" and "I won't miss this dinner" were already fine.
- Keep in place clicked twice (or from two windows) added a second Locked seats row. Now the second click says they already stay at that table and writes nothing.
- Input the page never sends, but an old page or a bad paste could, came back as "[object Object]" or "undefined" in the answer, or was saved that way: a pasted list, a Not coming reason or a tab name that isn't text, a New meal name sent as a list, and an empty action name. Each is now refused or left blank, in plain words.
- Looking at the pictures: on Set up, a rule that is on but waits for the other sort (Split groups with Mix the forms; the two form rules with Keep groups together) was the same gray as a rule that is off, so gray didn't mean off. Now only an off rule is gray; one that waits keeps ink words, and its gray note line ("Only used when groups are kept together.") says why. Every other on/off control read clearly at a glance: switches by knob side, track and word, checkboxes by the crimson box and check, choice cards by the border and dot, and tables by solid or dashed circles with a legend.
- The fake spreadsheet now keeps a date that can't be (2026-02-30) as text, as Sheets does, instead of rolling it over to March 2.

### Dec 11: seat one person

Late answers for Candlelight: Mr. Gibbs needs to add one person to a table, or take one off, with nobody else moving, and the dashboard must say when someone coming has no seat. The code is `core/late.js` (no Sheets calls) and the "Dec 11" section of `Main.gs`.

**Who is behind.**

- Every time the page loads, the script compares who is coming (the same answer Sort uses) with SM Seating, from tabs it already read for the page. No action reads more tabs than before (`tests/reads.test.cjs`).
- Coming, no seat: faculty a household at a time, with their guests; students one at a time. A seated faculty member whose guest count went up has the new guests waiting, at their table.
- Seated, not coming: anyone on Not coming, anyone who answered No or wrote they won't be there, anyone who left Students, and guests past a guest count that went down (the bottom rows of that host's guests). A faculty member who isn't coming is listed with their guests.
- SM Needs you gets one row per person, first in the tab: "Coming, but has no seat. Seat them on Seating." and "Seated at table 12, but not coming. Take them off on Seating." Someone Sort couldn't seat (Could not seat) isn't listed again.

**Seat them.**

- New rows go at the bottom of SM Seating, not beside their table, so every row already there keeps its cells and its row number. The shared lists sort by table, so the order in SM Seating doesn't show anywhere.
- The tool picks only tables set for this meal with room for the whole group. Someone in Locked seats, or whose household is already seated, goes to that table, and is refused with a plain reason when it is full.
- Faculty: the family rule first, as Sort keeps it (it gives way when no table can keep it), then a table with a colleague they asked for, then one with a colleague who shares their last name, then the fewest faculty, then not their table number from last time (when that rule is on), then the fewest people. In the Together sort, their group's tables come first.
- Students: in the Together sort, their group's tables first. Then the table where adding them keeps the rules in force best (the highest-ranked rule decides, as in Sort), then the emptiest table, then the most free seats.
- Ties go by the room's turn order for this Seed, so the same answers always give the same seats. Several at once go in this order: those with a table already theirs, faculty bringing family, other faculty, then students form by form.
- Late seating doesn't think about new faculty and mentors, or the Festival Chorus. The checks say if a rule isn't met.
- New people are never made waiters or assistants: every table has its own already.
- Add someone (a table's panel) seats them at that table even past its seats, flagged by the seats check the way a hand move is. It lists only people who can sit at that table.
- With no room, nothing is written for that person, and the message says how many seats are free in all. Anyone who did fit is seated.

**Take them off.**

- Take them off (the notice) only takes off people who aren't coming. Not coming (a table's panel) takes off anyone, after asking, and adds a Not attending row for this meal with the reason "Taken off on Seating".
- A waiter or assistant who comes off is replaced by the student at that table with no role, in a form that waits, who is next by Sort's fairness rule: fewest times this school year, then not at the last meal, then the shuffle. With nobody who can, the role stays empty and the existing check says so.
- A table left with no faculty is flagged by the existing check. Nobody is moved to fix it.
- Taking someone off twice says they aren't seated any more and writes nothing. Their Locked seats rows stay (a lock only counts while they are coming).

**The page.**

- Seating: one notice per list above the room, the first five names then "and 3 more", and one button each. The line under the title shows "2 coming, no seat yet" and "1 seated, not coming" before the checks, which only look at people who are seated.
- The steps bar puts a small ochre square after Seating while either list has anyone.
- Share shows the same sentences with Go to Seating. Make the lists and Update the lists ask first: "2 people who are coming aren't on these lists. Make the lists anyway?" With both lists: "2 people who are coming aren't on these lists, and 1 who isn't coming is."
- After Not coming from SM Needs you, the message used to say "Sort again to give their seat to someone else". It now says to take them off at the top of Seating, since Sort again moves everyone.
- Both actions check again afterwards and end their message with the checks in words ("18 of 18 checks pass."). Share then says the lists are out of date.
- Pictures: `06-table-after-moves.png` was retaken (each person has Not coming), and `18-seating-late-answers.png` and `19-add-someone.png` are new, from the preview's `?state=late`. The rest came out pixel for pixel the same.

Left alone, as the plan said: a missing-one-dinner note carrying over to the next meal, matching emails with typos, and the "a few seconds" wording when adding to Not coming.

## Done checklist

- [x] npm test passes locally, and every test file in the spec exists.
- [x] npm run demo runs the whole flow on practice data with no errors; every SM Check failure is planted, every warning planted or explained.
- [x] Sorting the practice data twice with the same Seed gives identical SM tabs (apart from the run log time).
- [x] paste-into-apps-script/SeatedMeals.gs is up to date and starts with /** @OnlyCurrentDoc */. (It came off on Dec 9 for the dashboard's own link; see above.)
- [x] The four shared tabs show only names, form, table, role and guests.
- [x] No real names, emails, links or spreadsheet IDs anywhere in the branch. Practice emails end in @example.org.
- [x] No TODO, FIXME or placeholder logic in core/ or apps-script/.
- [x] docs/spec.md is unchanged. This file lists every call. The README, AGENTS.md and the Cursor rule agree with both.
- [x] The PR is open into main, titled "Seated meals tool: first version for Candlelight", template filled in, not merged.
- [x] No Co-authored-by, Generated with, Made-with or any other AI attribution line in any commit message or the PR.
